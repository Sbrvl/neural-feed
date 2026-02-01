//! The event the companion sends, mirroring `DesktopAppEventSchema` in
//! `packages/core/src/domain.ts`. Category and mode names must match `CATEGORIES` and `MODES`
//! in `packages/core/src/constants.ts` exactly; a test reads both files to catch drift.

use serde::{Deserialize, Serialize};

/// What kind of app something is (`CATEGORIES` in the extension).
#[derive(
    Debug,
    Clone,
    Copy,
    PartialEq,
    Eq,
    Hash,
    PartialOrd,
    Ord,
    Serialize,
    Deserialize,
    strum::EnumString,
    strum::IntoStaticStr,
    strum::VariantArray,
)]
#[serde(rename_all = "snake_case")]
#[strum(serialize_all = "snake_case")]
pub enum Category {
    Social,
    News,
    Longform,
    Reference,
    Learning,
    Video,
    Work,
    Communication,
    Ai,
    Shopping,
    Entertainment,
    Banking,
    Health,
    Adult,
    Other,
}

/// What the user was doing with an attended second (`MODES` in the extension, D33).
#[derive(
    Debug,
    Clone,
    Copy,
    PartialEq,
    Eq,
    Hash,
    PartialOrd,
    Ord,
    Serialize,
    Deserialize,
    strum::EnumString,
    strum::IntoStaticStr,
    strum::VariantArray,
)]
#[serde(rename_all = "snake_case")]
#[strum(serialize_all = "snake_case")]
pub enum Mode {
    Create,
    DeepRead,
    Learn,
    Scroll,
    Watch,
    Communicate,
    Other,
}

/// A feed platform (`PLATFORMS` in the extension).
#[derive(
    Debug,
    Clone,
    Copy,
    PartialEq,
    Eq,
    Serialize,
    Deserialize,
    strum::IntoStaticStr,
    strum::VariantArray,
)]
#[serde(rename_all = "snake_case")]
#[strum(serialize_all = "snake_case")]
pub enum Platform {
    Youtube,
    Tiktok,
    Instagram,
    Linkedin,
    X,
    Reddit,
}

/// Why the user said they opened a feed (`INTENTIONS` in the extension).
#[derive(
    Debug,
    Clone,
    Copy,
    PartialEq,
    Eq,
    Serialize,
    Deserialize,
    strum::IntoStaticStr,
    strum::VariantArray,
)]
#[serde(rename_all = "snake_case")]
#[strum(serialize_all = "snake_case")]
pub enum Intention {
    Check,
    CatchUp,
    PassTime,
    Learn,
}

/// The app in front during a span: its bundle id and the name macOS shows for it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct App {
    pub bundle_id: String,
    pub name: String,
}

/// The only event type the companion sends.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum EventType {
    #[serde(rename = "app")]
    App,
}

/// The frontmost app's category and mode over an interval. Never a title or screen content.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DesktopAppEvent {
    #[serde(rename = "type")]
    pub event_type: EventType,
    /// Unique per span, so redelivery is harmless. At most 64 characters.
    pub id: String,
    pub app_category: Category,
    pub mode: Mode,
    /// Milliseconds since the epoch.
    pub started_at: i64,
    /// Milliseconds since the epoch, always after `started_at`.
    pub ended_at: i64,
    /// Kept on this Mac for the window's app list; never sent to the extension.
    #[serde(skip)]
    pub app: Option<App>,
}

impl DesktopAppEvent {
    /// An event for a span, or `None` when the span is empty or its times are invalid. Spans
    /// never overlap, so the start time alone makes the id unique.
    pub fn new(category: Category, mode: Mode, started_at: i64, ended_at: i64) -> Option<Self> {
        (started_at >= 0 && ended_at > started_at).then(|| Self {
            event_type: EventType::App,
            id: format!("desktop-{started_at}"),
            app_category: category,
            mode,
            started_at,
            ended_at,
            app: None,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;
    use strum::VariantArray;

    const FIXTURE: &str = include_str!("../../fixtures/desktop-app-events.json");

    /// The string literals of a `export const NAME = [ ... ] as const;` array in constants.ts.
    fn ts_const_array(source: &str, name: &str) -> BTreeSet<String> {
        let start = source
            .find(&format!("export const {name} = ["))
            .unwrap_or_else(|| panic!("{name} not found in constants.ts"));
        let body = &source[start..];
        let body = &body[body.find('[').unwrap() + 1..body.find(']').unwrap()];
        body.split(',')
            .map(|item| item.trim().trim_matches('\'').to_owned())
            .filter(|item| !item.is_empty())
            .collect()
    }

    fn names<T: Copy + Into<&'static str>>(all: &[T]) -> BTreeSet<String> {
        all.iter().map(|v| (*v).into()).map(str::to_owned).collect()
    }

    #[test]
    fn categories_and_modes_match_the_extension() {
        let core = concat!(env!("CARGO_MANIFEST_DIR"), "/../../packages/core/src/");
        let read = |file: &str| {
            std::fs::read_to_string(format!("{core}{file}")).expect("core is in the repo")
        };
        let constants = read("constants.ts");
        assert_eq!(
            ts_const_array(&constants, "CATEGORIES"),
            names(Category::VARIANTS)
        );
        assert_eq!(ts_const_array(&constants, "MODES"), names(Mode::VARIANTS));
        assert_eq!(
            ts_const_array(&constants, "PLATFORMS"),
            names(Platform::VARIANTS)
        );
        assert_eq!(
            ts_const_array(&constants, "INTENTIONS"),
            names(Intention::VARIANTS)
        );
        let source = read("domain.ts");
        assert!(source.contains("export const DesktopAppEventSchema"));
        for field in [
            "type: z.literal('app')",
            "id: Id",
            "appCategory: CategorySchema",
            "mode: ModeSchema",
            "startedAt: EpochMs",
            "endedAt: EpochMs",
        ] {
            assert!(source.contains(field), "DesktopAppEventSchema lost {field}");
        }
    }

    #[test]
    fn serialises_exactly_like_the_shared_fixture() {
        let fixture: Vec<serde_json::Value> = serde_json::from_str(FIXTURE).unwrap();
        let ours = [
            DesktopAppEvent::new(
                Category::Work,
                Mode::Create,
                1_766_150_000_000,
                1_766_150_300_000,
            ),
            DesktopAppEvent::new(
                Category::Longform,
                Mode::DeepRead,
                1_766_150_300_000,
                1_766_150_420_500,
            ),
            DesktopAppEvent::new(
                Category::Communication,
                Mode::Communicate,
                1_766_150_421_000,
                1_766_150_422_000,
            ),
        ];
        assert_eq!(fixture.len(), ours.len());
        for (expected, event) in fixture.iter().zip(ours) {
            let event = event.unwrap();
            assert_eq!(&serde_json::to_value(&event).unwrap(), expected);
            let back: DesktopAppEvent = serde_json::from_value(expected.clone()).unwrap();
            assert_eq!(back, event);
        }
    }

    #[test]
    fn fixture_obeys_the_zod_rules() {
        let fixture: Vec<serde_json::Value> = serde_json::from_str(FIXTURE).unwrap();
        for value in fixture {
            let object = value.as_object().unwrap();
            let keys: BTreeSet<&str> = object.keys().map(String::as_str).collect();
            assert_eq!(
                keys,
                BTreeSet::from(["type", "id", "appCategory", "mode", "startedAt", "endedAt"])
            );
            let id = object["id"].as_str().unwrap();
            assert!((1..=64).contains(&id.len()));
            let started = object["startedAt"].as_u64().unwrap();
            let ended = object["endedAt"].as_u64().unwrap();
            assert!(ended > started);
        }
    }

    #[test]
    fn rejects_empty_or_negative_spans() {
        assert!(DesktopAppEvent::new(Category::Work, Mode::Create, 10, 10).is_none());
        assert!(DesktopAppEvent::new(Category::Work, Mode::Create, 10, 5).is_none());
        assert!(DesktopAppEvent::new(Category::Work, Mode::Create, -5, 5).is_none());
    }

    #[test]
    fn the_app_stays_on_this_mac() {
        let mut event = DesktopAppEvent::new(Category::Work, Mode::Create, 1, 2).unwrap();
        event.app = Some(App {
            bundle_id: "com.microsoft.VSCode".into(),
            name: "Code".into(),
        });
        let json = serde_json::to_value(&event).unwrap();
        assert!(json.get("app").is_none());
        assert!(!json.to_string().contains("VSCode"));
    }

    #[test]
    fn unknown_fields_are_refused() {
        let json = r#"{"type":"app","id":"x","appCategory":"work","mode":"create","startedAt":1,"endedAt":2,"title":"secret"}"#;
        assert!(serde_json::from_str::<DesktopAppEvent>(json).is_err());
    }
}
