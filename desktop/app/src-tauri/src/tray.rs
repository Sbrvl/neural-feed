//! The menu-bar icon and its panel.

use std::sync::Arc;

use neuralfeed_desktop_core::location::{self, Registration};
use neuralfeed_desktop_core::manifest;
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, RunEvent, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_positioner::{Position, WindowExt};

use crate::commands;
use crate::error::AppResult;
use crate::recorder::Recorder;

const PANEL: &str = "panel";
const MAIN: &str = "main";
/// Routes of the app window, see app/src/window/routes.ts.
const ROUTES: [&str; 5] = ["today", "week", "feeds", "focus", "settings"];

pub fn run() -> AppResult<()> {
    let recorder = Arc::new(Recorder::open()?);
    let recorder_for_setup = Arc::clone(&recorder);
    let app = tauri::Builder::default()
        // Two recorders would count every second twice.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            // Opening the app again, from Finder or Spotlight, brings up its window.
            if let Err(error) = open_window(app, "today") {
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
            commands::today,
            commands::pause,
            commands::resume,
            commands::get_settings,
            commands::set_launch_at_login,
            commands::set_excluded_apps,
            commands::list_apps,
            commands::connect_chrome,
            commands::open_window,
            commands::quit,
            commands::start_focus,
            commands::stop_focus,
            commands::set_distraction_apps,
            commands::rollups,
            commands::browser_config,
            commands::set_browser_config,
        ])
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
            register_from_here(app.handle())?;
            build_tray(app.handle())?;
            Ok(())
        })
        .on_window_event(|window, event| match (window.label(), event) {
            (PANEL, WindowEvent::Focused(false)) => {
                if let Err(error) = window.hide() {
                    tracing::warn!(%error, "could not hide the panel");
                }
            }
            // Closing the window keeps the app recording in the menu bar.
            (MAIN, WindowEvent::CloseRequested { api, .. }) => {
                api.prevent_close();
                if let Err(error) = window.hide() {
                    tracing::warn!(%error, "could not hide the window");
                }
                #[cfg(target_os = "macos")]
                if let Err(error) = window
                    .app_handle()
                    .set_activation_policy(tauri::ActivationPolicy::Accessory)
                {
                    tracing::warn!(%error, "could not leave the Dock");
                }
            }
            _ => {}
        })
        .build(tauri::generate_context!())?;

    let sampler = Arc::clone(&recorder);
    let handle = app.handle().clone();
    std::thread::Builder::new()
        .name("recorder".into())
        .spawn(move || sampler.run(&handle))
        .map_err(neuralfeed_desktop_core::Error::from)?;

    app.run(move |_, event| {
        if let RunEvent::Exit = event {
            if let Err(error) = recorder.flush() {
                tracing::error!(%error, "could not save the last span on quit");
            }
        }
    });
    Ok(())
}

/// Keeps the login item (on by default, D43) and the browser links pointing at this copy of the
/// app: set on first run, set again when the app has moved, and never from the disk image or a
/// translocated copy, whose path won't last. Release builds only, so development builds never
/// register themselves.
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
    if !settings.launch_at_login_initialised || launcher.is_enabled()? {
        launcher.enable()?;
    }
    if let Some(extension_id) = &settings.extension_id {
        manifest::install(&exe, extension_id)?;
    }
    tracing::info!(path = %exe.display(), "registered the login item and browser links");
    recorder.update_settings(|s| {
        s.launch_at_login_initialised = true;
        s.registered_exe = Some(exe);
    })?;
    Ok(())
}

fn build_tray(app: &AppHandle) -> AppResult<()> {
    let open = MenuItem::with_id(app, "open", "Open NeuralFeed", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit NeuralFeed", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    TrayIconBuilder::with_id("main")
        .icon(Image::from_bytes(include_bytes!("../icons/tray.png"))?)
        .icon_as_template(true)
        .tooltip("NeuralFeed")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => {
                if let Err(error) = open_window(app, "today") {
                    tracing::warn!(%error, "could not open the window");
                }
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            tauri_plugin_positioner::on_tray_event(tray.app_handle(), &event);
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_panel(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

fn toggle_panel(app: &AppHandle) {
    let Some(panel) = app.get_webview_window(PANEL) else {
        return;
    };
    if panel.is_visible().unwrap_or(false) {
        if let Err(error) = panel.hide() {
            tracing::warn!(%error, "could not hide the panel");
        }
    } else {
        show_panel(app);
    }
}

fn show_panel(app: &AppHandle) {
    let Some(panel) = app.get_webview_window(PANEL) else {
        return;
    };
    // Falls back to the top right when the tray position is not known yet.
    if panel.move_window(Position::TrayBottomCenter).is_err() {
        if let Err(error) = panel.move_window(Position::TopRight) {
            tracing::warn!(%error, "could not place the panel");
        }
    }
    if let Err(error) = panel.show().and_then(|()| panel.set_focus()) {
        tracing::warn!(%error, "could not show the panel");
    }
}

/// Shows the app window on a route, with a Dock icon while it is open.
pub fn open_window(app: &AppHandle, route: &str) -> AppResult<()> {
    let route = if ROUTES.contains(&route) {
        route
    } else {
        "today"
    };
    let Some(window) = app.get_webview_window(MAIN) else {
        return Ok(());
    };
    #[cfg(target_os = "macos")]
    app.set_activation_policy(tauri::ActivationPolicy::Regular)?;
    window.eval(format!("location.hash = '#/{route}'"))?;
    window.show()?;
    window.set_focus()?;
    if let Some(panel) = app.get_webview_window(PANEL) {
        panel.hide()?;
    }
    Ok(())
}
