//! The Chrome native-messaging host manifest, which tells Chrome where the host is and which
//! extension may start it.

use std::path::{Path, PathBuf};

use serde_json::json;

use crate::{Error, Result};

/// The name the extension passes to `chrome.runtime.connectNative`.
pub const HOST_NAME: &str = "com.neuralfeed.desktop";

/// Chrome extension ids are 32 letters from a to p.
pub fn validate_extension_id(id: &str) -> Result<()> {
    if id.len() == 32 && id.bytes().all(|b| (b'a'..=b'p').contains(&b)) {
        Ok(())
    } else {
        Err(Error::InvalidExtensionId(id.to_owned()))
    }
}

/// The manifest JSON for a host binary at `host_path`, open to one extension only.
pub fn manifest(host_path: &Path, extension_id: &str) -> Result<serde_json::Value> {
    validate_extension_id(extension_id)?;
    Ok(json!({
        "name": HOST_NAME,
        "description": "NeuralFeed desktop companion",
        "path": host_path,
        "type": "stdio",
        "allowed_origins": [format!("chrome-extension://{extension_id}/")],
    }))
}

/// A Chromium-based browser that reads native-messaging manifests from its support folder.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Browser {
    pub name: &'static str,
    /// Under ~/Library/Application Support.
    mac_folder: &'static str,
    /// Under ~/.config.
    linux_folder: &'static str,
}

/// Chrome first: it is always set up, the others only when installed.
pub const BROWSERS: [Browser; 6] = [
    Browser {
        name: "Chrome",
        mac_folder: "Google/Chrome",
        linux_folder: "google-chrome",
    },
    Browser {
        name: "Chrome Beta",
        mac_folder: "Google/Chrome Beta",
        linux_folder: "google-chrome-beta",
    },
    Browser {
        name: "Chrome Canary",
        mac_folder: "Google/Chrome Canary",
        linux_folder: "google-chrome-unstable",
    },
    Browser {
        name: "Chromium",
        mac_folder: "Chromium",
        linux_folder: "chromium",
    },
    Browser {
        name: "Brave",
        mac_folder: "BraveSoftware/Brave-Browser",
        linux_folder: "BraveSoftware/Brave-Browser",
    },
    Browser {
        name: "Edge",
        mac_folder: "Microsoft Edge",
        linux_folder: "microsoft-edge",
    },
];

impl Browser {
    fn folder(&self) -> &'static str {
        if cfg!(target_os = "macos") {
            self.mac_folder
        } else {
            self.linux_folder
        }
    }
}

/// The per-user folder browsers keep their support folders in.
pub fn support_dir() -> Result<PathBuf> {
    let dir = if cfg!(target_os = "macos") {
        dirs::home_dir().map(|home| home.join("Library/Application Support"))
    } else if cfg!(target_os = "linux") {
        dirs::config_dir()
    } else {
        return Err(Error::Unsupported(
            "connecting to Chrome (Windows uses the registry)",
        ));
    };
    dir.ok_or(Error::NoDataDir)
}

/// What to do with a manifest already there that cannot be read or is not valid JSON.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BadFile {
    /// Leave it and fail, as at launch, where nothing should change a file the user may be editing.
    Keep,
    /// Move it to `<name>.json.bak` and write a fresh one, as when the user clicks Connect.
    BackUp,
}

/// A manifest written.
#[derive(Debug)]
pub struct Installed {
    pub path: PathBuf,
    /// Where an unreadable manifest that was there was moved.
    pub backup: Option<PathBuf>,
}

/// What writing the manifest for one browser came to.
#[derive(Debug)]
pub struct Attempt {
    pub browser: &'static str,
    pub result: Result<Installed>,
}

/// Writes the manifest for Chrome and for every other listed browser whose support folder exists
/// under `support`. Each browser is tried on its own, so one bad folder never stops the others;
/// only an invalid id fails the whole call.
pub fn install_all_in(
    support: &Path,
    host_path: &Path,
    extension_id: &str,
    bad_file: BadFile,
) -> Result<Vec<Attempt>> {
    validate_extension_id(extension_id)?;
    let mut attempts = Vec::new();
    for (index, browser) in BROWSERS.iter().enumerate() {
        let folder = support.join(browser.folder());
        if index > 0 && !folder.is_dir() {
            continue;
        }
        attempts.push(Attempt {
            browser: browser.name,
            result: install_in(
                &folder.join("NativeMessagingHosts"),
                host_path,
                extension_id,
                bad_file,
            ),
        });
    }
    Ok(attempts)
}

/// The origins an existing manifest allows, so connecting a second build (a store copy and an
/// unpacked one) keeps the first. A missing file allows none; an unreadable one is an error. An
/// entry that is not `chrome-extension://<id>/` is dropped with a warning, since Chrome would reject
/// the whole manifest for it, and an `allowed_origins` that is not a list counts as empty.
fn existing_origins(path: &Path) -> Result<Vec<String>> {
    let bytes = match std::fs::read(path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(source) => {
            return Err(Error::File {
                path: path.to_owned(),
                source,
            });
        }
    };
    let existing: serde_json::Value =
        serde_json::from_slice(&bytes).map_err(|source| Error::Manifest {
            path: path.to_owned(),
            source,
        })?;
    let list = match &existing["allowed_origins"] {
        serde_json::Value::Array(list) => list,
        serde_json::Value::Null => return Ok(Vec::new()),
        other => {
            tracing::warn!(path = %path.display(), value = %other, "allowed_origins is not a list; ignoring it");
            return Ok(Vec::new());
        }
    };
    Ok(list
        .iter()
        .filter_map(|origin| match origin.as_str() {
            Some(text) if is_extension_origin(text) => Some(text.to_owned()),
            _ => {
                tracing::warn!(path = %path.display(), %origin, "dropping an origin that is not an extension's");
                None
            }
        })
        .collect())
}

/// `chrome-extension://<32 letters a to p>/`, the only origin form Chrome accepts here.
fn is_extension_origin(origin: &str) -> bool {
    origin
        .strip_prefix("chrome-extension://")
        .and_then(|rest| rest.strip_suffix('/'))
        .is_some_and(|id| validate_extension_id(id).is_ok())
}

/// Takes `extension_id` out of the manifest in `dir`, pointing what is left at `host_path`; a
/// manifest left allowing no extension is deleted. Returns whether the id was there.
pub fn remove_in(dir: &Path, host_path: &Path, extension_id: &str) -> Result<bool> {
    let mut manifest = manifest(host_path, extension_id)?;
    let path = dir.join(format!("{HOST_NAME}.json"));
    let origin = format!("chrome-extension://{extension_id}/");
    let origins = existing_origins(&path)?;
    if !origins.contains(&origin) {
        return Ok(false);
    }
    let rest: Vec<_> = origins.into_iter().filter(|o| *o != origin).collect();
    if rest.is_empty() {
        std::fs::remove_file(&path).map_err(|source| Error::File {
            path: path.clone(),
            source,
        })?;
    } else {
        manifest["allowed_origins"] = json!(rest);
        write_atomically(&path, &serde_json::to_vec_pretty(&manifest)?)?;
    }
    tracing::info!(path = %path.display(), "removed an extension from the native messaging manifest");
    Ok(true)
}

/// Takes `extension_id` out of every listed browser's manifest. Returns the browsers it was in,
/// with whether taking it out worked; a browser whose manifest cannot be read is a failure.
pub fn remove_all_in(
    support: &Path,
    host_path: &Path,
    extension_id: &str,
) -> Result<Vec<(&'static str, Result<()>)>> {
    validate_extension_id(extension_id)?;
    Ok(BROWSERS
        .iter()
        .filter_map(|browser| {
            let dir = support.join(browser.folder()).join("NativeMessagingHosts");
            match remove_in(&dir, host_path, extension_id) {
                Ok(false) => None,
                Ok(true) => Some((browser.name, Ok(()))),
                Err(error) => Some((browser.name, Err(error))),
            }
        })
        .collect())
}

/// Takes `extension_id` out of the manifest wherever a browser has it.
pub fn remove(host_path: &Path, extension_id: &str) -> Result<Vec<(&'static str, Result<()>)>> {
    remove_all_in(&support_dir()?, host_path, extension_id)
}

/// Writes the manifest into `dir`, keeping the extensions it already allows.
pub fn install_in(
    dir: &Path,
    host_path: &Path,
    extension_id: &str,
    bad_file: BadFile,
) -> Result<Installed> {
    let mut manifest = manifest(host_path, extension_id)?;
    std::fs::create_dir_all(dir).map_err(|source| Error::File {
        path: dir.to_owned(),
        source,
    })?;
    let path = dir.join(format!("{HOST_NAME}.json"));
    let mut backup = None;
    let mut origins = match (existing_origins(&path), bad_file) {
        (Ok(origins), _) => origins,
        (Err(error), BadFile::Keep) => return Err(error),
        (Err(error), BadFile::BackUp) => {
            let mut moved = path.as_os_str().to_owned();
            moved.push(".bak");
            let moved = PathBuf::from(moved);
            std::fs::rename(&path, &moved).map_err(|source| Error::File {
                path: path.clone(),
                source,
            })?;
            tracing::warn!(%error, backup = %moved.display(), "replaced an unreadable manifest");
            backup = Some(moved);
            Vec::new()
        }
    };
    let origin = format!("chrome-extension://{extension_id}/");
    if !origins.contains(&origin) {
        origins.push(origin);
    }
    manifest["allowed_origins"] = json!(origins);
    write_atomically(&path, &serde_json::to_vec_pretty(&manifest)?)?;
    tracing::info!(path = %path.display(), "installed the native messaging manifest");
    Ok(Installed { path, backup })
}

/// Writes `bytes` to a temporary file next to `path` and renames it over `path`, so Chrome never
/// reads a half-written manifest and a crash never leaves a truncated one.
fn write_atomically(path: &Path, bytes: &[u8]) -> Result<()> {
    let mut temp = path.as_os_str().to_owned();
    temp.push(".tmp");
    let temp = PathBuf::from(temp);
    let file_error = |source| Error::File {
        path: temp.clone(),
        source,
    };
    std::fs::write(&temp, bytes).map_err(file_error)?;
    // Chrome reads it as the user; nobody else needs to write it.
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&temp, std::fs::Permissions::from_mode(0o644))
            .map_err(file_error)?;
    }
    std::fs::rename(&temp, path).map_err(|source| {
        let _ = std::fs::remove_file(&temp);
        Error::File {
            path: path.to_owned(),
            source,
        }
    })
}

/// Writes the manifest where Chrome and the other installed browsers look for it.
pub fn install(host_path: &Path, extension_id: &str, bad_file: BadFile) -> Result<Vec<Attempt>> {
    install_all_in(&support_dir()?, host_path, extension_id, bad_file)
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "abcdefghijklmnopabcdefghijklmnop";

    #[test]
    fn writes_a_manifest_for_one_extension() {
        let dir = tempfile::tempdir().unwrap();
        let path = install_in(
            dir.path(),
            Path::new("/Applications/NeuralFeed.app/Contents/MacOS/neuralfeed-desktop"),
            ID,
            BadFile::Keep,
        )
        .unwrap()
        .path;
        assert!(path.ends_with("com.neuralfeed.desktop.json"));
        let written: serde_json::Value =
            serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
        assert_eq!(written["name"], HOST_NAME);
        assert_eq!(written["type"], "stdio");
        assert_eq!(
            written["path"],
            "/Applications/NeuralFeed.app/Contents/MacOS/neuralfeed-desktop"
        );
        assert_eq!(
            written["allowed_origins"],
            serde_json::json!([format!("chrome-extension://{ID}/")])
        );
    }

    #[test]
    fn rejects_bad_extension_ids() {
        for bad in [
            "",
            "abc",
            &"q".repeat(32),
            &"A".repeat(32),
            "abcdefghijklmnopabcdefghijklmno/",
        ] {
            assert!(validate_extension_id(bad).is_err(), "{bad}");
        }
        assert!(validate_extension_id(ID).is_ok());
    }

    #[test]
    fn installs_for_chrome_and_each_browser_present() {
        let support = tempfile::tempdir().unwrap();
        let brave = BROWSERS[4];
        std::fs::create_dir_all(support.path().join(brave.folder())).unwrap();
        let host = Path::new("/Applications/NeuralFeed.app/Contents/MacOS/neuralfeed-desktop");
        let attempts = install_all_in(support.path(), host, ID, BadFile::Keep).unwrap();
        let names: Vec<_> = attempts.iter().map(|a| a.browser).collect();
        assert_eq!(names, vec!["Chrome", "Brave"]);
        for attempt in &attempts {
            let path = &attempt.result.as_ref().unwrap().path;
            assert!(path.exists());
            assert!(path.parent().unwrap().ends_with("NativeMessagingHosts"));
        }
        // Edge is not installed, so nothing is written for it.
        assert!(!support.path().join(BROWSERS[5].folder()).exists());
    }

    #[test]
    fn one_browser_failing_leaves_the_others_connected() {
        let support = tempfile::tempdir().unwrap();
        let brave = BROWSERS[4];
        // A file where Brave's NativeMessagingHosts folder should be: that folder cannot be made.
        std::fs::create_dir_all(support.path().join(brave.folder())).unwrap();
        std::fs::write(
            support
                .path()
                .join(brave.folder())
                .join("NativeMessagingHosts"),
            "",
        )
        .unwrap();
        let attempts =
            install_all_in(support.path(), Path::new("/new"), ID, BadFile::Keep).unwrap();
        assert_eq!(attempts[0].browser, "Chrome");
        assert!(attempts[0].result.is_ok());
        assert_eq!(attempts[1].browser, "Brave");
        assert!(attempts[1].result.is_err());
    }

    #[test]
    fn an_invalid_id_fails_before_any_browser() {
        let support = tempfile::tempdir().unwrap();
        let error =
            install_all_in(support.path(), Path::new("/new"), "nope", BadFile::Keep).unwrap_err();
        assert!(matches!(error, Error::InvalidExtensionId(_)), "{error}");
        assert!(!support.path().join(BROWSERS[0].folder()).exists());
    }

    const OTHER: &str = "ponmlkjihgfedcbaponmlkjihgfedcba";

    fn origins(path: &Path) -> serde_json::Value {
        let written: serde_json::Value =
            serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
        written["allowed_origins"].clone()
    }

    #[test]
    fn keeps_the_extensions_already_allowed() {
        let dir = tempfile::tempdir().unwrap();
        let host = Path::new("/Applications/NeuralFeed.app/Contents/MacOS/neuralfeed-desktop");
        install_in(dir.path(), host, ID, BadFile::Keep).unwrap();
        let path = install_in(dir.path(), host, OTHER, BadFile::Keep)
            .unwrap()
            .path;
        let both = serde_json::json!([
            format!("chrome-extension://{ID}/"),
            format!("chrome-extension://{OTHER}/")
        ]);
        assert_eq!(origins(&path), both);
        // Connecting the same id again adds nothing.
        install_in(dir.path(), host, ID, BadFile::Keep).unwrap();
        assert_eq!(origins(&path), both);
    }

    #[test]
    fn keeps_origins_from_a_manifest_written_by_hand() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(format!("{HOST_NAME}.json"));
        std::fs::write(
            &path,
            r#"{"name":"com.neuralfeed.desktop","path":"/old","type":"stdio","allowed_origins":["chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/"]}"#,
        )
        .unwrap();
        install_in(dir.path(), Path::new("/new"), ID, BadFile::Keep).unwrap();
        let written: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        assert_eq!(written["path"], "/new");
        assert_eq!(
            written["allowed_origins"],
            serde_json::json!([
                "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/",
                format!("chrome-extension://{ID}/")
            ])
        );
    }

    #[test]
    fn refuses_to_overwrite_a_manifest_it_cannot_read() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(format!("{HOST_NAME}.json"));
        std::fs::write(&path, "{ not json").unwrap();
        let error = install_in(dir.path(), Path::new("/new"), ID, BadFile::Keep).unwrap_err();
        assert!(matches!(error, Error::Manifest { .. }), "{error}");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "{ not json");
    }

    #[test]
    fn backs_up_a_manifest_it_cannot_read_when_asked() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(format!("{HOST_NAME}.json"));
        std::fs::write(&path, "{ not json").unwrap();
        let installed = install_in(dir.path(), Path::new("/new"), ID, BadFile::BackUp).unwrap();
        let backup = installed.backup.unwrap();
        assert!(backup.ends_with(format!("{HOST_NAME}.json.bak")));
        assert_eq!(std::fs::read_to_string(&backup).unwrap(), "{ not json");
        assert_eq!(
            origins(&path),
            serde_json::json!([format!("chrome-extension://{ID}/")])
        );
        // A readable file is never backed up.
        let again = install_in(dir.path(), Path::new("/new"), ID, BadFile::BackUp).unwrap();
        assert!(again.backup.is_none());
    }

    #[test]
    fn drops_origins_that_are_not_an_extensions() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(format!("{HOST_NAME}.json"));
        std::fs::write(
            &path,
            r#"{"allowed_origins":["chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","chrome-extension://*/",7,"chrome-extension://bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/"]}"#,
        )
        .unwrap();
        install_in(dir.path(), Path::new("/new"), ID, BadFile::Keep).unwrap();
        assert_eq!(
            origins(&path),
            serde_json::json!([
                "chrome-extension://bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/",
                format!("chrome-extension://{ID}/")
            ])
        );
    }

    #[test]
    fn treats_allowed_origins_that_is_not_a_list_as_empty() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(format!("{HOST_NAME}.json"));
        std::fs::write(&path, r#"{"allowed_origins":"chrome-extension://x/"}"#).unwrap();
        install_in(dir.path(), Path::new("/new"), ID, BadFile::Keep).unwrap();
        assert_eq!(
            origins(&path),
            serde_json::json!([format!("chrome-extension://{ID}/")])
        );
    }

    #[test]
    fn removes_one_id_and_deletes_the_manifest_with_the_last() {
        let support = tempfile::tempdir().unwrap();
        let host = Path::new("/new");
        let attempts = install_all_in(support.path(), host, ID, BadFile::Keep).unwrap();
        let path = attempts[0].result.as_ref().unwrap().path.clone();
        install_all_in(support.path(), host, OTHER, BadFile::Keep).unwrap();
        let removed = remove_all_in(support.path(), host, ID).unwrap();
        assert_eq!(removed.len(), 1);
        assert_eq!(removed[0].0, "Chrome");
        assert!(removed[0].1.is_ok());
        assert_eq!(
            origins(&path),
            serde_json::json!([format!("chrome-extension://{OTHER}/")])
        );
        // An id no browser has is in no result.
        assert!(remove_all_in(support.path(), host, ID).unwrap().is_empty());
        remove_all_in(support.path(), host, OTHER).unwrap();
        assert!(!path.exists());
    }

    #[cfg(unix)]
    #[test]
    fn writes_a_manifest_anyone_can_read_and_only_the_user_can_write() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let path = install_in(dir.path(), Path::new("/new"), ID, BadFile::Keep)
            .unwrap()
            .path;
        let mode = std::fs::metadata(path).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o644);
    }

    #[test]
    fn replaces_the_manifest_without_leaving_a_temporary_file() {
        let dir = tempfile::tempdir().unwrap();
        install_in(dir.path(), Path::new("/old"), ID, BadFile::Keep).unwrap();
        install_in(dir.path(), Path::new("/new"), ID, BadFile::Keep).unwrap();
        let names: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        assert_eq!(names, vec![format!("{HOST_NAME}.json")]);
    }
}
