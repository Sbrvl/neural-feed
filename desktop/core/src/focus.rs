//! App-level focus: during a Focus session, apps on the user's distraction list are hidden
//! (NSRunningApplication hide), never quit, so no work is lost and one click brings them back.

use std::collections::HashSet;

/// Apps never hidden: this app, and system apps whose hiding would leave the Mac unusable.
const PROTECTED: [&str; 5] = [
    crate::paths::APP_ID,
    "com.apple.finder",
    "com.apple.loginwindow",
    "com.apple.dock",
    "com.apple.systemuiserver",
];

/// A running app as the policy sees it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RunningApp {
    pub bundle_id: String,
    pub hidden: bool,
}

/// Whether a Focus session is running at `now`.
pub fn is_active(focus_until: Option<i64>, now: i64) -> bool {
    focus_until.is_some_and(|until| until > now)
}

/// The bundle ids to hide now: visible apps on the distraction list (matched without case),
/// only while a session runs, never a protected app.
pub fn apps_to_hide<'a>(
    running: &'a [RunningApp],
    distractions: &HashSet<String>,
    focus_until: Option<i64>,
    now: i64,
) -> Vec<&'a str> {
    if !is_active(focus_until, now) {
        return Vec::new();
    }
    running
        .iter()
        .filter(|app| !app.hidden)
        .filter(|app| {
            let id = app.bundle_id.to_lowercase();
            distractions.contains(&id) && !PROTECTED.iter().any(|p| p.eq_ignore_ascii_case(&id))
        })
        .map(|app| app.bundle_id.as_str())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn app(bundle_id: &str, hidden: bool) -> RunningApp {
        RunningApp {
            bundle_id: bundle_id.into(),
            hidden,
        }
    }

    fn list(ids: &[&str]) -> HashSet<String> {
        ids.iter().map(|id| id.to_lowercase()).collect()
    }

    #[test]
    fn hides_only_visible_listed_apps_during_a_session() {
        let running = [
            app("com.hnc.Discord", false),
            app("com.valvesoftware.steam", true),
            app("com.microsoft.VSCode", false),
        ];
        let distractions = list(&["com.hnc.discord", "com.valvesoftware.steam"]);
        assert_eq!(
            apps_to_hide(&running, &distractions, Some(100), 50),
            vec!["com.hnc.Discord"]
        );
    }

    #[test]
    fn nothing_is_hidden_outside_a_session() {
        let running = [app("com.hnc.Discord", false)];
        let distractions = list(&["com.hnc.Discord"]);
        assert!(apps_to_hide(&running, &distractions, None, 50).is_empty());
        assert!(
            apps_to_hide(&running, &distractions, Some(50), 50).is_empty(),
            "ends at until"
        );
        assert!(apps_to_hide(&running, &distractions, Some(10), 50).is_empty());
    }

    #[test]
    fn protected_apps_are_never_hidden_even_if_listed() {
        let running = [
            app("com.apple.finder", false),
            app("com.neuralfeed.desktop", false),
        ];
        let distractions = list(&["com.apple.Finder", "com.neuralfeed.desktop"]);
        assert!(apps_to_hide(&running, &distractions, Some(100), 0).is_empty());
    }

    #[test]
    fn session_activity() {
        assert!(is_active(Some(10), 9));
        assert!(!is_active(Some(10), 10));
        assert!(!is_active(None, 0));
    }
}
