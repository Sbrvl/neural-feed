//! Frontmost app and idle time from the operating system. macOS is implemented; other systems
//! compile with stubs that report nothing, so nothing is recorded there.

#[cfg(target_os = "macos")]
mod imp {
    use objc2::rc::Retained;
    use objc2::rc::autoreleasepool;
    use std::ptr::NonNull;
    use std::sync::Arc;

    use block2::RcBlock;
    use objc2::AnyThread;
    use objc2_app_kit::{
        NSBitmapImageFileType, NSBitmapImageRep, NSRunningApplication, NSWorkspace,
        NSWorkspaceDidWakeNotification, NSWorkspaceSessionDidBecomeActiveNotification,
        NSWorkspaceSessionDidResignActiveNotification, NSWorkspaceWillSleepNotification,
    };
    use objc2_foundation::{
        NSActivityOptions, NSDictionary, NSDistributedNotificationCenter, NSNotification,
        NSNotificationCenter, NSNumber, NSPoint, NSProcessInfo, NSRect, NSSize, NSString,
    };

    use crate::system::SystemEvent;

    use crate::focus::RunningApp;
    use crate::model::App;

    /// The frontmost app's bundle id and the name macOS shows for it. Reads no window titles
    /// and needs no permission.
    pub fn frontmost_app() -> Option<App> {
        autoreleasepool(|_| {
            let app = NSWorkspace::sharedWorkspace().frontmostApplication()?;
            let bundle_id = app.bundleIdentifier()?.to_string();
            let name = app
                .localizedName()
                .map_or_else(|| bundle_id.clone(), |name| name.to_string());
            Some(App { bundle_id, name })
        })
    }

    /// Calls `on_event` for session, lock and sleep notifications, for the app's lifetime. Call
    /// it on the main thread, whose run loop delivers them.
    pub fn watch_system(on_event: impl Fn(SystemEvent) + Send + Sync + 'static) {
        let on_event: Arc<dyn Fn(SystemEvent) + Send + Sync> = Arc::new(on_event);
        let workspace = NSWorkspace::sharedWorkspace().notificationCenter();
        // SAFETY: these are immutable NSString constants exported by AppKit.
        let workspace_events = unsafe {
            [
                (
                    NSWorkspaceSessionDidResignActiveNotification,
                    SystemEvent::SessionResigned,
                ),
                (
                    NSWorkspaceSessionDidBecomeActiveNotification,
                    SystemEvent::SessionActivated,
                ),
                (NSWorkspaceWillSleepNotification, SystemEvent::WillSleep),
                (NSWorkspaceDidWakeNotification, SystemEvent::DidWake),
            ]
        };
        for (name, event) in workspace_events {
            observe(&workspace, name, event, Arc::clone(&on_event));
        }
        let distributed = NSDistributedNotificationCenter::defaultCenter();
        for (name, event) in [
            ("com.apple.screenIsLocked", SystemEvent::ScreenLocked),
            ("com.apple.screenIsUnlocked", SystemEvent::ScreenUnlocked),
        ] {
            observe(
                &distributed,
                &NSString::from_str(name),
                event,
                Arc::clone(&on_event),
            );
        }
    }

    fn observe(
        center: &NSNotificationCenter,
        name: &NSString,
        event: SystemEvent,
        on_event: Arc<dyn Fn(SystemEvent) + Send + Sync>,
    ) {
        let block = RcBlock::new(move |_: NonNull<NSNotification>| on_event(event));
        // SAFETY: the block is 'static and only calls a Send + Sync closure; nil object and
        // queue mean any sender, delivered on the posting (main) thread.
        let token = unsafe {
            center.addObserverForName_object_queue_usingBlock(Some(name), None, None, &block)
        };
        // Observers live as long as the app, so the token is never removed.
        std::mem::forget(token);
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

    /// An app's icon as a PNG about `px` pixels square, read from its bundle through Launch
    /// Services. `None` when no app has that bundle id.
    pub fn app_icon_png(bundle_id: &str, px: f64) -> Option<Vec<u8>> {
        autoreleasepool(|_| {
            let workspace = NSWorkspace::sharedWorkspace();
            let url =
                workspace.URLForApplicationWithBundleIdentifier(&NSString::from_str(bundle_id))?;
            let path = url.path()?;
            let icon = workspace.iconForFile(&path);
            let mut rect = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(px, px));
            // SAFETY: the rect lives for the call; no context or hints are passed.
            let image =
                unsafe { icon.CGImageForProposedRect_context_hints(&mut rect, None, None) }?;
            let bitmap = NSBitmapImageRep::initWithCGImage(NSBitmapImageRep::alloc(), &image);
            // SAFETY: an empty properties dictionary is valid for every file type.
            let png = unsafe {
                bitmap.representationUsingType_properties(
                    NSBitmapImageFileType::PNG,
                    &NSDictionary::new(),
                )
            }?;
            Some(png.to_vec())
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
    pub fn frontmost_app() -> Option<crate::model::App> {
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

    pub fn watch_system(_on_event: impl Fn(crate::system::SystemEvent) + Send + Sync + 'static) {}

    pub fn running_apps() -> Vec<RunningApp> {
        Vec::new()
    }

    pub fn hide_apps(_bundle_ids: &[&str]) -> usize {
        0
    }

    pub fn idle_seconds() -> f64 {
        0.0
    }

    pub fn app_icon_png(_bundle_id: &str, _px: f64) -> Option<Vec<u8>> {
        None
    }
}

pub use imp::{
    app_icon_png, display_sleep_prevented, frontmost_app, frontmost_is_this_app, hide_apps,
    idle_seconds, prevent_app_nap, running_apps, watch_system,
};

#[cfg(test)]
mod tests {
    use super::*;

    /// Smoke test: the system calls run and return without crashing; values depend on the machine.
    #[test]
    fn system_queries_run() {
        let _ = frontmost_app();
        assert!(idle_seconds() >= 0.0);
        let _ = display_sleep_prevented();
        let _ = running_apps();
        assert_eq!(app_icon_png("com.neuralfeed.no-such-app", 64.0), None);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn finder_has_a_png_icon() {
        let png = app_icon_png("com.apple.finder", 64.0).unwrap();
        assert_eq!(&png[..8], b"\x89PNG\r\n\x1a\n");
    }
}
