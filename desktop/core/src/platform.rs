//! Frontmost app and idle time from the operating system. macOS is implemented; other systems
//! compile with stubs that report nothing, so nothing is recorded there.

#[cfg(target_os = "macos")]
mod imp {
    use objc2::rc::Retained;
    use objc2::rc::autoreleasepool;
    use objc2_app_kit::{NSRunningApplication, NSWorkspace};
    use objc2_foundation::{NSActivityOptions, NSDictionary, NSNumber, NSProcessInfo, NSString};

    use crate::focus::RunningApp;

    /// The frontmost app's bundle id. Reads no window titles and needs no permission.
    pub fn frontmost_bundle_id() -> Option<String> {
        autoreleasepool(|_| {
            let app = NSWorkspace::sharedWorkspace().frontmostApplication()?;
            app.bundleIdentifier().map(|id| id.to_string())
        })
    }

    /// Keeps macOS from App-Napping the app, which would stretch the one-second ticks. Held for
    /// the app's lifetime; idle system sleep stays allowed.
    pub fn prevent_app_nap() {
        let token = NSProcessInfo::processInfo().beginActivityWithOptions_reason(
            NSActivityOptions::UserInitiatedAllowingIdleSystemSleep,
            &NSString::from_str("Recording which kind of app is in front"),
        );
        // Never ended: the activity lasts until the process exits.
        std::mem::forget(token);
    }

    /// True while this app (the tray panel) is in front, so opening the panel doesn't end the
    /// span of the app the user came from.
    pub fn frontmost_is_this_app() -> bool {
        autoreleasepool(|_| NSRunningApplication::currentApplication().isActive())
    }

    /// Every running app with a bundle id, and whether it is hidden.
    pub fn running_apps() -> Vec<RunningApp> {
        autoreleasepool(|_| {
            NSWorkspace::sharedWorkspace()
                .runningApplications()
                .iter()
                .filter_map(|app| {
                    let bundle_id = app.bundleIdentifier()?.to_string();
                    Some(RunningApp {
                        bundle_id,
                        hidden: app.isHidden(),
                    })
                })
                .collect()
        })
    }

    /// Hides every running instance of these apps, like Cmd-H. Never quits them. Returns how
    /// many were hidden.
    pub fn hide_apps(bundle_ids: &[&str]) -> usize {
        autoreleasepool(|_| {
            NSWorkspace::sharedWorkspace()
                .runningApplications()
                .iter()
                .filter(|app| {
                    app.bundleIdentifier().is_some_and(|id| {
                        bundle_ids
                            .iter()
                            .any(|b| b.eq_ignore_ascii_case(&id.to_string()))
                    })
                })
                .filter(|app| app.hide())
                .count()
        })
    }

    #[link(name = "IOKit", kind = "framework")]
    unsafe extern "C" {
        fn IOPMCopyAssertionsStatus(status: *mut *mut NSDictionary<NSString, NSNumber>) -> i32;
    }

    /// Whether any process holds a power assertion that keeps the display awake, as video
    /// players do while playing. Counts only, no process names.
    pub fn display_sleep_prevented() -> bool {
        autoreleasepool(|_| {
            let mut raw = std::ptr::null_mut();
            // SAFETY: the out pointer is valid for one write; the function has no other inputs.
            let code = unsafe { IOPMCopyAssertionsStatus(&mut raw) };
            if code != 0 {
                tracing::debug!(code, "IOPMCopyAssertionsStatus failed");
                return false;
            }
            // SAFETY: a Copy function returns an owned +1 CFDictionary, toll-free bridged to
            // NSDictionary; Retained takes that ownership and releases it once.
            let Some(status) = (unsafe { Retained::from_raw(raw) }) else {
                return false;
            };
            ["PreventUserIdleDisplaySleep", "NoDisplaySleepAssertion"]
                .iter()
                .any(|key| {
                    status
                        .objectForKey(&NSString::from_str(key))
                        .is_some_and(|count| count.integerValue() > 0)
                })
        })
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

    use crate::focus::RunningApp;

    pub fn frontmost_is_this_app() -> bool {
        false
    }

    pub fn display_sleep_prevented() -> bool {
        false
    }

    pub fn prevent_app_nap() {}

    pub fn running_apps() -> Vec<RunningApp> {
        Vec::new()
    }

    pub fn hide_apps(_bundle_ids: &[&str]) -> usize {
        0
    }

    pub fn idle_seconds() -> f64 {
        0.0
    }
}

pub use imp::{
    display_sleep_prevented, frontmost_bundle_id, frontmost_is_this_app, hide_apps, idle_seconds,
    prevent_app_nap, running_apps,
};

#[cfg(test)]
mod tests {
    use super::*;

    /// Smoke test: the system calls run and return without crashing; values depend on the machine.
    #[test]
    fn system_queries_run() {
        let _ = frontmost_bundle_id();
        assert!(idle_seconds() >= 0.0);
        let _ = display_sleep_prevented();
        let _ = running_apps();
    }
}
