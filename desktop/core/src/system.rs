//! Whether the Mac is in a state where sampling means anything: not while another user's session
//! is in front (fast user switching), the screen is locked, or the Mac is going to sleep.

/// System notifications the app listens to.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SystemEvent {
    /// NSWorkspaceSessionDidResignActiveNotification.
    SessionResigned,
    /// NSWorkspaceSessionDidBecomeActiveNotification.
    SessionActivated,
    /// The `com.apple.screenIsLocked` distributed notification.
    ScreenLocked,
    /// The `com.apple.screenIsUnlocked` distributed notification.
    ScreenUnlocked,
    /// NSWorkspaceWillSleepNotification.
    WillSleep,
    /// NSWorkspaceDidWakeNotification.
    DidWake,
}

/// The three conditions are independent: unlocking after a wake must not undo a switched-out
/// session, for example.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct SystemState {
    session_inactive: bool,
    screen_locked: bool,
    asleep: bool,
}

impl SystemState {
    pub fn apply(&mut self, event: SystemEvent) {
        match event {
            SystemEvent::SessionResigned => self.session_inactive = true,
            SystemEvent::SessionActivated => self.session_inactive = false,
            SystemEvent::ScreenLocked => self.screen_locked = true,
            SystemEvent::ScreenUnlocked => self.screen_locked = false,
            SystemEvent::WillSleep => self.asleep = true,
            SystemEvent::DidWake => self.asleep = false,
        }
    }

    /// Samples count only when the user's session is in front, unlocked and awake.
    pub fn sampling_allowed(&self) -> bool {
        !(self.session_inactive || self.screen_locked || self.asleep)
    }
}

#[cfg(test)]
mod tests {
    use super::SystemEvent::*;
    use super::*;

    fn after(events: &[SystemEvent]) -> bool {
        let mut state = SystemState::default();
        events.iter().for_each(|&event| state.apply(event));
        state.sampling_allowed()
    }

    #[test]
    fn starts_allowed() {
        assert!(after(&[]));
    }

    #[test]
    fn each_condition_stops_sampling_until_undone() {
        assert!(!after(&[SessionResigned]));
        assert!(after(&[SessionResigned, SessionActivated]));
        assert!(!after(&[ScreenLocked]));
        assert!(after(&[ScreenLocked, ScreenUnlocked]));
        assert!(!after(&[WillSleep]));
        assert!(after(&[WillSleep, DidWake]));
    }

    #[test]
    fn conditions_are_independent() {
        // Sleep while locked, wake: still locked.
        assert!(!after(&[ScreenLocked, WillSleep, DidWake]));
        assert!(after(&[ScreenLocked, WillSleep, DidWake, ScreenUnlocked]));
        // Switched out, then the screen locks and unlocks in the other session.
        assert!(!after(&[SessionResigned, ScreenLocked, ScreenUnlocked]));
        // Repeated notifications are harmless.
        assert!(after(&[ScreenUnlocked, DidWake, SessionActivated]));
    }
}
