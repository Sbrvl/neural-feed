//! What the tray panel can ask for.

use std::collections::BTreeMap;
use std::sync::Arc;

use neuralfeed_desktop_core::catalogue::AppInfo;
use neuralfeed_desktop_core::manifest;
use neuralfeed_desktop_core::model::Mode;
use neuralfeed_desktop_core::now_ms;
use serde::Serialize;
use tauri::{AppHandle, State};
use tauri_plugin_autostart::ManagerExt;

use crate::error::{AppError, AppResult};
use crate::recorder::Recorder;

/// The extension's dashboard page, as WXT builds it.
const DASHBOARD_PATH: &str = "dashboard.html";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Today {
    /// Recorded milliseconds per mode since `since`, the open span included.
    by_mode: BTreeMap<Mode, i64>,
    /// The mode of the app in front right now, if it counts.
    current: Option<Mode>,
    paused_until: Option<i64>,
    focus_until: Option<i64>,
}

#[tauri::command]
pub fn today(recorder: State<'_, Arc<Recorder>>, since: i64) -> AppResult<Today> {
    let now = now_ms();
    let mut by_mode = recorder.store.lock()?.totals_since(since)?;
    let current = recorder.sessionizer.lock()?.current();
    if let Some((mode, started_at, last_at)) = current {
        *by_mode.entry(mode).or_default() += (last_at - started_at.max(since)).max(0);
    }
    let (paused_until, focus_until) = {
        let settings = recorder.settings.lock()?;
        let live = |at: Option<i64>| at.filter(|&until| until > now);
        (live(settings.paused_until), live(settings.focus_until))
    };
    Ok(Today {
        by_mode,
        current: current.map(|(mode, _, _)| mode),
        paused_until,
        focus_until,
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
pub fn set_launch_at_login(app: AppHandle, enabled: bool) -> AppResult<()> {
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

/// Installs the native-messaging manifest for this extension, pointing Chrome at this binary.
#[tauri::command]
pub fn connect_chrome(
    recorder: State<'_, Arc<Recorder>>,
    extension_id: String,
) -> AppResult<String> {
    let extension_id = extension_id.trim().to_owned();
    let host = std::env::current_exe().map_err(neuralfeed_desktop_core::Error::from)?;
    let path = manifest::install(&host, &extension_id)?;
    recorder.update_settings(|s| s.extension_id = Some(extension_id))?;
    Ok(path.display().to_string())
}

#[tauri::command]
pub fn open_dashboard(recorder: State<'_, Arc<Recorder>>) -> AppResult<()> {
    let id = recorder
        .settings
        .lock()?
        .extension_id
        .clone()
        .ok_or(AppError::NotConnected)?;
    let url = format!("chrome-extension://{id}/{DASHBOARD_PATH}");
    open_in_chrome(&url)
}

fn open_in_chrome(url: &str) -> AppResult<()> {
    #[cfg(target_os = "macos")]
    let mut command = {
        let mut command = std::process::Command::new("open");
        command.args(["-a", "Google Chrome", url]);
        command
    };
    #[cfg(not(target_os = "macos"))]
    let mut command = {
        let mut command = std::process::Command::new("google-chrome");
        command.arg(url);
        command
    };
    let status = command
        .status()
        .map_err(|error| AppError::OpenChrome(error.to_string()))?;
    if status.success() {
        Ok(())
    } else {
        Err(AppError::OpenChrome(status.to_string()))
    }
}

#[tauri::command]
pub fn quit(app: AppHandle) {
    app.exit(0);
}
