//! Turns once-a-second samples of the frontmost app into app spans (sessionisation), with idle
//! gating: nothing counts while the user has not touched the keyboard or mouse for a minute.

use std::collections::HashSet;

use crate::catalogue::{AppClass, Catalogue};
use crate::model::{App, Category, DesktopAppEvent, Mode};

/// No input for longer than this means nobody is attending the screen.
pub const IDLE_LIMIT_SECS: f64 = 60.0;
/// Watching needs no input: a video player in front, with the system reporting playback, counts
/// for up to this long without input.
pub const WATCH_IDLE_LIMIT_SECS: f64 = 3.0 * 3_600.0;
/// A longer gap between samples means the sampler was held up. Unless input continued through
/// it, the span ends at the last sample instead of stretching over the gap.
pub const MAX_SAMPLE_GAP_MS: i64 = 5_000;
#[allow(clippy::cast_possible_truncation)] // 60 s
const IDLE_LIMIT_MS: i64 = (IDLE_LIMIT_SECS * 1_000.0) as i64;
/// Long spans are cut so the extension sees time in an app while it is still in front.
pub const MAX_SPAN_MS: i64 = 5 * 60_000;

/// One reading of the computer's state. Never a window title or screen content.
#[derive(Debug, Clone, Copy)]
pub struct Sample<'a> {
    /// The frontmost app's bundle id, if any.
    pub bundle_id: Option<&'a str>,
    /// Seconds since the last keyboard or mouse input.
    pub idle_secs: f64,
    /// Something is keeping the display awake (video playback), see
    /// [`crate::platform::display_sleep_prevented`].
    pub media_playing: bool,
}

/// What one sample counts as.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Attention {
    /// Attended time in this category and mode.
    On(Category, Mode),
    /// Nothing counts: no app, an ignored app (browsers), an excluded app, or paused.
    Off,
    /// Nobody has touched the keyboard or mouse for this many milliseconds, past the limit.
    /// Attention ended at the last input, so a span closes there, not now.
    Idle(i64),
}

/// What a sample counts as.
pub fn attended(
    sample: Sample<'_>,
    catalogue: &Catalogue,
    excluded: &HashSet<String>,
) -> Attention {
    let class = sample
        .bundle_id
        .filter(|id| !excluded.contains(&id.to_lowercase()))
        .map(|id| catalogue.classify(id));
    let limit = match class {
        Some(AppClass::Track {
            mode: Mode::Watch, ..
        }) if sample.media_playing => WATCH_IDLE_LIMIT_SECS,
        _ => IDLE_LIMIT_SECS,
    };
    if sample.idle_secs > limit {
        return Attention::Idle(secs_to_ms(sample.idle_secs));
    }
    match class {
        Some(AppClass::Track { category, mode }) => Attention::On(category, mode),
        Some(AppClass::Ignore) | None => Attention::Off,
    }
}

/// Seconds as whole milliseconds.
#[allow(clippy::cast_possible_truncation)] // idle seconds are far below i64::MAX ms
pub fn secs_to_ms(secs: f64) -> i64 {
    (secs * 1_000.0).round() as i64
}

#[derive(Debug, Clone)]
struct OpenSpan {
    category: Category,
    mode: Mode,
    app: Option<App>,
    started_at: i64,
    last_at: i64,
}

/// What keeps a span going: the same category, mode and app in front.
type Key = (Category, Mode, Option<App>);

/// The span being built from successive samples.
#[derive(Debug, Default)]
pub struct Sessionizer {
    open: Option<OpenSpan>,
}

impl Sessionizer {
    /// Feeds what was attended at `at` (ms since the epoch), with the app in front. Returns the
    /// span that closed, if one did. A span runs while the same app, category and mode stay in
    /// front.
    pub fn observe(
        &mut self,
        at: i64,
        attention: Attention,
        app: Option<App>,
        idle_ms: i64,
    ) -> Option<DesktopAppEvent> {
        let attended = match attention {
            Attention::On(category, mode) => Some((category, mode, app)),
            Attention::Off | Attention::Idle(_) => None,
        };
        let Some(mut open) = self.open.take() else {
            self.open = attended.map(|key| Self::start(key, at));
            return None;
        };
        let gap = at - open.last_at;
        let last_input = at - idle_ms;
        // A late tick (a busy system) with input since the last one covers the time in between.
        let late_but_attended = gap <= IDLE_LIMIT_MS && last_input >= open.last_at;
        if gap < 0 || (gap > MAX_SAMPLE_GAP_MS && !late_but_attended) {
            // Slept, or the clock jumped: end where we last saw it. Time since the last input
            // belongs to the new span.
            let resumed = if last_input > open.last_at && last_input <= at {
                last_input
            } else {
                at
            };
            self.open = attended.map(|key| Self::start(key, resumed));
            let ended_at = open.last_at;
            return Self::close(open, ended_at);
        }
        let same = attended.as_ref().is_some_and(|(category, mode, app)| {
            (*category, *mode) == (open.category, open.mode) && *app == open.app
        });
        if same && at - open.started_at < MAX_SPAN_MS {
            open.last_at = at;
            self.open = Some(open);
            return None;
        }
        self.open = attended.map(|key| Self::start(key, at));
        let ended_at = match attention {
            Attention::Idle(idle_ms) => (at - idle_ms).clamp(open.started_at, at),
            Attention::On(..) | Attention::Off => at,
        };
        Self::close(open, ended_at)
    }

    /// Closes the open span at its last sample, as on quit.
    pub fn flush(&mut self) -> Option<DesktopAppEvent> {
        self.open.take().and_then(|open| {
            let ended_at = open.last_at;
            Self::close(open, ended_at)
        })
    }

    /// The span still open, up to its last sample, for live totals.
    pub fn current(&self) -> Option<DesktopAppEvent> {
        self.open
            .as_ref()
            .and_then(|open| Self::close(open.clone(), open.last_at))
    }

    fn start((category, mode, app): Key, at: i64) -> OpenSpan {
        OpenSpan {
            category,
            mode,
            app,
            started_at: at,
            last_at: at,
        }
    }

    fn close(open: OpenSpan, ended_at: i64) -> Option<DesktopAppEvent> {
        DesktopAppEvent::new(open.category, open.mode, open.started_at, ended_at).map(|event| {
            DesktopAppEvent {
                app: open.app,
                ..event
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const WORK: Attention = Attention::On(Category::Work, Mode::Create);
    const READ: Attention = Attention::On(Category::Longform, Mode::DeepRead);
    const OFF: Attention = Attention::Off;

    fn run(samples: &[(i64, Attention)]) -> Vec<(Mode, i64, i64)> {
        let with_idle: Vec<_> = samples.iter().map(|&(at, a)| (at, a, 0)).collect();
        run_idle(&with_idle)
    }

    /// Samples with the milliseconds since the last input.
    fn run_idle(samples: &[(i64, Attention, i64)]) -> Vec<(Mode, i64, i64)> {
        let mut s = Sessionizer::default();
        let mut out: Vec<_> = samples
            .iter()
            .filter_map(|&(at, a, idle)| s.observe(at, a, None, idle))
            .collect();
        out.extend(s.flush());
        out.into_iter()
            .map(|e| (e.mode, e.started_at, e.ended_at))
            .collect()
    }

    #[test]
    fn one_app_makes_one_span() {
        let samples: Vec<_> = (0..10).map(|i| (1_000 * i, WORK)).collect();
        assert_eq!(run(&samples), vec![(Mode::Create, 0, 9_000)]);
    }

    fn app(bundle_id: &str) -> Option<App> {
        Some(App {
            bundle_id: bundle_id.into(),
            name: bundle_id.into(),
        })
    }

    #[test]
    fn another_app_in_the_same_category_and_mode_starts_a_span() {
        let mut s = Sessionizer::default();
        assert_eq!(s.observe(0, WORK, app("code"), 0), None);
        assert_eq!(s.observe(1_000, WORK, app("code"), 0), None);
        let closed = s.observe(2_000, WORK, app("xcode"), 0).unwrap();
        assert_eq!((closed.started_at, closed.ended_at), (0, 2_000));
        assert_eq!(closed.app, app("code"));
        s.observe(3_000, WORK, app("xcode"), 0);
        let open = s.current().unwrap();
        assert_eq!((open.started_at, open.app), (2_000, app("xcode")));
    }

    #[test]
    fn switching_apps_splits_at_the_switch() {
        assert_eq!(
            run(&[(0, WORK), (1_000, WORK), (2_000, READ), (3_000, READ)]),
            vec![(Mode::Create, 0, 2_000), (Mode::DeepRead, 2_000, 3_000)]
        );
    }

    #[test]
    fn unattended_samples_end_the_span() {
        assert_eq!(
            run(&[
                (0, WORK),
                (1_000, WORK),
                (2_000, OFF),
                (3_000, OFF),
                (4_000, WORK),
                (5_000, WORK)
            ]),
            vec![(Mode::Create, 0, 2_000), (Mode::Create, 4_000, 5_000)]
        );
    }

    #[test]
    fn a_gap_ends_the_span_at_the_last_sample() {
        // No input since before the last tick: the 59 s gap is not counted.
        assert_eq!(
            run_idle(&[
                (0, WORK, 0),
                (1_000, WORK, 0),
                (60_000, WORK, 59_500),
                (61_000, WORK, 0)
            ]),
            vec![(Mode::Create, 0, 1_000), (Mode::Create, 60_000, 61_000)]
        );
    }

    #[test]
    fn a_single_sample_records_nothing() {
        assert_eq!(run(&[(0, WORK)]), vec![]);
    }

    #[test]
    fn long_spans_are_cut_and_stay_contiguous() {
        let samples: Vec<_> = (0..=600).map(|i| (1_000 * i, WORK)).collect();
        let spans = run(&samples);
        assert_eq!(
            spans,
            vec![(Mode::Create, 0, 300_000), (Mode::Create, 300_000, 600_000)]
        );
    }

    #[test]
    fn current_reports_the_open_span() {
        let mut s = Sessionizer::default();
        s.observe(0, WORK, None, 0);
        s.observe(1_000, WORK, None, 0);
        let open = s.current().unwrap();
        assert_eq!(
            (open.mode, open.started_at, open.ended_at),
            (Mode::Create, 0, 1_000)
        );
        s.observe(1_000, WORK, None, 0);
        assert_eq!(s.current().map(|e| e.id), Some("desktop-0".to_owned()));
        s.observe(2_000, OFF, None, 0);
        assert_eq!(s.current(), None);
    }

    #[test]
    fn idle_gating() {
        let catalogue = Catalogue::bundled().unwrap();
        let none = HashSet::new();
        let vscode = Some("com.microsoft.VSCode");
        let at = |idle_secs| {
            attended(
                Sample {
                    bundle_id: vscode,
                    idle_secs,
                    media_playing: false,
                },
                &catalogue,
                &none,
            )
        };
        assert_eq!(at(0.0), WORK);
        assert_eq!(at(60.0), WORK);
        assert_eq!(at(60.5), Attention::Idle(60_500));
        assert_eq!(at(3_600.0), Attention::Idle(3_600_000));
    }

    #[test]
    fn browsers_excluded_apps_and_no_app_count_as_nothing() {
        let catalogue = Catalogue::bundled().unwrap();
        let excluded = HashSet::from(["com.microsoft.vscode".to_owned()]);
        let sample = |bundle_id| Sample {
            bundle_id,
            idle_secs: 0.0,
            media_playing: false,
        };
        assert_eq!(
            attended(sample(Some("com.google.Chrome")), &catalogue, &excluded),
            OFF
        );
        assert_eq!(
            attended(sample(Some("com.microsoft.VSCode")), &catalogue, &excluded),
            OFF
        );
        assert_eq!(attended(sample(None), &catalogue, &excluded), OFF);
        assert_eq!(
            attended(sample(Some("com.apple.Preview")), &catalogue, &excluded),
            READ
        );
    }

    #[test]
    fn idle_spans_end_at_the_last_input() {
        // Input stopped at 2 s; at 63 s the idle limit is passed with 61 s idle.
        let mut samples: Vec<_> = (0..=62).map(|i| (1_000 * i, WORK)).collect();
        samples.push((63_000, Attention::Idle(61_000)));
        assert_eq!(run(&samples), vec![(Mode::Create, 0, 2_000)]);
    }

    #[test]
    fn an_idle_cut_never_goes_before_the_span_start() {
        assert_eq!(
            run(&[
                (10_000, WORK),
                (11_000, WORK),
                (12_000, Attention::Idle(90_000))
            ]),
            vec![]
        );
    }

    #[test]
    fn video_players_count_without_input_while_playing_up_to_three_hours() {
        let catalogue = Catalogue::bundled().unwrap();
        let none = HashSet::new();
        let check = |bundle_id, idle_secs, media_playing| {
            attended(
                Sample {
                    bundle_id: Some(bundle_id),
                    idle_secs,
                    media_playing,
                },
                &catalogue,
                &none,
            )
        };
        let watch = Attention::On(Category::Video, Mode::Watch);
        assert_eq!(check("org.videolan.vlc", 2.0 * 3_600.0, true), watch);
        assert_eq!(check("org.videolan.vlc", 3.0 * 3_600.0, true), watch);
        assert_eq!(
            check("org.videolan.vlc", 3.0 * 3_600.0 + 1.0, true),
            Attention::Idle(10_801_000)
        );
        // Paused video: the normal limit.
        assert_eq!(
            check("org.videolan.vlc", 61.0, false),
            Attention::Idle(61_000)
        );
        // Playback elsewhere doesn't keep an editor counting.
        assert_eq!(
            check("com.microsoft.VSCode", 61.0, true),
            Attention::Idle(61_000)
        );
    }

    #[test]
    fn a_late_tick_with_recent_input_keeps_the_time() {
        // The tick at 1 s is followed by one 20 s late; input 2 s ago.
        assert_eq!(
            run_idle(&[
                (0, WORK, 0),
                (1_000, WORK, 0),
                (21_000, WORK, 2_000),
                (22_000, WORK, 0)
            ]),
            vec![(Mode::Create, 0, 22_000)]
        );
    }

    #[test]
    fn a_long_gap_ends_the_span_and_the_next_starts_at_the_last_input() {
        // Ten minutes without ticks (sleep); input resumed 30 s before the next tick.
        assert_eq!(
            run_idle(&[
                (0, WORK, 0),
                (1_000, WORK, 0),
                (601_000, WORK, 30_000),
                (602_000, WORK, 0)
            ]),
            vec![(Mode::Create, 0, 1_000), (Mode::Create, 571_000, 602_000)]
        );
    }

    #[test]
    fn a_late_tick_without_input_is_still_a_gap() {
        // 50 s late, no input for 55 s: the gap is not counted.
        assert_eq!(
            run_idle(&[
                (0, WORK, 0),
                (1_000, WORK, 0),
                (51_000, WORK, 55_000),
                (52_000, WORK, 0)
            ]),
            vec![(Mode::Create, 0, 1_000), (Mode::Create, 51_000, 52_000)]
        );
    }
}
