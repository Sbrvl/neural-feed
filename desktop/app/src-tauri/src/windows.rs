//! The app's windows. Each is created when opened and destroyed when closed, so with no window
//! open no webview is alive and the app costs only the recorder (spec §18). The app shows in
//! the Dock, with its menu, only while a window other than the panel is open.

use std::sync::atomic::{AtomicI64, Ordering};

use neuralfeed_desktop_core::now_ms;
use tauri::menu::{AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::window::{Effect, EffectState, EffectsBuilder};
use tauri::{
    AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window, WindowEvent,
};
use tauri_plugin_positioner::{Position, WindowExt};

use crate::error::AppResult;

pub const PANEL: &str = "panel";
pub const MAIN: &str = "main";
pub const SETTINGS: &str = "settings";
pub const WELCOME: &str = "welcome";
/// Routes of the main window, see app/src/window/routes.ts.
const ROUTES: [&str; 5] = ["today", "week", "sites", "feeds", "limits"];
/// The menu items that open Settings and quit, also in the tray menu.
pub const SETTINGS_ITEM: &str = "settings";
pub const QUIT_ITEM: &str = "quit";

fn material(effect: Effect) -> tauri::utils::config::WindowEffectsConfig {
    EffectsBuilder::new()
        .effect(effect)
        .state(EffectState::FollowsWindowActiveState)
        .build()
}

/// A window with a hidden title bar: the traffic lights sit inset over the page, which draws its
/// own title and is translucent where macOS material shows through.
fn framed<'a>(
    app: &'a AppHandle,
    label: &str,
    page: &str,
    (width, height): (f64, f64),
    traffic_lights: (f64, f64),
) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    let builder = WebviewWindowBuilder::new(app, label, WebviewUrl::App(page.into()))
        .title("NeuralFeed")
        .inner_size(width, height)
        .transparent(true)
        .effects(material(Effect::Sidebar));
    title_bar(builder, traffic_lights)
}

/// Hides the title and insets the traffic lights at `(x, y)`.
#[cfg(target_os = "macos")]
fn title_bar(
    builder: WebviewWindowBuilder<'_, tauri::Wry, AppHandle>,
    (x, y): (f64, f64),
) -> WebviewWindowBuilder<'_, tauri::Wry, AppHandle> {
    builder
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true)
        .traffic_light_position(tauri::LogicalPosition::new(x, y))
}

/// The overlay title bar and traffic lights exist only on macOS; elsewhere the system frame stays.
#[cfg(not(target_os = "macos"))]
fn title_bar(
    builder: WebviewWindowBuilder<'_, tauri::Wry, AppHandle>,
    _: (f64, f64),
) -> WebviewWindowBuilder<'_, tauri::Wry, AppHandle> {
    builder
}

/// Brings a window forward, or builds it.
fn show(
    app: &AppHandle,
    label: &str,
    build: impl FnOnce() -> tauri::Result<WebviewWindow>,
) -> AppResult<WebviewWindow> {
    #[cfg(target_os = "macos")]
    app.set_activation_policy(tauri::ActivationPolicy::Regular)?;
    let window = match app.get_webview_window(label) {
        Some(window) => window,
        None => build()?,
    };
    window.show()?;
    window.set_focus()?;
    if let Some(panel) = app.get_webview_window(PANEL) {
        panel.destroy()?;
    }
    Ok(window)
}

/// Opens the main window on a route (today, week, sites, feeds or limits).
pub fn open_main(app: &AppHandle, route: &str) -> AppResult<()> {
    let route = ROUTES.iter().find(|r| **r == route).unwrap_or(&ROUTES[0]);
    let hash = format!("location.hash = '#/{route}'");
    let window = show(app, MAIN, || {
        framed(app, MAIN, "app.html", (1120.0, 760.0), (20.0, 24.0))
            .min_inner_size(880.0, 600.0)
            // Runs before the page, so the first paint is already on the route.
            .initialization_script(&hash)
            .build()
    })?;
    window.eval(&hash)?;
    Ok(())
}

/// Panes of Settings, see app/src/settings/Settings.tsx.
const PANES: [&str; 5] = ["general", "tracking", "notifications", "chrome", "data"];

/// Settings, Command-comma: a fixed-size window of panes that can't zoom, on `pane` when given.
pub fn open_settings(app: &AppHandle, pane: Option<&str>) -> AppResult<()> {
    let pane = pane.and_then(|pane| PANES.iter().find(|p| **p == pane));
    let hash = pane.map(|pane| format!("location.hash = '#{pane}'"));
    let window = show(app, SETTINGS, || {
        let builder = framed(app, SETTINGS, "settings.html", (680.0, 420.0), (16.0, 20.0))
            .resizable(false)
            .maximizable(false)
            .center();
        match &hash {
            // Runs before the page, so it opens on the pane.
            Some(hash) => builder.initialization_script(hash),
            None => builder,
        }
        .build()
    })?;
    if let Some(hash) = &hash {
        window.eval(hash)?;
    }
    Ok(())
}

/// First run, until it is finished.
pub fn open_welcome(app: &AppHandle) -> AppResult<()> {
    show(app, WELCOME, || {
        framed(app, WELCOME, "welcome.html", (640.0, 680.0), (20.0, 24.0))
            .resizable(false)
            .maximizable(false)
            .center()
            .build()
    })?;
    Ok(())
}

/// When the panel last closed on losing focus, in ms. Clicking the icon of an open panel takes
/// its focus first, so a click this soon after is that same click and must not reopen it.
static PANEL_CLOSED_AT: AtomicI64 = AtomicI64::new(0);
const REOPEN_GUARD_MS: i64 = 300;

/// Shows the menu bar panel under the icon, or closes it.
pub fn toggle_panel(app: &AppHandle) -> AppResult<()> {
    if let Some(panel) = app.get_webview_window(PANEL) {
        panel.destroy()?;
        return Ok(());
    }
    if now_ms() - PANEL_CLOSED_AT.load(Ordering::Relaxed) < REOPEN_GUARD_MS {
        return Ok(());
    }
    let panel = WebviewWindowBuilder::new(app, PANEL, WebviewUrl::App("index.html".into()))
        .title("NeuralFeed")
        // The page sets its height to fit once it has drawn.
        .inner_size(360.0, 420.0)
        .decorations(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .transparent(true)
        .shadow(true)
        .effects(
            EffectsBuilder::new()
                .effect(Effect::Popover)
                .state(EffectState::Active)
                .radius(10.0)
                .build(),
        )
        .visible(false)
        .build()?;
    // Falls back to the top right when the tray position is not known yet.
    if panel.move_window(Position::TrayBottomCenter).is_err() {
        panel.move_window(Position::TopRight)?;
    }
    panel.show()?;
    panel.set_focus()?;
    Ok(())
}

/// Closing a window destroys its webview; the panel closes when it loses focus. With no window
/// left, the app leaves the Dock.
pub fn on_window_event(window: &Window, event: &WindowEvent) {
    match (window.label(), event) {
        (PANEL, WindowEvent::Focused(false)) => {
            PANEL_CLOSED_AT.store(now_ms(), Ordering::Relaxed);
            if let Err(error) = window.destroy() {
                tracing::warn!(%error, "could not close the panel");
            }
        }
        (label, WindowEvent::Destroyed) if label != PANEL => {
            let app = window.app_handle();
            let others = [MAIN, SETTINGS, WELCOME]
                .iter()
                .any(|other| *other != label && app.get_webview_window(other).is_some());
            #[cfg(target_os = "macos")]
            if !others {
                if let Err(error) = app.set_activation_policy(tauri::ActivationPolicy::Accessory) {
                    tracing::warn!(%error, "could not leave the Dock");
                }
            }
            #[cfg(not(target_os = "macos"))]
            let _ = others;
        }
        _ => {}
    }
}

/// The menu bar menus while a window is open: the app menu with Settings (Command-comma), Edit
/// for text fields, and Window.
pub fn app_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let settings = MenuItem::with_id(app, SETTINGS_ITEM, "Settings…", true, Some("CmdOrCtrl+,"))?;
    let about = AboutMetadata {
        name: Some("NeuralFeed".into()),
        ..AboutMetadata::default()
    };
    let app_menu = Submenu::with_items(
        app,
        "NeuralFeed",
        true,
        &[
            &PredefinedMenuItem::about(app, None, Some(about))?,
            &PredefinedMenuItem::separator(app)?,
            &settings,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, None)?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::show_all(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            // Not the predefined Quit: app.exit gives a code, which the run loop lets through.
            &MenuItem::with_id(app, QUIT_ITEM, "Quit NeuralFeed", true, Some("CmdOrCtrl+Q"))?,
        ],
    )?;
    let edit = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;
    let window = Submenu::with_items(
        app,
        "Window",
        true,
        &[
            &PredefinedMenuItem::minimize(app, None)?,
            &PredefinedMenuItem::close_window(app, None)?,
        ],
    )?;
    Menu::with_items(app, &[&app_menu, &edit, &window])
}
