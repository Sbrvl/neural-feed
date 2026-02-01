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

/// Chrome's per-user manifest directory.
pub fn hosts_dir() -> Result<PathBuf> {
    let dir = if cfg!(target_os = "macos") {
        dirs::home_dir()
            .map(|home| home.join("Library/Application Support/Google/Chrome/NativeMessagingHosts"))
    } else if cfg!(target_os = "linux") {
        dirs::config_dir().map(|config| config.join("google-chrome/NativeMessagingHosts"))
    } else {
        return Err(Error::Unsupported(
            "connecting to Chrome (Windows uses the registry)",
        ));
    };
    dir.ok_or(Error::NoDataDir)
}

/// Writes the manifest into `dir` and returns its path.
pub fn install_in(dir: &Path, host_path: &Path, extension_id: &str) -> Result<PathBuf> {
    let manifest = manifest(host_path, extension_id)?;
    std::fs::create_dir_all(dir).map_err(|source| Error::File {
        path: dir.to_owned(),
        source,
    })?;
    let path = dir.join(format!("{HOST_NAME}.json"));
    std::fs::write(&path, serde_json::to_vec_pretty(&manifest)?).map_err(|source| Error::File {
        path: path.clone(),
        source,
    })?;
    tracing::info!(path = %path.display(), "installed the native messaging manifest");
    Ok(path)
}

/// Writes the manifest where Chrome looks for it.
pub fn install(host_path: &Path, extension_id: &str) -> Result<PathBuf> {
    install_in(&hosts_dir()?, host_path, extension_id)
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
        )
        .unwrap();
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
}
