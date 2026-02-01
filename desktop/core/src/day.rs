//! Today on this Mac: the feed day (04:00 to 04:00 local time, as `dayKey` in the core) and its
//! time per mode with the browser's rollups and the app's own spans merged, for the menu bar
//! icon. The window does the same with the TypeScript core; both follow one rule: the extension's
//! rollups hold every span it acknowledged, so only spans it hasn't are added.

use std::collections::BTreeMap;

use crate::model::{DesktopAppEvent, Mode};
use crate::store::{RecordedSpan, Rollup};

/// Days roll over at 04:00 local time (DAY_ROLLOVER_HOUR in the core).
pub const ROLLOVER_HOUR: i32 = 4;

/// One feed day: its key, such as `2026-12-19`, and its start and end in ms.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FeedDay {
    pub key: String,
    pub start: i64,
    pub end: i64,
}

/// The feed day `at` (ms) falls in, on the system's local clock.
pub fn feed_day(at: i64) -> Option<FeedDay> {
    let (year, month, day) = local_date(at - i64::from(ROLLOVER_HOUR) * 3_600_000)?;
    Some(FeedDay {
        key: format!("{year:04}-{month:02}-{day:02}"),
        start: local_time(year, month, day, ROLLOVER_HOUR)?,
        // mktime normalises day 32 into the next month, and a DST change into true hours.
        end: local_time(year, month, day + 1, ROLLOVER_HOUR)?,
    })
}

fn local_date(at: i64) -> Option<(i32, i32, i32)> {
    let seconds = libc::time_t::try_from(at.div_euclid(1_000)).ok()?;
    // SAFETY: tm is plain data, zeroed is a valid value; localtime_r writes it and only reads
    // `seconds`.
    let mut tm: libc::tm = unsafe { std::mem::zeroed() };
    // SAFETY: both pointers are valid for the call.
    let filled = unsafe { libc::localtime_r(&seconds, &mut tm) };
    (!filled.is_null()).then_some((tm.tm_year + 1900, tm.tm_mon + 1, tm.tm_mday))
}

fn local_time(year: i32, month: i32, day: i32, hour: i32) -> Option<i64> {
    // SAFETY: as above.
    let mut tm: libc::tm = unsafe { std::mem::zeroed() };
    tm.tm_year = year - 1900;
    tm.tm_mon = month - 1;
    tm.tm_mday = day;
    tm.tm_hour = hour;
    tm.tm_isdst = -1;
    // SAFETY: tm is valid; mktime reads and normalises it.
    let seconds = unsafe { libc::mktime(&mut tm) };
    #[allow(
        clippy::useless_conversion,
        reason = "time_t is i64 on macOS but narrower on some targets"
    )]
    (seconds != -1).then(|| i64::from(seconds) * 1_000)
}

/// Milliseconds per mode from `start` to `end`: every scope the extension sent for the day,
/// plus the app's spans it hasn't acknowledged and the open span, clipped to the day.
pub fn mode_totals(
    rollups: &[Rollup],
    spans: &[RecordedSpan],
    open: Option<&DesktopAppEvent>,
    start: i64,
    end: i64,
) -> BTreeMap<Mode, i64> {
    let mut totals = BTreeMap::new();
    for rollup in rollups {
        let Some(by_mode) = rollup.data.get("msByMode").and_then(|v| v.as_object()) else {
            continue;
        };
        for (name, ms) in by_mode {
            if let (Ok(mode), Some(ms)) = (name.parse::<Mode>(), ms.as_i64()) {
                *totals.entry(mode).or_default() += ms.max(0);
            }
        }
    }
    let unsent = spans.iter().filter(|s| !s.acked).map(|s| &s.event);
    for event in unsent.chain(open) {
        let ms = event.ended_at.min(end) - event.started_at.max(start);
        if ms > 0 {
            *totals.entry(event.mode).or_default() += ms;
        }
    }
    totals
}

/// Share of the time spent creating, deep reading or learning (ACTIVE_MODES), from 0 to 1, or
/// `None` with no time.
pub fn active_share(totals: &BTreeMap<Mode, i64>) -> Option<f64> {
    let all: i64 = totals.values().sum();
    let active: i64 = [Mode::Create, Mode::DeepRead, Mode::Learn]
        .iter()
        .filter_map(|mode| totals.get(mode))
        .sum();
    // Shares of whole milliseconds; precision loss is far below a pixel of the icon.
    #[expect(clippy::cast_precision_loss, reason = "ms totals are far below 2^52")]
    (all > 0).then(|| active as f64 / all as f64)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::Category;
    use serde_json::json;

    fn rollup(scope: &str, by_mode: serde_json::Value) -> Rollup {
        Rollup {
            day: "2026-12-19".into(),
            scope: scope.into(),
            closed: false,
            data: json!({ "msByMode": by_mode }).as_object().unwrap().clone(),
        }
    }

    fn span(start: i64, end: i64, mode: Mode, acked: bool) -> RecordedSpan {
        RecordedSpan {
            event: DesktopAppEvent::new(Category::Work, mode, start, end).unwrap(),
            acked,
        }
    }

    #[test]
    fn browser_time_is_counted_once() {
        let rollups = [
            rollup("web", json!({"create": 1_000, "scroll": 500})),
            // The extension's desktop scope already holds the acknowledged span.
            rollup("desktop", json!({"create": 2_000})),
        ];
        let spans = [
            span(0, 2_000, Mode::Create, true),
            span(10_000, 13_000, Mode::Learn, false),
        ];
        let open = DesktopAppEvent::new(Category::Work, Mode::Learn, 20_000, 21_000).unwrap();
        let totals = mode_totals(&rollups, &spans, Some(&open), 0, 100_000);
        assert_eq!(
            totals,
            BTreeMap::from([
                (Mode::Create, 3_000),
                (Mode::Learn, 4_000),
                (Mode::Scroll, 500)
            ])
        );
        assert_eq!(active_share(&totals), Some(7_000.0 / 7_500.0));
    }

    #[test]
    fn spans_are_clipped_to_the_day_and_bad_values_ignored() {
        let rollups = [rollup("web", json!({"create": -5, "nap": 9, "other": "x"}))];
        let spans = [span(0, 2_000, Mode::Other, false)];
        let totals = mode_totals(&rollups, &spans, None, 1_000, 1_500);
        assert_eq!(
            totals,
            BTreeMap::from([(Mode::Create, 0), (Mode::Other, 500)])
        );
        assert_eq!(active_share(&BTreeMap::new()), None);
    }

    #[test]
    fn the_feed_day_runs_from_four_to_four() {
        let now = crate::now_ms();
        let day = feed_day(now).unwrap();
        assert!(day.start <= now && now < day.end);
        // 23 to 25 hours, with a DST change.
        assert!((23 * 3_600_000..=25 * 3_600_000).contains(&(day.end - day.start)));
        assert_eq!(feed_day(day.start).unwrap(), day);
        assert_eq!(feed_day(day.end - 1).unwrap(), day);
        assert_ne!(feed_day(day.end).unwrap().key, day.key);
        assert_eq!(day.key.len(), 10);
    }
}
