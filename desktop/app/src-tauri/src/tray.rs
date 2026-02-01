//! The menu-bar icon: today's ring as a template image, the panel on a click, a short menu on a
//! right click.

use std::sync::atomic::{AtomicUsize, Ordering};

use tauri::AppHandle;
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};

use crate::error::AppResult;
use crate::glyph;
use crate::windows;

const TRAY: &str = "main";
/// Segments shown now; past the last one, so the first update always draws.
static SHOWN: AtomicUsize = AtomicUsize::new(usize::MAX);

fn icon(filled: usize) -> Image<'static> {
    Image::new_owned(glyph::render(filled), glyph::SIZE, glyph::SIZE)
}

pub fn build(app: &AppHandle) -> AppResult<()> {
    let open = MenuItem::with_id(app, "open", "Open NeuralFeed", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, windows::SETTINGS_ITEM, "Settings…", true, None::<&str>)?;
    let quit = MenuItem::with_id(
        app,
        windows::QUIT_ITEM,
        "Quit NeuralFeed",
        true,
        None::<&str>,
    )?;
    let menu = Menu::with_items(app, &[&open, &settings, &quit])?;
    TrayIconBuilder::with_id(TRAY)
        .icon(icon(0))
        .icon_as_template(true)
        .tooltip("NeuralFeed")
        .menu(&menu)
        .show_menu_on_left_click(false)
        // Settings and Quit go to the app's menu handler, which sees tray items too.
        .on_menu_event(|app, event| {
            if event.id().as_ref() == "open" {
                if let Err(error) = windows::open_main(app, "today") {
                    tracing::warn!(%error, "could not open the window");
                }
            }
        })
        .on_tray_icon_event(|tray, event| {
            tauri_plugin_positioner::on_tray_event(tray.app_handle(), &event);
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                if let Err(error) = windows::toggle_panel(tray.app_handle()) {
                    tracing::warn!(%error, "could not open the panel");
                }
            }
        })
        .build(app)?;
    Ok(())
}

/// Fills the ring with today's active share, or the whole ring when the user turned that off.
/// Redraws only when the number of segments changes.
pub fn show_share(app: &AppHandle, share: Option<f64>, ring: bool) -> AppResult<()> {
    let filled = if ring {
        glyph::filled(share)
    } else {
        glyph::SEGMENTS
    };
    if SHOWN.swap(filled, Ordering::Relaxed) == filled {
        return Ok(());
    }
    if let Some(tray) = app.tray_by_id(TRAY) {
        tray.set_icon(Some(icon(filled)))?;
        tray.set_icon_as_template(true)?;
    }
    Ok(())
}
