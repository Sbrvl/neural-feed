//! The recording loop: one sample a second, closed spans into the queue. It runs whether or not
//! Chrome is open (D43); the queue holds events until the extension acknowledges them.

use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

use neuralfeed_desktop_core::catalogue::Catalogue;
use neuralfeed_desktop_core::queue::Queue;
use neuralfeed_desktop_core::session::{self, Sample, Sessionizer};
use neuralfeed_desktop_core::settings::Settings;
use neuralfeed_desktop_core::{now_ms, paths, platform};

use crate::error::AppResult;

const TICK: Duration = Duration::from_secs(1);
const PRUNE_EVERY_TICKS: u32 = 3_600;

/// Everything the recorder and the commands share.
pub struct Recorder {
    pub queue: Mutex<Queue>,
    pub settings: Mutex<Settings>,
    pub settings_path: PathBuf,
    pub catalogue: Catalogue,
    pub sessionizer: Mutex<Sessionizer>,
}

impl Recorder {
    pub fn open() -> AppResult<Self> {
        let settings_path = paths::settings_path()?;
        Ok(Self {
            queue: Mutex::new(Queue::open(&paths::queue_path()?)?),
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
    pub fn run(&self) {
        let mut ticks = 0u32;
        loop {
            if let Err(error) = self.tick() {
                tracing::error!(%error, "recording a sample failed");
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

    fn prune(&self) -> AppResult<usize> {
        Ok(self.queue.lock()?.prune(now_ms())?)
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
        let attended = if paused {
            None
        } else {
            let bundle_id = platform::frontmost_bundle_id();
            let sample = Sample {
                bundle_id: bundle_id.as_deref(),
                idle_secs: platform::idle_seconds(),
            };
            session::attended(sample, &self.catalogue, &excluded)
        };
        let closed = self.sessionizer.lock()?.observe(now, attended);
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
            self.queue.lock()?.push(&event)?;
            tracing::debug!(mode = ?event.mode, ms = event.ended_at - event.started_at, "queued a span");
        }
        Ok(())
    }
}
