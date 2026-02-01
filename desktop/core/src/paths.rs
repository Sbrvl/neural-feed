//! Where the companion keeps its files: the per-user data directory, never anything shared.

use std::path::PathBuf;

use crate::{Error, Result};

/// Same as the Tauri app identifier, so the app and the native host share one directory.
pub const APP_ID: &str = "com.neuralfeed.desktop";

/// `~/Library/Application Support/com.neuralfeed.desktop` on macOS.
pub fn data_dir() -> Result<PathBuf> {
    let dir = dirs::data_dir().ok_or(Error::NoDataDir)?.join(APP_ID);
    std::fs::create_dir_all(&dir).map_err(|source| Error::File {
        path: dir.clone(),
        source,
    })?;
    Ok(dir)
}

/// `~/Library/Caches/com.neuralfeed.desktop`: what can be rebuilt, such as app icons.
pub fn cache_dir() -> Result<PathBuf> {
    Ok(dirs::cache_dir().ok_or(Error::NoDataDir)?.join(APP_ID))
}

pub fn db_path() -> Result<PathBuf> {
    Ok(data_dir()?.join("neuralfeed.sqlite3"))
}

pub fn settings_path() -> Result<PathBuf> {
    Ok(data_dir()?.join("settings.json"))
}

/// The user's app list overrides, in the bundled list's format.
pub fn overrides_path() -> Result<PathBuf> {
    Ok(data_dir()?.join("apps.json"))
}
