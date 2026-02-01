//! The bundled app list: bundle id to category and mode. Users can add or change entries with an
//! override file in the same format (`apps.json` in the data directory, see [`crate::paths`]).

use std::collections::HashMap;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::model::{Category, Mode};
use crate::{Error, Result};

const BUNDLED: &str = include_str!("catalogue.json");

/// What to do with time in an app.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "class", rename_all = "lowercase")]
pub enum AppClass {
    /// Record its time under this category and mode.
    Track { category: Category, mode: Mode },
    /// Record nothing: browsers (the extension covers them), the lock screen and this app.
    Ignore,
}

/// Apps not in the list still count, as Other, so every attended second has a mode (D33).
const UNKNOWN: AppClass = AppClass::Track {
    category: Category::Other,
    mode: Mode::Other,
};

#[derive(Deserialize)]
struct CatalogueFile {
    groups: Vec<Group>,
}

#[derive(Deserialize)]
struct Group {
    #[serde(flatten)]
    class: AppClass,
    /// Bundle id to display name.
    apps: HashMap<String, String>,
}

/// One app in the list, for the settings screen.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub bundle_id: String,
    pub name: String,
    #[serde(flatten)]
    pub class: AppClass,
}

#[derive(Debug, Clone)]
pub struct Catalogue {
    /// Keyed by lowercase bundle id: macOS treats bundle ids case-insensitively.
    apps: HashMap<String, AppInfo>,
}

impl Catalogue {
    /// The bundled list alone.
    pub fn bundled() -> Result<Self> {
        let mut catalogue = Self {
            apps: HashMap::new(),
        };
        catalogue.merge(BUNDLED, Path::new("<bundled>"))?;
        Ok(catalogue)
    }

    /// The bundled list with the user's override file on top, if there is one.
    pub fn load(overrides: &Path) -> Result<Self> {
        let mut catalogue = Self::bundled()?;
        match std::fs::read_to_string(overrides) {
            Ok(text) => {
                catalogue.merge(&text, overrides)?;
                tracing::info!(path = %overrides.display(), "loaded app list overrides");
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(source) => {
                return Err(Error::File {
                    path: overrides.to_owned(),
                    source,
                });
            }
        }
        Ok(catalogue)
    }

    /// Like [`Self::load`], but an unusable override file falls back to the bundled list, with a
    /// warning in the log and a notice for the panel.
    pub fn load_or_bundled(overrides: &Path) -> Result<(Self, Option<String>)> {
        match Self::load(overrides) {
            Ok(catalogue) => Ok((catalogue, None)),
            Err(error) => {
                tracing::warn!(%error, "ignoring the app list overrides");
                Ok((Self::bundled()?, Some(error.file_notice(overrides))))
            }
        }
    }

    fn merge(&mut self, json: &str, path: &Path) -> Result<()> {
        let file: CatalogueFile =
            serde_json::from_str(json).map_err(|source| Error::Catalogue {
                path: path.to_owned(),
                source,
            })?;
        for group in file.groups {
            for (bundle_id, name) in group.apps {
                let info = AppInfo {
                    bundle_id,
                    name,
                    class: group.class,
                };
                self.apps.insert(info.bundle_id.to_lowercase(), info);
            }
        }
        Ok(())
    }

    pub fn classify(&self, bundle_id: &str) -> AppClass {
        self.apps
            .get(&bundle_id.to_lowercase())
            .map_or(UNKNOWN, |info| info.class)
    }

    /// Every listed app, sorted by name.
    pub fn apps(&self) -> Vec<AppInfo> {
        let mut apps: Vec<AppInfo> = self.apps.values().cloned().collect();
        apps.sort_by_key(|app| app.name.to_lowercase());
        apps
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn track(category: Category, mode: Mode) -> AppClass {
        AppClass::Track { category, mode }
    }

    #[test]
    fn bundled_list_is_large_and_valid() {
        let catalogue = Catalogue::bundled().unwrap();
        assert!(
            catalogue.apps().len() >= 150,
            "only {} apps",
            catalogue.apps().len()
        );
    }

    #[test]
    fn maps_well_known_apps() {
        let c = Catalogue::bundled().unwrap();
        assert_eq!(
            c.classify("com.microsoft.VSCode"),
            track(Category::Work, Mode::Create)
        );
        assert_eq!(
            c.classify("com.apple.dt.Xcode"),
            track(Category::Work, Mode::Create)
        );
        assert_eq!(
            c.classify("com.apple.Preview"),
            track(Category::Longform, Mode::DeepRead)
        );
        assert_eq!(
            c.classify("com.amazon.Lassen"),
            track(Category::Longform, Mode::DeepRead)
        );
        assert_eq!(
            c.classify("com.apple.iBooksX"),
            track(Category::Longform, Mode::DeepRead)
        );
        assert_eq!(
            c.classify("com.tinyspeck.slackmacgap"),
            track(Category::Communication, Mode::Communicate)
        );
        assert_eq!(
            c.classify("us.zoom.xos"),
            track(Category::Communication, Mode::Communicate)
        );
        assert_eq!(
            c.classify("org.videolan.vlc"),
            track(Category::Video, Mode::Watch)
        );
    }

    #[test]
    fn browsers_and_this_app_are_ignored() {
        let c = Catalogue::bundled().unwrap();
        for id in [
            "com.google.Chrome",
            "com.apple.Safari",
            "org.mozilla.firefox",
            "com.neuralfeed.desktop",
        ] {
            assert_eq!(c.classify(id), AppClass::Ignore, "{id}");
        }
    }

    #[test]
    fn lookup_ignores_case_and_unknown_apps_are_other() {
        let c = Catalogue::bundled().unwrap();
        assert_eq!(
            c.classify("COM.MICROSOFT.VSCODE"),
            track(Category::Work, Mode::Create)
        );
        assert_eq!(
            c.classify("com.example.unknown"),
            track(Category::Other, Mode::Other)
        );
    }

    #[test]
    fn override_file_wins_and_adds_apps() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("apps.json");
        std::fs::write(
            &path,
            r#"{"groups":[
                {"class":"track","category":"learning","mode":"learn","apps":{"com.apple.Preview":"Preview","com.example.study":"Study"}},
                {"class":"ignore","apps":{"com.tinyspeck.slackmacgap":"Slack"}}
            ]}"#,
        )
        .unwrap();
        let c = Catalogue::load(&path).unwrap();
        assert_eq!(
            c.classify("com.apple.Preview"),
            track(Category::Learning, Mode::Learn)
        );
        assert_eq!(
            c.classify("com.example.study"),
            track(Category::Learning, Mode::Learn)
        );
        assert_eq!(c.classify("com.tinyspeck.slackmacgap"), AppClass::Ignore);
        assert_eq!(
            c.classify("com.apple.dt.Xcode"),
            track(Category::Work, Mode::Create)
        );
    }

    #[test]
    fn missing_override_file_is_fine_but_a_broken_one_is_an_error() {
        let dir = tempfile::tempdir().unwrap();
        assert!(Catalogue::load(&dir.path().join("absent.json")).is_ok());
        let path = dir.path().join("apps.json");
        std::fs::write(
            &path,
            r#"{"groups":[{"class":"track","category":"nope","mode":"create","apps":{}}]}"#,
        )
        .unwrap();
        assert!(matches!(
            Catalogue::load(&path),
            Err(Error::Catalogue { .. })
        ));
    }

    #[test]
    fn an_invalid_override_file_falls_back_to_the_bundled_list() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("apps.json");
        std::fs::write(&path, "{\n  \"groups\": [\n    oops\n  ]\n}").unwrap();
        let (catalogue, notice) = Catalogue::load_or_bundled(&path).unwrap();
        assert_eq!(
            notice.as_deref(),
            Some("apps.json has an error at line 3; using defaults")
        );
        assert_eq!(
            catalogue.apps().len(),
            Catalogue::bundled().unwrap().apps().len()
        );

        let (_, notice) = Catalogue::load_or_bundled(&dir.path().join("missing.json")).unwrap();
        assert_eq!(notice, None);
    }
}
