//! What the extension sends besides rollups (protocol 1, `activity`): each day's time per site
//! and its feed sessions, so the window can list sites and sessions. Never an address, a page
//! title, text or a creator's handle: sites are registrable domains, sessions are times and
//! counts.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::model::{Category, Intention, Mode, Platform};
use crate::store::valid_day;
use crate::{Error, Result};

/// More than any day has; a longer list is refused.
pub const MAX_SITES: usize = 2_000;
pub const MAX_SESSIONS: usize = 1_000;
/// The longest registrable domain DNS allows.
const MAX_DOMAIN: usize = 253;

/// One day's browser activity, replaced whole each time it is sent.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DayActivity {
    pub day: String,
    pub sites: Vec<SiteTotal>,
    pub sessions: Vec<FeedSession>,
}

/// Attended time on one registrable domain, by mode.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SiteTotal {
    pub domain: String,
    pub category: Category,
    pub ms_by_mode: BTreeMap<Mode, i64>,
}

/// One continuous run in one feed (`FeedSession` in the shared screens, without its day).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FeedSession {
    pub id: String,
    pub platform: Platform,
    pub started_at: i64,
    pub ended_at: i64,
    pub attended_ms: i64,
    pub posts: u32,
    /// Share of its posts' time that was suggested or sponsored; null without posts.
    pub chosen_share: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub intention: Option<Intention>,
}

/// A lowercase registrable domain such as `news.example`: letters, digits, hyphens and dots.
fn valid_domain(domain: &str) -> bool {
    (1..=MAX_DOMAIN).contains(&domain.len())
        && domain.contains('.')
        && !domain.starts_with('.')
        && !domain.ends_with('.')
        && domain
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'.')
}

impl DayActivity {
    /// Refuses a day the extension could not have sent, whole.
    pub fn validate(&self) -> Result<()> {
        let problem =
            if !valid_day(&self.day) {
                "the day is YYYY-MM-DD"
            } else if self.sites.len() > MAX_SITES || self.sessions.len() > MAX_SESSIONS {
                "too many sites or sessions"
            } else if self.sites.iter().any(|site| {
                !valid_domain(&site.domain) || site.ms_by_mode.values().any(|&ms| ms < 0)
            }) {
                "a site is not a registrable domain with times"
            } else if self.sessions.iter().any(|session| {
                !(1..=64).contains(&session.id.len())
                    || session.started_at < 0
                    || session.ended_at < session.started_at
                    || session.attended_ms < 0
                    || session
                        .chosen_share
                        .is_some_and(|share| !(0.0..=1.0).contains(&share))
            }) {
                "a session has invalid times"
            } else {
                return Ok(());
            };
        Err(Error::InvalidActivity(format!("{}: {problem}", self.day)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn day(value: serde_json::Value) -> Result<DayActivity> {
        let activity: DayActivity = serde_json::from_value(value)?;
        activity.validate()?;
        Ok(activity)
    }

    fn sample() -> serde_json::Value {
        json!({
            "day": "2026-12-19",
            "sites": [{"domain": "news.example", "category": "news", "msByMode": {"deep_read": 60000}}],
            "sessions": [{
                "id": "s1", "platform": "youtube", "startedAt": 1, "endedAt": 9, "attendedMs": 8,
                "posts": 2, "chosenShare": 0.5, "intention": "catch_up"
            }],
        })
    }

    #[test]
    fn reads_what_the_extension_sends_and_writes_it_back_the_same() {
        let activity = day(sample()).unwrap();
        assert_eq!(activity.sites[0].ms_by_mode[&Mode::DeepRead], 60_000);
        assert_eq!(activity.sessions[0].intention, Some(Intention::CatchUp));
        assert_eq!(serde_json::to_value(&activity).unwrap(), sample());
    }

    #[test]
    fn refuses_addresses_text_and_bad_times() {
        let with = |path: &str, value: serde_json::Value| {
            let mut sample = sample();
            *sample.pointer_mut(path).unwrap() = value;
            day(sample)
        };
        assert!(with("/sites/0/domain", json!("news.example/path?q=1")).is_err());
        assert!(with("/sites/0/domain", json!("News.Example")).is_err());
        assert!(with("/sites/0/msByMode/deep_read", json!(-1)).is_err());
        assert!(with("/sessions/0/endedAt", json!(0)).is_err());
        assert!(with("/sessions/0/chosenShare", json!(1.5)).is_err());
        assert!(with("/sessions/0/platform", json!("myspace")).is_err());
        assert!(with("/day", json!("19/12/2026")).is_err());
        let mut titled = sample();
        titled["sites"][0]["title"] = json!("Breaking news");
        assert!(day(titled).is_err());
    }
}
