//! What the windows can ask for. Every change emits `changed`, so each open window reads again.
//! A plain command runs on the main thread, so those that wait on the store, the disk or Launch
//! Services are `async`: they run on the async runtime and never stall the windows or the tray.

use std::path::PathBuf;
use std::sync::Arc;

use base64::Engine;
use neuralfeed_desktop_core::activity::DayActivity;
use neuralfeed_desktop_core::catalogue::AppInfo;
use neuralfeed_desktop_core::store::{BrowserConfig, HistoryBounds, RecordedSpan, Rollup};
use neuralfeed_desktop_core::{manifest, now_ms, paths, platform};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};
use tauri_plugin_autostart::ManagerExt;

use crate::error::{AppError, AppResult};
use crate::recorder::Recorder;
use crate::windows;

/// Where "Add to Chrome" leads until the extension is in the Chrome Web Store.
const EXTENSION_HELP: &str = "https://github.com/Sbrvl/Neural-Feed#quickstart";
/// App icons are drawn at 32 pt; this is 2x.
const ICON_PX: f64 = 64.0;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct History {
    /// Every scope the extension sent for the days.
    rollups: Vec<Rollup>,
    /// The app's spans in the range; those not acknowledged are in no rollup yet.
    spans: Vec<RecordedSpan>,
    /// The span still open, up to the last sample.
    open: Option<RecordedSpan>,
    /// The browser's time per site and its feed sessions, by day.
    activity: Vec<DayActivity>,
    now: i64,
}

/// What is stored for days `from` to `to` (day keys, both included) and the ms range they cover.
/// The window merges it with the core, so browser time is counted once.
#[tauri::command(async)]
pub fn history(
    recorder: State<'_, Arc<Recorder>>,
    from: String,
    to: String,
    from_ms: i64,
    to_ms: i64,
) -> AppResult<History> {
    let (rollups, spans, activity) = {
        let store = recorder.store.lock()?;
        (
            store.rollups_between(&from, &to)?,
            store.events_between(from_ms, to_ms)?,
            store.activity_between(&from, &to)?,
        )
    };
    Ok(History {
        rollups,
        spans,
        open: recorder
            .sessionizer
            .lock()?
            .current()
            .map(|open| RecordedSpan::new(open, false)),
        activity,
        now: now_ms(),
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    paused_until: Option<i64>,
    focus_until: Option<i64>,
    /// Recording which app is in front is switched on.
    recording: bool,
    /// Problems to show, such as a settings file that could not be used.
    notices: Vec<String>,
    /// Running from the disk image or a translocated copy.
    misplaced: bool,
    /// When the Chrome extension last synced, since the last delete.
    extension_seen_at: Option<i64>,
}

#[tauri::command(async)]
pub fn status(recorder: State<'_, Arc<Recorder>>) -> AppResult<Status> {
    let now = now_ms();
    let extension_seen_at = recorder.store.lock()?.extension_seen_at()?;
    let settings = recorder.settings.lock()?;
    let live = |at: Option<i64>| at.filter(|&until| until > now);
    Ok(Status {
        paused_until: live(settings.paused_until),
        focus_until: live(settings.focus_until),
        recording: settings.record_apps,
        notices: recorder.notices.clone(),
        misplaced: recorder.misplaced,
        extension_seen_at,
    })
}

#[tauri::command]
pub fn pause(app: AppHandle, recorder: State<'_, Arc<Recorder>>, minutes: u32) -> AppResult<i64> {
    let until = now_ms() + i64::from(minutes) * 60_000;
    recorder.update_settings(|s| s.paused_until = Some(until))?;
    recorder.flush()?;
    tracing::info!(minutes, "paused");
    recorder.changed(&app);
    Ok(until)
}

#[tauri::command]
pub fn resume(app: AppHandle, recorder: State<'_, Arc<Recorder>>) -> AppResult<()> {
    recorder.update_settings(|s| s.paused_until = None)?;
    tracing::info!("resumed");
    recorder.changed(&app);
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsView {
    record_apps: bool,
    onboarded: bool,
    menu_bar_ring: bool,
    launch_at_login: bool,
    extension_id: Option<String>,
    /// When the extension last connected, since the last delete.
    extension_seen_at: Option<i64>,
    excluded_apps: Vec<String>,
    distraction_apps: Vec<String>,
    #[serde(flatten)]
    history: HistoryBounds,
}

#[tauri::command(async)]
pub fn get_settings(app: AppHandle, recorder: State<'_, Arc<Recorder>>) -> AppResult<SettingsView> {
    let settings = recorder.settings.lock()?.clone();
    let store = recorder.store.lock()?;
    Ok(SettingsView {
        record_apps: settings.record_apps,
        onboarded: settings.onboarded,
        menu_bar_ring: settings.menu_bar_ring,
        launch_at_login: app.autolaunch().is_enabled()?,
        extension_id: settings.extension_id,
        extension_seen_at: store.extension_seen_at()?,
        excluded_apps: settings.excluded_apps,
        distraction_apps: settings.distraction_apps,
        history: store.history_bounds()?,
    })
}

/// Switches from first run and Settings; a missing one stays as it is.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Preferences {
    record_apps: Option<bool>,
    onboarded: Option<bool>,
    menu_bar_ring: Option<bool>,
}

#[tauri::command]
pub fn update_preferences(
    app: AppHandle,
    recorder: State<'_, Arc<Recorder>>,
    preferences: Preferences,
) -> AppResult<()> {
    if preferences.record_apps == Some(false) {
        // The open span ends now, not at the next sample.
        recorder.flush()?;
    }
    recorder.update_settings(|s| {
        s.record_apps = preferences.record_apps.unwrap_or(s.record_apps);
        s.onboarded = preferences.onboarded.unwrap_or(s.onboarded);
        s.menu_bar_ring = preferences.menu_bar_ring.unwrap_or(s.menu_bar_ring);
    })?;
    tracing::info!(?preferences, "preferences changed");
    recorder.changed(&app);
    Ok(())
}

#[tauri::command]
pub fn set_launch_at_login(
    app: AppHandle,
    recorder: State<'_, Arc<Recorder>>,
    enabled: bool,
) -> AppResult<()> {
    if enabled && recorder.misplaced {
        return Err(AppError::Misplaced);
    }
    let launcher = app.autolaunch();
    if enabled {
        launcher.enable()?;
    } else {
        launcher.disable()?;
    }
    tracing::info!(enabled, "launch at login changed");
    recorder.changed(&app);
    Ok(())
}

/// Trimmed, without blanks or case-insensitive duplicates.
fn clean_ids(ids: Vec<String>) -> Vec<String> {
    let mut ids: Vec<String> = ids
        .into_iter()
        .map(|id| id.trim().to_owned())
        .filter(|id| !id.is_empty())
        .collect();
    ids.sort_unstable_by_key(|id| id.to_lowercase());
    ids.dedup_by_key(|id| id.to_lowercase());
    ids
}

#[tauri::command]
pub fn set_excluded_apps(
    app: AppHandle,
    recorder: State<'_, Arc<Recorder>>,
    apps: Vec<String>,
) -> AppResult<()> {
    let apps = clean_ids(apps);
    recorder.update_settings(|s| s.excluded_apps = apps)?;
    recorder.changed(&app);
    Ok(())
}

#[tauri::command]
pub fn set_distraction_apps(
    app: AppHandle,
    recorder: State<'_, Arc<Recorder>>,
    apps: Vec<String>,
) -> AppResult<()> {
    let apps = clean_ids(apps);
    recorder.update_settings(|s| s.distraction_apps = apps)?;
    recorder.changed(&app);
    Ok(())
}

/// Starts a Focus session: distraction apps are hidden until it ends.
#[tauri::command]
pub fn start_focus(
    app: AppHandle,
    recorder: State<'_, Arc<Recorder>>,
    minutes: u32,
) -> AppResult<i64> {
    let until = now_ms() + i64::from(minutes) * 60_000;
    recorder.update_settings(|s| s.focus_until = Some(until))?;
    tracing::info!(minutes, "focus started");
    recorder.changed(&app);
    Ok(until)
}

#[tauri::command]
pub fn stop_focus(app: AppHandle, recorder: State<'_, Arc<Recorder>>) -> AppResult<()> {
    recorder.update_settings(|s| s.focus_until = None)?;
    tracing::info!("focus stopped");
    recorder.changed(&app);
    Ok(())
}

#[tauri::command]
pub fn list_apps(recorder: State<'_, Arc<Recorder>>) -> Vec<AppInfo> {
    recorder.catalogue.apps()
}

/// Letters, digits, dots, hyphens and underscores, as bundle ids are: safe as a file name.
fn is_bundle_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 255
        && !id.starts_with('.')
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'_'))
}

/// An installed app's icon as a PNG data URL, read from its bundle once and then from the
/// cache. `None` when no app has that bundle id.
#[tauri::command(async)]
pub fn app_icon(bundle_id: String) -> AppResult<Option<String>> {
    if !is_bundle_id(&bundle_id) {
        return Err(AppError::InvalidBundleId(bundle_id));
    }
    let cached = paths::cache_dir()?
        .join("icons")
        .join(format!("{bundle_id}.png"));
    let png = match std::fs::read(&cached) {
        Ok(png) => png,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            let Some(png) = platform::app_icon_png(&bundle_id, ICON_PX) else {
                return Ok(None);
            };
            write_file(&cached, &png)?;
            png
        }
        Err(source) => {
            return Err(neuralfeed_desktop_core::Error::File {
                path: cached,
                source,
            }
            .into());
        }
    };
    let data = base64::engine::general_purpose::STANDARD.encode(png);
    Ok(Some(format!("data:image/png;base64,{data}")))
}

fn write_file(path: &std::path::Path, bytes: &[u8]) -> AppResult<()> {
    let file_error = |source| neuralfeed_desktop_core::Error::File {
        path: path.to_owned(),
        source,
    };
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(file_error)?;
    }
    std::fs::write(path, bytes).map_err(file_error)?;
    Ok(())
}

/// How connecting went in one browser.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserLink {
    browser: &'static str,
    /// Why this browser could not be connected.
    error: Option<String>,
    /// Where an unreadable link file that was there was moved before writing a fresh one.
    backup: Option<PathBuf>,
}

/// Installs the native-messaging manifest for this extension, pointing Chrome and the other
/// installed Chromium browsers at this binary. Returns how each browser went; the id is saved
/// once at least one browser has it.
#[tauri::command(async)]
pub fn connect_chrome(
    app: AppHandle,
    recorder: State<'_, Arc<Recorder>>,
    extension_id: String,
) -> AppResult<Vec<BrowserLink>> {
    if recorder.misplaced {
        return Err(AppError::Misplaced);
    }
    let extension_id = extension_id.trim().to_owned();
    let host = std::env::current_exe().map_err(neuralfeed_desktop_core::Error::from)?;
    let attempts = manifest::install(&host, &extension_id, manifest::BadFile::BackUp)?;
    if attempts.iter().any(|attempt| attempt.result.is_ok()) {
        recorder.update_settings(|s| {
            s.extension_id = Some(extension_id);
            s.registered_exe = Some(host);
        })?;
        recorder.changed(&app);
    }
    Ok(attempts
        .into_iter()
        .map(|attempt| match attempt.result {
            Ok(installed) => BrowserLink {
                browser: attempt.browser,
                error: None,
                backup: installed.backup,
            },
            Err(error) => BrowserLink {
                browser: attempt.browser,
                error: Some(error.to_string()),
                backup: None,
            },
        })
        .collect())
}

/// Takes this extension id out of every browser's link; returns the browsers it was in and how
/// each went. The saved id is cleared once every browser that had it lost it.
#[tauri::command(async)]
pub fn disconnect_chrome(
    app: AppHandle,
    recorder: State<'_, Arc<Recorder>>,
    extension_id: String,
) -> AppResult<Vec<BrowserLink>> {
    if recorder.misplaced {
        return Err(AppError::Misplaced);
    }
    let extension_id = extension_id.trim().to_owned();
    let host = std::env::current_exe().map_err(neuralfeed_desktop_core::Error::from)?;
    let results = manifest::remove(&host, &extension_id)?;
    if results.iter().all(|(_, result)| result.is_ok()) {
        recorder.update_settings(|s| {
            if s.extension_id.as_deref() == Some(extension_id.as_str()) {
                s.extension_id = None;
            }
        })?;
        recorder.changed(&app);
    }
    Ok(results
        .into_iter()
        .map(|(browser, result)| BrowserLink {
            browser,
            error: result.err().map(|error| error.to_string()),
            backup: None,
        })
        .collect())
}

/// Opens how to install the Chrome extension in the default browser.
#[tauri::command]
pub fn open_extension_help() -> AppResult<()> {
    std::process::Command::new("open")
        .arg(EXTENSION_HELP)
        .status()
        .map_err(neuralfeed_desktop_core::Error::from)?;
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserConfigView {
    revision: i64,
    #[serde(flatten)]
    config: BrowserConfig,
}

/// The site rules, switches and settings the extension enforces, once either side has set them.
#[tauri::command(async)]
pub fn browser_config(recorder: State<'_, Arc<Recorder>>) -> AppResult<Option<BrowserConfigView>> {
    let stored = recorder.store.lock()?.browser_config()?;
    Ok(stored.map(|(revision, config)| BrowserConfigView { revision, config }))
}

/// Saves an edit made in the app as the next revision, after the extension's own checks; the
/// extension takes it in its next session.
#[tauri::command(async)]
pub fn set_browser_config(
    app: AppHandle,
    recorder: State<'_, Arc<Recorder>>,
    config: BrowserConfig,
) -> AppResult<i64> {
    config.validate()?;
    let revision = recorder.store.lock()?.set_browser_config(&config)?;
    recorder.changed(&app);
    Ok(revision)
}

/// Writes everything stored to a JSON file in Downloads and shows it in Finder. Returns its path.
#[tauri::command(async)]
pub fn export_data(recorder: State<'_, Arc<Recorder>>) -> AppResult<String> {
    let mut settings = serde_json::to_value(recorder.settings.lock()?.clone())?;
    if let Some(map) = settings.as_object_mut() {
        // Where the app was installed is not the user's data.
        map.remove("registeredExe");
    }
    let export = serde_json::json!({
        "app": "NeuralFeed for Mac",
        "version": env!("CARGO_PKG_VERSION"),
        "exportedAt": now_ms(),
        "settings": settings,
        "data": recorder.store.lock()?.export()?,
    });
    let dir = dirs::download_dir()
        .or_else(dirs::home_dir)
        .ok_or(neuralfeed_desktop_core::Error::NoDataDir)?;
    let path = unused_path(&dir, "NeuralFeed export", "json");
    write_file(&path, &serde_json::to_vec_pretty(&export)?)?;
    std::process::Command::new("open")
        .arg("-R")
        .arg(&path)
        .status()
        .map_err(neuralfeed_desktop_core::Error::from)?;
    tracing::info!(path = %path.display(), "exported");
    Ok(path.display().to_string())
}

/// `dir/name.ext`, or `dir/name 2.ext` and so on when that exists, as Finder names copies.
fn unused_path(dir: &std::path::Path, name: &str, ext: &str) -> PathBuf {
    let candidate = |n: u32| match n {
        1 => dir.join(format!("{name}.{ext}")),
        n => dir.join(format!("{name} {n}.{ext}")),
    };
    (1..)
        .map(candidate)
        .find(|path| !path.exists())
        .unwrap_or_else(|| candidate(1))
}

/// Deletes all history in the app, and in the extension the next time it connects. Settings
/// stay.
#[tauri::command(async)]
pub fn delete_everything(app: AppHandle, recorder: State<'_, Arc<Recorder>>) -> AppResult<()> {
    // The open span is history too: dropped, not stored.
    drop(recorder.sessionizer.lock()?.flush());
    recorder.store.lock()?.wipe_all()?;
    tracing::info!("deleted everything");
    recorder.changed(&app);
    Ok(())
}

/// Opens the app window on a route (today, week, sites, feeds or limits).
#[tauri::command]
pub fn open_window(app: AppHandle, route: String) -> AppResult<()> {
    windows::open_main(&app, &route)
}

#[tauri::command]
pub fn open_settings(app: AppHandle, pane: Option<String>) -> AppResult<()> {
    windows::open_settings(&app, pane.as_deref())
}

#[tauri::command]
pub fn quit(app: AppHandle) {
    app.exit(0);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_are_trimmed_and_deduplicated_ignoring_case() {
        let ids = vec![
            " com.b.App ".into(),
            "com.a.app".into(),
            "COM.A.APP".into(),
            String::new(),
        ];
        assert_eq!(clean_ids(ids), vec!["com.a.app", "com.b.App"]);
    }

    #[test]
    fn bundle_ids_are_safe_file_names() {
        assert!(is_bundle_id("com.apple.Safari"));
        assert!(is_bundle_id("org.mozilla.firefox_beta-2"));
        for bad in ["", "../etc/passwd", "com/apple", ".hidden", "a b"] {
            assert!(!is_bundle_id(bad), "{bad:?}");
        }
    }

    #[test]
    fn exports_never_overwrite() {
        let dir = tempfile::tempdir().unwrap();
        let first = unused_path(dir.path(), "NeuralFeed export", "json");
        assert_eq!(first, dir.path().join("NeuralFeed export.json"));
        std::fs::write(&first, "{}").unwrap();
        assert_eq!(
            unused_path(dir.path(), "NeuralFeed export", "json"),
            dir.path().join("NeuralFeed export 2.json")
        );
    }

    #[test]
    fn preferences_refuse_unknown_switches() {
        let parsed: Preferences = serde_json::from_str(r#"{"recordApps": true}"#).unwrap();
        assert_eq!(parsed.record_apps, Some(true));
        assert!(serde_json::from_str::<Preferences>(r#"{"recordEverything": true}"#).is_err());
    }
}
