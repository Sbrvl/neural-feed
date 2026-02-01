//! Starting the app: the recorder, the menu bar icon, first run, and the windows' lifecycle.

use std::sync::Arc;

use neuralfeed_desktop_core::location::{self, Registration};
use neuralfeed_desktop_core::manifest;
use tauri::{AppHandle, Manager, RunEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

use crate::commands;
use crate::error::{AppError, AppResult};
use crate::recorder::Recorder;
use crate::{tray, windows};

pub fn run() -> AppResult<()> {
    let recorder = Arc::new(Recorder::open()?);
    let recorder_for_setup = Arc::clone(&recorder);
    let app = tauri::Builder::default()
        // Two recorders would count every second twice.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            // Opening the app again, from Finder or Spotlight, brings up its window.
            if let Err(error) = windows::open_main(app, "today") {
                tracing::warn!(%error, "could not open the window");
            }
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_positioner::init())
        .plugin(tauri_plugin_notification::init())
        .manage(Arc::clone(&recorder))
        .invoke_handler(tauri::generate_handler![
            commands::history,
            commands::status,
            commands::pause,
            commands::resume,
            commands::get_settings,
            commands::update_preferences,
            commands::set_launch_at_login,
            commands::set_excluded_apps,
            commands::set_distraction_apps,
            commands::list_apps,
            commands::app_icon,
            commands::connect_chrome,
            commands::disconnect_chrome,
            commands::open_extension_help,
            commands::start_focus,
            commands::stop_focus,
            commands::browser_config,
            commands::set_browser_config,
            commands::export_data,
            commands::delete_everything,
            commands::open_window,
            commands::open_settings,
            commands::quit,
        ])
        .menu(windows::app_menu)
        .on_menu_event(|app, event| match event.id().as_ref() {
            windows::SETTINGS_ITEM => {
                if let Err(error) = windows::open_settings(app, None) {
                    tracing::warn!(%error, "could not open Settings");
                }
            }
            windows::QUIT_ITEM => app.exit(0),
            _ => {}
        })
        .setup(move |app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            neuralfeed_desktop_core::platform::prevent_app_nap();
            let watcher = recorder_for_setup;
            // Setup runs on the main thread, whose run loop delivers the notifications.
            neuralfeed_desktop_core::platform::watch_system(move |event| {
                if let Err(error) = watcher.on_system_event(event) {
                    tracing::error!(%error, "handling a system event failed");
                }
            });
            // Never fatal: a bad browser file or login item must not stop the app launching.
            if let Err(error) = register_from_here(app.handle()) {
                tracing::error!(%error, "could not register this copy of the app");
            }
            tray::build(app.handle())?;
            let recorder = app.state::<Arc<Recorder>>();
            let onboarded = recorder
                .settings
                .lock()
                .map(|settings| settings.onboarded)
                .map_err(AppError::from)?;
            if !onboarded {
                windows::open_welcome(app.handle())?;
            }
            Ok(())
        })
        .on_window_event(windows::on_window_event)
        .build(tauri::generate_context!())?;

    let sampler = Arc::clone(&recorder);
    let handle = app.handle().clone();
    std::thread::Builder::new()
        .name("recorder".into())
        .spawn(move || sampler.run(&handle))
        .map_err(neuralfeed_desktop_core::Error::from)?;

    app.run(move |_, event| match event {
        // The last window closing keeps the app recording in the menu bar; Quit passes a code.
        RunEvent::ExitRequested {
            code: None, api, ..
        } => api.prevent_exit(),
        RunEvent::Exit => {
            if let Err(error) = recorder.flush() {
                tracing::error!(%error, "could not save the last span on quit");
            }
        }
        _ => {}
    });
    Ok(())
}

/// Keeps the login item and the browser links pointing at this copy of the app when it has
/// moved, and never registers from the disk image or a translocated copy, whose path won't
/// last. Launch at login itself is switched on in first run or Settings, never by default.
/// Release builds only, so development builds never register themselves.
fn register_from_here(app: &AppHandle) -> AppResult<()> {
    if cfg!(debug_assertions) {
        return Ok(());
    }
    let exe = std::env::current_exe().map_err(neuralfeed_desktop_core::Error::from)?;
    let recorder = app.state::<Arc<Recorder>>();
    let settings = recorder.settings.lock()?.clone();
    match location::registration(&exe, settings.registered_exe.as_deref()) {
        Registration::Refuse => {
            tracing::warn!(path = %exe.display(), "running from a passing path; registering nothing");
            return Ok(());
        }
        Registration::Current => return Ok(()),
        Registration::Renew => {}
    }
    let launcher = app.autolaunch();
    // Enabling rewrites the launch agent with this path.
    if launcher.is_enabled()? {
        launcher.enable()?;
    }
    if let Some(extension_id) = &settings.extension_id {
        // A browser that fails is logged, never fatal; with none updated, the next launch retries.
        let attempts = manifest::install(&exe, extension_id, manifest::BadFile::Keep)?;
        for attempt in &attempts {
            if let Err(error) = &attempt.result {
                tracing::warn!(browser = attempt.browser, %error, "could not update the browser link");
            }
        }
        if !attempts.iter().any(|attempt| attempt.result.is_ok()) {
            return Ok(());
        }
    }
    tracing::info!(path = %exe.display(), "registered the login item and browser links");
    recorder.update_settings(|s| s.registered_exe = Some(exe))?;
    Ok(())
}
