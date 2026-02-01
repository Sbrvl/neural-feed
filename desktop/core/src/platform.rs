//! Frontmost app and idle time from the operating system. macOS is implemented; other systems
//! compile with stubs that report nothing, so nothing is recorded there.

#[cfg(target_os = "macos")]
mod imp {
    use objc2::rc::autoreleasepool;
    use objc2_app_kit::{NSRunningApplication, NSWorkspace};

    /// The frontmost app's bundle id. Reads no window titles and needs no permission.
    pub fn frontmost_bundle_id() -> Option<String> {
        autoreleasepool(|_| {
            let app = NSWorkspace::sharedWorkspace().frontmostApplication()?;
            app.bundleIdentifier().map(|id| id.to_string())
        })
    }

    /// True while this app (the tray panel) is in front, so opening the panel doesn't end the
    /// span of the app the user came from.
    pub fn frontmost_is_this_app() -> bool {
        autoreleasepool(|_| NSRunningApplication::currentApplication().isActive())
    }

    #[link(name = "CoreGraphics", kind = "framework")]
    unsafe extern "C" {
        fn CGEventSourceSecondsSinceLastEventType(state_id: i32, event_type: u32) -> f64;
    }

    /// kCGEventSourceStateCombinedSessionState.
    const COMBINED_SESSION_STATE: i32 = 0;
    /// kCGAnyInputEventType.
    const ANY_INPUT_EVENT: u32 = u32::MAX;

    /// Seconds since the last keyboard or mouse input. Reads timing only, never which keys, so it
    /// needs no Accessibility or Input Monitoring permission.
    pub fn idle_seconds() -> f64 {
        // SAFETY: a pure query with constant, valid arguments; it has no preconditions.
        unsafe { CGEventSourceSecondsSinceLastEventType(COMBINED_SESSION_STATE, ANY_INPUT_EVENT) }
    }
}

#[cfg(not(target_os = "macos"))]
mod imp {
    // shortcut: no Windows or Linux sampling yet, so the companion records nothing there; add
    // GetForegroundWindow and GetLastInputInfo (Windows) when a Windows build ships.
    pub fn frontmost_bundle_id() -> Option<String> {
        None
    }

    pub fn frontmost_is_this_app() -> bool {
        false
    }

    pub fn idle_seconds() -> f64 {
        0.0
    }
}

pub use imp::{frontmost_bundle_id, frontmost_is_this_app, idle_seconds};
