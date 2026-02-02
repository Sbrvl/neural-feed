// No console window on Windows release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod error;
mod notify;
mod recorder;
mod tray;

use std::process::ExitCode;

use neuralfeed_desktop_core::native;

fn main() -> ExitCode {
    neuralfeed_desktop_core::init_logging();
    // Chrome starts a native host with the calling extension's origin as its first argument, so
    // the app binary doubles as the host and the manifest can point at it.
    if std::env::args()
        .nth(1)
        .is_some_and(|arg| arg.starts_with("chrome-extension://"))
    {
        return match native::run_stdio() {
            Ok(()) => ExitCode::SUCCESS,
            Err(error) => {
                tracing::error!(%error, "the native host stopped");
                ExitCode::FAILURE
            }
        };
    }
    match tray::run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            tracing::error!(%error, "the app stopped");
            ExitCode::FAILURE
        }
    }
}
