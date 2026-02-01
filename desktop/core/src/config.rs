//! Checks a browser config before the app stores it, with the extension's rules
//! (`extension/src/focus/rules.ts`, `extension/src/bridge/config.ts`): a config the extension
//! would refuse is refused here too, with a message the window can show.

use serde::Deserialize;

use crate::store::BrowserConfig;
use crate::{Error, Result};

/// At most this many site rules, as `MAX_SITE_RULES` in the extension.
pub const MAX_SITE_RULES: usize = 500;
const MAX_EXCLUDED_DOMAINS: usize = 1_000;
const MAX_FOCUS_LIST: usize = 500;

/// Every hide switch and feature block the extension knows (`SWITCHES` in focus/hide.ts); a
/// test reads that file to catch drift.
pub const SWITCH_IDS: [&str; 16] = [
    "hide.youtube",
    "hide.instagram",
    "hide.tiktok",
    "hide.x",
    "hide.reddit",
    "feature.instagram.reels",
    "feature.instagram.explore",
    "feature.youtube.shorts",
    "feature.youtube.home",
    "feature.youtube.comments",
    "feature.tiktok.foryou",
    "feature.x.foryou",
    "feature.x.explore",
    "feature.reddit.popular",
    "feature.reddit.all",
    "feature.linkedin.feed",
];

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Block,
    Limit,
    Schedule,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Schedule {
    days: Vec<u8>,
    start: String,
    end: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SiteRule {
    id: String,
    domain: String,
    kind: Kind,
    daily_minutes: Option<u32>,
    schedule: Option<Schedule>,
    #[expect(dead_code, reason = "only its type is checked")]
    enabled: bool,
    created_at: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Sensitive {
    Banking,
    Health,
    Adult,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Settings {
    bedtime_minute: Option<u32>,
    excluded_domains: Option<Vec<String>>,
    #[expect(dead_code, reason = "only its type is checked")]
    excluded_sensitive: Option<Vec<Sensitive>>,
    /// `null` (not paused) or a time; a missing key leaves the extension's value.
    #[serde(default)]
    #[expect(dead_code, reason = "only its type is checked")]
    paused_until: Option<Option<u64>>,
    focus_list: Option<Vec<String>>,
    #[expect(dead_code, reason = "only its type is checked")]
    weekly_readout: Option<bool>,
    /// `null` (off) or an `HH:MM` time; a missing key leaves the extension's value.
    #[serde(default)]
    wrap_up_at: Option<Option<String>>,
}

fn invalid(message: impl Into<String>) -> Error {
    Error::InvalidConfig(message.into())
}

/// A lowercase domain name with at least two labels and a non-numeric top label
/// (`DomainSchema` in the core). Whether it is registrable needs the public suffix list, which
/// only the extension has; it refuses subdomains when it applies the config.
pub fn is_domain(domain: &str) -> bool {
    let labels: Vec<&str> = domain.split('.').collect();
    let Some((top, rest)) = labels.split_last() else {
        return false;
    };
    let label_ok = |label: &str| {
        (1..=63).contains(&label.len())
            && label
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
            && !label.starts_with('-')
            && !label.ends_with('-')
    };
    let top_ok = (2..=63).contains(&top.len()) && top.bytes().all(|b| b.is_ascii_lowercase())
        || top.strip_prefix("xn--").is_some_and(|tail| {
            (1..=59).contains(&tail.len())
                && tail
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        });
    domain.len() <= 253 && !rest.is_empty() && rest.iter().all(|l| label_ok(l)) && top_ok
}

/// `HH:MM` from 00:00 to 23:59.
fn is_local_time(time: &str) -> bool {
    let bytes = time.as_bytes();
    bytes.len() == 5
        && bytes[2] == b':'
        && time[..2]
            .parse::<u8>()
            .is_ok_and(|h| h < 24 && bytes[0].is_ascii_digit())
        && time[3..]
            .parse::<u8>()
            .is_ok_and(|m| m < 60 && bytes[3].is_ascii_digit())
}

fn check_rule(index: usize, value: &serde_json::Value) -> Result<()> {
    let rule: SiteRule = serde_json::from_value(value.clone())
        .map_err(|problem| invalid(format!("site rule {index}: {problem}")))?;
    let fail = |message: &str| Err(invalid(format!("site rule {index}: {message}")));
    if rule.id.is_empty() || rule.id.chars().count() > 64 {
        return fail("the id has 1 to 64 characters");
    }
    if !is_domain(&rule.domain) {
        return fail("the domain is not a lowercase domain name");
    }
    if rule.created_at < 0 {
        return fail("createdAt is a time");
    }
    let is_limit = matches!(rule.kind, Kind::Limit);
    match rule.daily_minutes {
        Some(minutes) if !is_limit || !(1..=1_440).contains(&minutes) => {
            return fail("a limit, and only a limit, has 1 to 1440 daily minutes");
        }
        None if is_limit => return fail("a limit has daily minutes"),
        _ => {}
    }
    match (&rule.kind, &rule.schedule) {
        (Kind::Schedule, Some(schedule)) => {
            if schedule.days.is_empty()
                || schedule.days.len() > 7
                || schedule.days.iter().any(|day| *day > 6)
            {
                return fail("a schedule has 1 to 7 days from 0 (Sunday) to 6");
            }
            if !is_local_time(&schedule.start) || !is_local_time(&schedule.end) {
                return fail("schedule times are HH:MM");
            }
            if schedule.start == schedule.end {
                return fail("a schedule starts and ends at different times");
            }
        }
        (Kind::Schedule, None) | (_, Some(_)) => {
            return fail("a schedule rule, and only a schedule rule, has a schedule");
        }
        _ => {}
    }
    Ok(())
}

fn check_domains(name: &str, domains: &[String], max: usize) -> Result<()> {
    if domains.len() > max {
        return Err(invalid(format!("{name} has at most {max} domains")));
    }
    match domains.iter().find(|domain| !is_domain(domain)) {
        Some(bad) => Err(invalid(format!("{name}: {bad:?} is not a domain name"))),
        None => Ok(()),
    }
}

impl BrowserConfig {
    /// Refuses what the extension would refuse: more than MAX_SITE_RULES rules, a malformed
    /// rule, an unknown switch id or a setting out of range.
    pub fn validate(&self) -> Result<()> {
        if self.site_rules.len() > MAX_SITE_RULES {
            return Err(invalid(format!("at most {MAX_SITE_RULES} site rules")));
        }
        for (index, rule) in self.site_rules.iter().enumerate() {
            check_rule(index, rule)?;
        }
        if let Some(unknown) = self
            .feature_blocks
            .keys()
            .find(|id| !SWITCH_IDS.contains(&id.as_str()))
        {
            return Err(invalid(format!("unknown feature block {unknown:?}")));
        }
        let settings: Settings =
            serde_json::from_value(serde_json::Value::Object(self.settings.clone()))
                .map_err(|problem| invalid(format!("settings: {problem}")))?;
        // 18:00 to 03:59 (BedtimeMinuteSchema).
        if settings
            .bedtime_minute
            .is_some_and(|minute| minute >= 24 * 60 || (4 * 60..18 * 60).contains(&minute))
        {
            return Err(invalid("bedtime is between 18:00 and 03:59"));
        }
        check_domains(
            "excludedDomains",
            settings.excluded_domains.as_deref().unwrap_or_default(),
            MAX_EXCLUDED_DOMAINS,
        )?;
        if settings
            .wrap_up_at
            .flatten()
            .is_some_and(|time| !is_local_time(&time))
        {
            return Err(invalid("the evening wrap-up time is HH:MM"));
        }
        check_domains(
            "focusList",
            settings.focus_list.as_deref().unwrap_or_default(),
            MAX_FOCUS_LIST,
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};
    use std::collections::BTreeMap;

    fn config(rules: Vec<Value>, settings: Value) -> BrowserConfig {
        BrowserConfig {
            settings: settings.as_object().unwrap().clone(),
            site_rules: rules,
            feature_blocks: BTreeMap::from([("feature.youtube.shorts".to_owned(), true)]),
        }
    }

    fn rule(patch: Value) -> Value {
        let mut base = json!({"id": "r1", "domain": "reddit.com", "kind": "block", "enabled": true, "createdAt": 1});
        for (key, value) in patch.as_object().unwrap() {
            if value.is_null() {
                base.as_object_mut().unwrap().remove(key);
            } else {
                base[key] = value.clone();
            }
        }
        base
    }

    #[test]
    fn accepts_what_the_extension_accepts() {
        let rules = vec![
            rule(json!({})),
            rule(json!({"id": "r2", "kind": "limit", "dailyMinutes": 30})),
            rule(json!({"id": "r3", "kind": "schedule",
                        "schedule": {"days": [1, 2, 3, 4, 5], "start": "22:00", "end": "07:30"}})),
        ];
        let settings = json!({"bedtimeMinute": 90, "excludedDomains": ["bank.example.co.uk"],
                              "excludedSensitive": ["banking"], "pausedUntil": null,
                              "focusList": ["x.com", "xn--bcher-kva.ch"],
                              "weeklyReadout": true, "wrapUpAt": "21:00"});
        config(rules, settings).validate().unwrap();
        config(vec![], json!({})).validate().unwrap();
    }

    #[test]
    fn refuses_bad_rules_settings_and_switches() {
        let bad_rules = [
            rule(json!({"domain": "Reddit.com"})),
            rule(json!({"domain": "https://reddit.com/"})),
            rule(json!({"domain": "localhost"})),
            rule(json!({"domain": "10.0.0.1"})),
            rule(json!({"kind": "mute"})),
            rule(json!({"kind": "limit"})),
            rule(json!({"dailyMinutes": 30})),
            rule(json!({"kind": "limit", "dailyMinutes": 0})),
            rule(json!({"kind": "schedule"})),
            rule(
                json!({"kind": "schedule", "schedule": {"days": [7], "start": "09:00", "end": "12:00"}}),
            ),
            rule(
                json!({"kind": "schedule", "schedule": {"days": [1], "start": "24:00", "end": "12:00"}}),
            ),
            rule(
                json!({"kind": "schedule", "schedule": {"days": [1], "start": "09:00", "end": "09:00"}}),
            ),
            rule(json!({"id": ""})),
            rule(json!({"enabled": null})),
            rule(json!({"note": "x"})),
        ];
        for bad in bad_rules {
            let result = config(vec![bad.clone()], json!({})).validate();
            assert!(
                matches!(result, Err(Error::InvalidConfig(_))),
                "accepted {bad}"
            );
        }
        for settings in [
            json!({"bedtimeMinute": 600}),
            json!({"wrapUpAt": "9pm"}),
            json!({"weeklyReadout": "yes"}),
            json!({"excludedDomains": ["not a domain"]}),
            json!({"excludedSensitive": ["games"]}),
            json!({"pausedUntil": -1}),
            json!({"scope": "browser"}),
        ] {
            assert!(
                config(vec![], settings.clone()).validate().is_err(),
                "accepted {settings}"
            );
        }
        let mut unknown = config(vec![], json!({}));
        unknown
            .feature_blocks
            .insert("feature.myspace.top8".into(), true);
        assert!(unknown.validate().is_err());
        let many = config(vec![rule(json!({})); MAX_SITE_RULES + 1], json!({}));
        assert!(many.validate().is_err());
    }

    #[test]
    fn switch_ids_match_the_extension() {
        let path = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../extension/src/focus/hide.ts"
        );
        let source = std::fs::read_to_string(path).expect("hide.ts is in the repo");
        let ids: Vec<&str> = source
            .lines()
            .filter_map(|line| line.trim().strip_prefix("id: '")?.strip_suffix("',"))
            .collect();
        assert_eq!(ids, SWITCH_IDS);
    }
}
