//! The companion's settings, a small JSON file in the data directory.

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::{Error, Result};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// Record which app is in front. Off until switched on in first run or Settings.
    pub record_apps: bool,
    /// First run is done; until then the window shows it instead of the dashboard.
    pub onboarded: bool,
    /// The menu bar icon fills with today's active share; off, it stays a plain ring.
    pub menu_bar_ring: bool,
    /// The NeuralFeed extension allowed to connect, once the user connects Chrome.
    pub extension_id: Option<String>,
    /// Bundle ids the user never wants recorded.
    pub excluded_apps: Vec<String>,
    /// Nothing is recorded before this time (ms since the epoch).
    pub paused_until: Option<i64>,
    /// Bundle ids hidden during a Focus session.
    pub distraction_apps: Vec<String>,
    /// The running Focus session ends at this time (ms since the epoch).
    pub focus_until: Option<i64>,
    /// Launch at login was switched on at first run (D43). Kept so a later "off" is respected.
    pub launch_at_login_initialised: bool,
    /// The executable path the login item and browser links were last registered with.
    pub registered_exe: Option<PathBuf>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            record_apps: false,
            onboarded: false,
            menu_bar_ring: true,
            extension_id: None,
            excluded_apps: Vec::new(),
            paused_until: None,
            distraction_apps: Vec::new(),
            focus_until: None,
            launch_at_login_initialised: false,
            registered_exe: None,
        }
    }
}

impl Settings {
    /// The saved settings, or the defaults when there is no file yet.
    pub fn load(path: &Path) -> Result<Self> {
        match std::fs::read_to_string(path) {
            Ok(text) => Ok(serde_json::from_str(&text)?),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Self::default()),
            Err(source) => Err(Error::File {
                path: path.to_owned(),
                source,
            }),
        }
    }

    /// Like [`Self::load`], but an unusable file gives the defaults, with a warning in the log
    /// and a notice for the panel. The broken file is kept beside it as `settings.json.invalid`,
    /// since the next save replaces it.
    pub fn load_or_default(path: &Path) -> (Self, Option<String>) {
        match Self::load(path) {
            Ok(settings) => (settings, None),
            Err(error) => {
                tracing::warn!(%error, "ignoring the settings file");
                if let Err(copy_error) = std::fs::copy(path, path.with_extension("json.invalid")) {
                    tracing::warn!(%copy_error, "could not keep a copy of the settings file");
                }
                (Self::default(), Some(error.file_notice(path)))
            }
        }
    }

    /// Writes to a temporary file and renames it, so a crash never leaves half a file.
    pub fn save(&self, path: &Path) -> Result<()> {
        let temporary = path.with_extension("json.tmp");
        std::fs::write(&temporary, serde_json::to_vec_pretty(self)?).map_err(|source| {
            Error::File {
                path: temporary.clone(),
                source,
            }
        })?;
        std::fs::rename(&temporary, path).map_err(|source| Error::File {
            path: path.to_owned(),
            source,
        })
    }

    pub fn excluded_set(&self) -> HashSet<String> {
        self.excluded_apps
            .iter()
            .map(|id| id.to_lowercase())
            .collect()
    }

    pub fn distraction_set(&self) -> HashSet<String> {
        self.distraction_apps
            .iter()
            .map(|id| id.to_lowercase())
            .collect()
    }

    pub fn is_paused(&self, now: i64) -> bool {
        self.paused_until.is_some_and(|until| until > now)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_and_defaults_when_missing() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        assert_eq!(Settings::load(&path).unwrap(), Settings::default());
        let settings = Settings {
            record_apps: true,
            onboarded: true,
            menu_bar_ring: false,
            extension_id: Some("a".repeat(32)),
            excluded_apps: vec!["com.Example.App".into()],
            paused_until: Some(10),
            distraction_apps: vec!["com.hnc.Discord".into()],
            focus_until: Some(20),
            launch_at_login_initialised: true,
            registered_exe: Some(PathBuf::from(
                "/Applications/NeuralFeed.app/Contents/MacOS/x",
            )),
        };
        settings.save(&path).unwrap();
        assert_eq!(Settings::load(&path).unwrap(), settings);
        assert!(settings.excluded_set().contains("com.example.app"));
        assert!(settings.is_paused(9));
        assert!(!settings.is_paused(10));
    }

    #[test]
    fn an_invalid_file_gives_defaults_and_is_kept_aside() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        std::fs::write(&path, "{\"pausedUntil\": \"soon\"}").unwrap();
        let (settings, notice) = Settings::load_or_default(&path);
        assert_eq!(settings, Settings::default());
        assert_eq!(
            notice.as_deref(),
            Some("settings.json has an error at line 1; using defaults")
        );
        assert!(dir.path().join("settings.json.invalid").exists());

        let (_, notice) = Settings::load_or_default(&dir.path().join("none.json"));
        assert_eq!(notice, None);
    }
}
