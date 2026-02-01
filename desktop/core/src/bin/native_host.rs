//! The native-messaging host on its own, for development: the tray app does the same when
//! Chrome starts it (see the app's main).

use std::process::ExitCode;

fn main() -> ExitCode {
    neuralfeed_desktop_core::init_logging();
    match neuralfeed_desktop_core::native::run_stdio() {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            tracing::error!(%error, "the native host stopped");
            ExitCode::FAILURE
        }
    }
}
