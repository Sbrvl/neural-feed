//! The recording loop: one sample a second, closed spans into the store. It runs whether or not
//! Chrome is open (D43); the queue holds events until the extension acknowledges them.

use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

use neuralfeed_desktop_core::catalogue::Catalogue;
use neuralfeed_desktop_core::session::{self, Attention, Sample, Sessionizer};
use neuralfeed_desktop_core::settings::Settings;
use neuralfeed_desktop_core::store::Store;
use neuralfeed_desktop_core::system::{SystemEvent, SystemState};
use neuralfeed_desktop_core::{day, focus, location, now_ms, paths, platform};
use tauri::{AppHandle, Emitter};

use crate::error::{AppError, AppResult};
use crate::{notify, tray};

const TICK: Duration = Duration::from_secs(1);
/// The menu bar ring follows the open span about once a minute.
const TRAY_EVERY_TICKS: u32 = 60;
/// The event windows listen for to read again.
pub const CHANGED: &str = "changed";
const PRUNE_EVERY_TICKS: u32 = 3_600;
/// Queued notifications older than this are stale, as after the app hung; they are dropped.
const NOTIFICATION_FRESH_MS: i64 = 60_000;

/// Everything the recorder and the commands share.
pub struct Recorder {
    pub store: Mutex<Store>,
    pub settings: Mutex<Settings>,
    pub settings_path: PathBuf,
    pub catalogue: Catalogue,
    pub sessionizer: Mutex<Sessionizer>,
    /// Running from the disk image or a translocated copy: nothing that remembers the app's path
    /// is registered, and the panel asks to move it to Applications.
    pub misplaced: bool,
    /// Problems to show in the panel, such as a user file that could not be used.
    pub notices: Vec<String>,
    /// Session, lock and sleep state from system notifications.
    pub system: Mutex<SystemState>,
}

impl Recorder {
    pub fn open() -> AppResult<Self> {
        let settings_path = paths::settings_path()?;
        let (settings, settings_notice) = Settings::load_or_default(&settings_path);
        let (catalogue, catalogue_notice) = Catalogue::load_or_bundled(&paths::overrides_path()?)?;
        Ok(Self {
            store: Mutex::new(Store::open(&paths::db_path()?)?),
            settings: Mutex::new(settings),
            settings_path,
            catalogue,
            misplaced: std::env::current_exe()
                .is_ok_and(|exe| location::classify(&exe) != location::Location::Settled),
            notices: settings_notice
                .into_iter()
                .chain(catalogue_notice)
                .collect(),
            sessionizer: Mutex::new(Sessionizer::default()),
            system: Mutex::new(SystemState::default()),
        })
    }

    /// Applies a session, lock or sleep notification. Leaving the screen ends the open span at
    /// its last sample, so the time away never counts.
    pub fn on_system_event(&self, event: SystemEvent) -> AppResult<()> {
        tracing::debug!(?event, "system event");
        let mut system = self.system.lock()?;
        system.apply(event);
        if system.sampling_allowed() {
            return Ok(());
        }
        drop(system);
        self.flush()
    }

    /// Changes the settings and saves them.
    pub fn update_settings(&self, change: impl FnOnce(&mut Settings)) -> AppResult<Settings> {
        let mut settings = self.settings.lock()?;
        change(&mut settings);
        settings.save(&self.settings_path)?;
        Ok(settings.clone())
    }

    /// Samples forever on the calling thread.
    pub fn run(&self, app: &AppHandle) {
        let mut ticks = 0u32;
        let mut focusing = false;
        let mut version = None;
        loop {
            let mut changed = match self.tick() {
                Ok(closed) => closed,
                Err(error) => {
                    tracing::error!(%error, "recording a sample failed");
                    false
                }
            };
            // The native host writes from its own process; SQLite counts its commits.
            match self.store.lock().map(|store| store.data_version()) {
                Ok(Ok(now)) => {
                    changed |= version.is_some_and(|before| before != now);
                    version = Some(now);
                }
                Ok(Err(error)) => tracing::error!(%error, "reading the store's version failed"),
                Err(error) => tracing::error!(%error, "the store is unusable"),
            }
            match self.enforce_focus() {
                Ok(active) => {
                    changed |= focusing != active;
                    if focusing
                        && !active
                        && let Err(error) = notify::send(
                            app,
                            "Focus session done",
                            "Hidden apps are a click away again.",
                        )
                    {
                        tracing::warn!(%error, "could not announce the end of focus");
                    }
                    focusing = active;
                }
                Err(error) => tracing::error!(%error, "enforcing focus failed"),
            }
            if let Err(error) = self.post_notifications(app) {
                tracing::error!(%error, "posting the extension's notifications failed");
            }
            if ticks.is_multiple_of(PRUNE_EVERY_TICKS) {
                match self.prune() {
                    Ok(removed) => tracing::debug!(removed, "pruned events past retention"),
                    Err(error) => tracing::error!(%error, "pruning the queue failed"),
                }
            }
            if changed {
                self.changed(app);
            } else if ticks.is_multiple_of(TRAY_EVERY_TICKS) {
                // The open span grows without closing.
                self.refresh_tray(app);
            }
            ticks = ticks.wrapping_add(1);
            std::thread::sleep(TICK);
        }
    }

    /// Tells open windows to read again, and redraws the menu bar ring.
    pub fn changed(&self, app: &AppHandle) {
        if let Err(error) = app.emit(CHANGED, ()) {
            tracing::warn!(%error, "could not tell the windows about a change");
        }
        self.refresh_tray(app);
    }

    fn refresh_tray(&self, app: &AppHandle) {
        let ring = self.settings.lock().map(|settings| settings.menu_bar_ring);
        let result = ring
            .map_err(AppError::from)
            .and_then(|ring| tray::show_share(app, self.today_share()?, ring));
        if let Err(error) = result {
            tracing::warn!(%error, "could not redraw the menu bar icon");
        }
    }

    /// Today's active share across the browser and the apps, for the menu bar ring.
    fn today_share(&self) -> AppResult<Option<f64>> {
        let Some(today) = day::feed_day(now_ms()) else {
            return Ok(None);
        };
        let (rollups, spans) = {
            let store = self.store.lock()?;
            (
                store.rollups(&today.key)?,
                store.events_between(today.start, today.end)?,
            )
        };
        let open = self.sessionizer.lock()?.current();
        let totals = day::mode_totals(&rollups, &spans, open.as_ref(), today.start, today.end);
        Ok(day::active_share(&totals))
    }

    /// Hides distraction apps while a Focus session runs. Returns whether one is running.
    fn enforce_focus(&self) -> AppResult<bool> {
        let now = now_ms();
        let (until, distractions) = {
            let settings = self.settings.lock()?;
            (settings.focus_until, settings.distraction_set())
        };
        if !focus::is_active(until, now) {
            return Ok(false);
        }
        let running = platform::running_apps();
        let hide = focus::apps_to_hide(&running, &distractions, until, now);
        if !hide.is_empty() {
            let hidden = platform::hide_apps(&hide);
            tracing::info!(hidden, "hid distraction apps during focus");
        }
        Ok(true)
    }

    /// Posts the nudges the extension queued through the native host.
    fn post_notifications(&self, app: &AppHandle) -> AppResult<()> {
        let queued = self
            .store
            .lock()?
            .take_notifications(now_ms() - NOTIFICATION_FRESH_MS)?;
        for notification in queued {
            notify::send(app, &notification.title, &notification.body)?;
        }
        Ok(())
    }

    fn prune(&self) -> AppResult<usize> {
        Ok(self.store.lock()?.prune(now_ms())?)
    }

    /// Takes one sample. Returns whether a span closed.
    fn tick(&self) -> AppResult<bool> {
        if !self.system.lock()?.sampling_allowed() {
            return Ok(false);
        }
        if platform::frontmost_is_this_app() {
            // Looking at the panel: leave the span of the app underneath open.
            return Ok(false);
        }
        let now = now_ms();
        let (paused, excluded): (bool, HashSet<String>) = {
            let settings = self.settings.lock()?;
            (
                !settings.record_apps || settings.is_paused(now),
                settings.excluded_set(),
            )
        };
        let idle_secs = platform::idle_seconds();
        let (attended, app) = if paused {
            (Attention::Off, None)
        } else {
            let app = platform::frontmost_app();
            let sample = Sample {
                bundle_id: app.as_ref().map(|app| app.bundle_id.as_str()),
                idle_secs,
                media_playing: platform::display_sleep_prevented(),
            };
            (session::attended(sample, &self.catalogue, &excluded), app)
        };
        let closed =
            self.sessionizer
                .lock()?
                .observe(now, attended, app, session::secs_to_ms(idle_secs));
        let any = closed.is_some();
        self.store(closed)?;
        Ok(any)
    }

    /// Stores the open span, as on quit.
    pub fn flush(&self) -> AppResult<()> {
        let closed = self.sessionizer.lock()?.flush();
        self.store(closed)
    }

    fn store(
        &self,
        closed: Option<neuralfeed_desktop_core::model::DesktopAppEvent>,
    ) -> AppResult<()> {
        if let Some(event) = closed {
            self.store.lock()?.push(&event)?;
            tracing::debug!(mode = ?event.mode, ms = event.ended_at - event.started_at, "queued a span");
        }
        Ok(())
    }
}
