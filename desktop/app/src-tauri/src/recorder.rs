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
use neuralfeed_desktop_core::{focus, now_ms, paths, platform};
use tauri::AppHandle;

use crate::error::AppResult;
use crate::notify;

const TICK: Duration = Duration::from_secs(1);
const PRUNE_EVERY_TICKS: u32 = 3_600;

/// Everything the recorder and the commands share.
pub struct Recorder {
    pub store: Mutex<Store>,
    pub settings: Mutex<Settings>,
    pub settings_path: PathBuf,
    pub catalogue: Catalogue,
    pub sessionizer: Mutex<Sessionizer>,
}

impl Recorder {
    pub fn open() -> AppResult<Self> {
        let settings_path = paths::settings_path()?;
        Ok(Self {
            store: Mutex::new(Store::open(&paths::db_path()?)?),
            settings: Mutex::new(Settings::load(&settings_path)?),
            settings_path,
            catalogue: Catalogue::load(&paths::overrides_path()?)?,
            sessionizer: Mutex::new(Sessionizer::default()),
        })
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
        loop {
            if let Err(error) = self.tick() {
                tracing::error!(%error, "recording a sample failed");
            }
            match self.enforce_focus() {
                Ok(active) => {
                    if focusing && !active {
                        if let Err(error) = notify::send(
                            app,
                            "Focus session done",
                            "Hidden apps are a click away again.",
                        ) {
                            tracing::warn!(%error, "could not announce the end of focus");
                        }
                    }
                    focusing = active;
                }
                Err(error) => tracing::error!(%error, "enforcing focus failed"),
            }
            if ticks % PRUNE_EVERY_TICKS == 0 {
                match self.prune() {
                    Ok(removed) => tracing::debug!(removed, "pruned events past retention"),
                    Err(error) => tracing::error!(%error, "pruning the queue failed"),
                }
            }
            ticks = ticks.wrapping_add(1);
            std::thread::sleep(TICK);
        }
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

    fn prune(&self) -> AppResult<usize> {
        Ok(self.store.lock()?.prune(now_ms())?)
    }

    fn tick(&self) -> AppResult<()> {
        if platform::frontmost_is_this_app() {
            // Looking at the panel: leave the span of the app underneath open.
            return Ok(());
        }
        let now = now_ms();
        let (paused, excluded): (bool, HashSet<String>) = {
            let settings = self.settings.lock()?;
            (settings.is_paused(now), settings.excluded_set())
        };
        let idle_secs = platform::idle_seconds();
        let attended = if paused {
            Attention::Off
        } else {
            let bundle_id = platform::frontmost_bundle_id();
            let sample = Sample {
                bundle_id: bundle_id.as_deref(),
                idle_secs,
                media_playing: platform::display_sleep_prevented(),
            };
            session::attended(sample, &self.catalogue, &excluded)
        };
        let closed =
            self.sessionizer
                .lock()?
                .observe(now, attended, session::secs_to_ms(idle_secs));
        self.store(closed)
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
