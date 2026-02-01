//! The companion's settings, a small JSON file in the data directory.

use std::collections::HashSet;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::{Error, Result};

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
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
            extension_id: Some("a".repeat(32)),
            excluded_apps: vec!["com.Example.App".into()],
            paused_until: Some(10),
            distraction_apps: vec!["com.hnc.Discord".into()],
            focus_until: Some(20),
            launch_at_login_initialised: true,
        };
        settings.save(&path).unwrap();
        assert_eq!(Settings::load(&path).unwrap(), settings);
        assert!(settings.excluded_set().contains("com.example.app"));
        assert!(settings.is_paused(9));
        assert!(!settings.is_paused(10));
    }
}
