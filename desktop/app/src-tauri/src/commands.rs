//! What the tray panel can ask for.

use std::collections::BTreeMap;
use std::sync::Arc;

use neuralfeed_desktop_core::catalogue::AppInfo;
use neuralfeed_desktop_core::manifest;
use neuralfeed_desktop_core::model::Mode;
use neuralfeed_desktop_core::now_ms;
use neuralfeed_desktop_core::store::{BrowserConfig, Rollup};
use serde::Serialize;
use tauri::{AppHandle, State};
use tauri_plugin_autostart::ManagerExt;

use crate::error::{AppError, AppResult};
use crate::recorder::Recorder;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Today {
    /// Recorded milliseconds per mode since `since`, the open span included.
    by_mode: BTreeMap<Mode, i64>,
    /// The mode of the app in front right now, if it counts.
    current: Option<Mode>,
    paused_until: Option<i64>,
    focus_until: Option<i64>,
    /// Problems to show, such as a settings file that could not be used.
    notices: Vec<String>,
    /// Running from the disk image or a translocated copy.
    misplaced: bool,
}

#[tauri::command]
pub fn today(recorder: State<'_, Arc<Recorder>>, since: i64) -> AppResult<Today> {
    let now = now_ms();
    let mut by_mode = recorder.store.lock()?.totals_since(since)?;
    let current = recorder.sessionizer.lock()?.current();
    if let Some(open) = &current {
        *by_mode.entry(open.mode).or_default() +=
            (open.ended_at - open.started_at.max(since)).max(0);
    }
    let (paused_until, focus_until) = {
        let settings = recorder.settings.lock()?;
        let live = |at: Option<i64>| at.filter(|&until| until > now);
        (live(settings.paused_until), live(settings.focus_until))
    };
    Ok(Today {
        by_mode,
        current: current.map(|open| open.mode),
        paused_until,
        focus_until,
        notices: recorder.notices.clone(),
        misplaced: recorder.misplaced,
    })
}

#[tauri::command]
pub fn pause(recorder: State<'_, Arc<Recorder>>, minutes: u32) -> AppResult<i64> {
    let until = now_ms() + i64::from(minutes) * 60_000;
    recorder.update_settings(|s| s.paused_until = Some(until))?;
    recorder.flush()?;
    tracing::info!(minutes, "paused");
    Ok(until)
}

#[tauri::command]
pub fn resume(recorder: State<'_, Arc<Recorder>>) -> AppResult<()> {
    recorder.update_settings(|s| s.paused_until = None)?;
    tracing::info!("resumed");
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsView {
    extension_id: Option<String>,
    excluded_apps: Vec<String>,
    distraction_apps: Vec<String>,
    launch_at_login: bool,
}

#[tauri::command]
pub fn get_settings(app: AppHandle, recorder: State<'_, Arc<Recorder>>) -> AppResult<SettingsView> {
    let settings = recorder.settings.lock()?.clone();
    Ok(SettingsView {
        extension_id: settings.extension_id,
        excluded_apps: settings.excluded_apps,
        distraction_apps: settings.distraction_apps,
        launch_at_login: app.autolaunch().is_enabled()?,
    })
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
        launcher.enable()?
    } else {
        launcher.disable()?
    }
    tracing::info!(enabled, "launch at login changed");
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
pub fn set_excluded_apps(recorder: State<'_, Arc<Recorder>>, apps: Vec<String>) -> AppResult<()> {
    let apps = clean_ids(apps);
    recorder.update_settings(|s| s.excluded_apps = apps)?;
    Ok(())
}

#[tauri::command]
pub fn set_distraction_apps(
    recorder: State<'_, Arc<Recorder>>,
    apps: Vec<String>,
) -> AppResult<()> {
    let apps = clean_ids(apps);
    recorder.update_settings(|s| s.distraction_apps = apps)?;
    Ok(())
}

/// Starts a Focus session: distraction apps are hidden until it ends.
#[tauri::command]
pub fn start_focus(recorder: State<'_, Arc<Recorder>>, minutes: u32) -> AppResult<i64> {
    let until = now_ms() + i64::from(minutes) * 60_000;
    recorder.update_settings(|s| s.focus_until = Some(until))?;
    tracing::info!(minutes, "focus started");
    Ok(until)
}

#[tauri::command]
pub fn stop_focus(recorder: State<'_, Arc<Recorder>>) -> AppResult<()> {
    recorder.update_settings(|s| s.focus_until = None)?;
    tracing::info!("focus stopped");
    Ok(())
}

#[tauri::command]
pub fn list_apps(recorder: State<'_, Arc<Recorder>>) -> Vec<AppInfo> {
    recorder.catalogue.apps()
}

/// Installs the native-messaging manifest for this extension, pointing Chrome and the other
/// installed Chromium browsers at this binary. Returns the browsers connected.
#[tauri::command]
pub fn connect_chrome(
    recorder: State<'_, Arc<Recorder>>,
    extension_id: String,
) -> AppResult<Vec<&'static str>> {
    if recorder.misplaced {
        return Err(AppError::Misplaced);
    }
    let extension_id = extension_id.trim().to_owned();
    let host = std::env::current_exe().map_err(neuralfeed_desktop_core::Error::from)?;
    let installed = manifest::install(&host, &extension_id)?;
    recorder.update_settings(|s| {
        s.extension_id = Some(extension_id);
        s.registered_exe = Some(host);
    })?;
    Ok(installed.into_iter().map(|item| item.browser).collect())
}

/// The rollups the extension sent for days `from` to `to` (both included), every scope. Summing
/// the scopes gives the whole day: the extension already trimmed desktop time the browser covered.
#[tauri::command]
pub fn rollups(
    recorder: State<'_, Arc<Recorder>>,
    from: String,
    to: String,
) -> AppResult<Vec<Rollup>> {
    Ok(recorder.store.lock()?.rollups_between(&from, &to)?)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserConfigView {
    revision: i64,
    #[serde(flatten)]
    config: BrowserConfig,
}

/// The site rules, switches and settings the extension enforces, once either side has set them.
#[tauri::command]
pub fn browser_config(recorder: State<'_, Arc<Recorder>>) -> AppResult<Option<BrowserConfigView>> {
    let stored = recorder.store.lock()?.browser_config()?;
    Ok(stored.map(|(revision, config)| BrowserConfigView { revision, config }))
}

/// Saves an edit made in the app as the next revision; the native host pushes it to the
/// extension after its next message.
#[tauri::command]
pub fn set_browser_config(
    recorder: State<'_, Arc<Recorder>>,
    config: BrowserConfig,
) -> AppResult<i64> {
    config.validate()?;
    Ok(recorder.store.lock()?.set_browser_config(&config)?)
}

/// Opens the app window on a route (today, week, feeds, focus or settings).
#[tauri::command]
pub fn open_window(app: AppHandle, route: String) -> AppResult<()> {
    crate::tray::open_window(&app, &route)
}

#[tauri::command]
pub fn quit(app: AppHandle) {
    app.exit(0);
}
