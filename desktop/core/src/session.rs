//! Turns once-a-second samples of the frontmost app into app spans (sessionisation), with idle
//! gating: nothing counts while the user has not touched the keyboard or mouse for a minute.

use std::collections::HashSet;

use crate::catalogue::{AppClass, Catalogue};
use crate::model::{Category, DesktopAppEvent, Mode};

/// No input for longer than this means nobody is attending the screen.
pub const IDLE_LIMIT_SECS: f64 = 60.0;
/// A longer gap between samples means the sampler stopped (sleep, suspend): the span ends at the
/// last sample instead of stretching over the gap.
pub const MAX_SAMPLE_GAP_MS: i64 = 5_000;
/// Long spans are cut so the extension sees time in an app while it is still in front.
pub const MAX_SPAN_MS: i64 = 5 * 60_000;

/// One reading of the computer's state. Never a window title or screen content.
#[derive(Debug, Clone, Copy)]
pub struct Sample<'a> {
    /// The frontmost app's bundle id, if any.
    pub bundle_id: Option<&'a str>,
    /// Seconds since the last keyboard or mouse input.
    pub idle_secs: f64,
}

/// What an attended sample counts as, or `None` when it counts as nothing: idle, no app, an
/// ignored app (browsers) or an app the user excluded.
pub fn attended(
    sample: Sample<'_>,
    catalogue: &Catalogue,
    excluded: &HashSet<String>,
) -> Option<(Category, Mode)> {
    if sample.idle_secs > IDLE_LIMIT_SECS {
        return None;
    }
    let bundle_id = sample.bundle_id?;
    if excluded.contains(&bundle_id.to_lowercase()) {
        return None;
    }
    match catalogue.classify(bundle_id) {
        AppClass::Track { category, mode } => Some((category, mode)),
        AppClass::Ignore => None,
    }
}

#[derive(Debug, Clone, Copy)]
struct OpenSpan {
    category: Category,
    mode: Mode,
    started_at: i64,
    last_at: i64,
}

/// The span being built from successive samples.
#[derive(Debug, Default)]
pub struct Sessionizer {
    open: Option<OpenSpan>,
}

impl Sessionizer {
    /// Feeds what was attended at `at` (ms since the epoch). Returns the span that closed, if
    /// one did. A span runs while the same category and mode stay in front.
    pub fn observe(
        &mut self,
        at: i64,
        attended: Option<(Category, Mode)>,
    ) -> Option<DesktopAppEvent> {
        let Some(mut open) = self.open else {
            self.open = attended.map(|key| Self::start(key, at));
            return None;
        };
        if at - open.last_at > MAX_SAMPLE_GAP_MS || at < open.last_at {
            // Slept or the clock jumped: end where we last saw it, and start afresh.
            self.open = attended.map(|key| Self::start(key, at));
            return Self::close(open, open.last_at);
        }
        let same = attended == Some((open.category, open.mode));
        if same && at - open.started_at < MAX_SPAN_MS {
            open.last_at = at;
            self.open = Some(open);
            return None;
        }
        self.open = attended.map(|key| Self::start(key, at));
        Self::close(open, at)
    }

    /// Closes the open span at its last sample, as on quit.
    pub fn flush(&mut self) -> Option<DesktopAppEvent> {
        self.open
            .take()
            .and_then(|open| Self::close(open, open.last_at))
    }

    /// The mode and start of the span still open, for live totals.
    pub fn current(&self) -> Option<(Mode, i64, i64)> {
        self.open
            .map(|open| (open.mode, open.started_at, open.last_at))
    }

    fn start((category, mode): (Category, Mode), at: i64) -> OpenSpan {
        OpenSpan {
            category,
            mode,
            started_at: at,
            last_at: at,
        }
    }

    fn close(open: OpenSpan, ended_at: i64) -> Option<DesktopAppEvent> {
        DesktopAppEvent::new(open.category, open.mode, open.started_at, ended_at)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const WORK: Option<(Category, Mode)> = Some((Category::Work, Mode::Create));
    const READ: Option<(Category, Mode)> = Some((Category::Longform, Mode::DeepRead));

    fn run(samples: &[(i64, Option<(Category, Mode)>)]) -> Vec<(Mode, i64, i64)> {
        let mut s = Sessionizer::default();
        let mut out: Vec<_> = samples
            .iter()
            .filter_map(|&(at, a)| s.observe(at, a))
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
                (2_000, None),
                (3_000, None),
                (4_000, WORK),
                (5_000, WORK)
            ]),
            vec![(Mode::Create, 0, 2_000), (Mode::Create, 4_000, 5_000)]
        );
    }

    #[test]
    fn a_gap_ends_the_span_at_the_last_sample() {
        assert_eq!(
            run(&[(0, WORK), (1_000, WORK), (60_000, WORK), (61_000, WORK)]),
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
        s.observe(0, WORK);
        s.observe(1_000, WORK);
        assert_eq!(s.current(), Some((Mode::Create, 0, 1_000)));
        s.observe(2_000, None);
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
                },
                &catalogue,
                &none,
            )
        };
        assert_eq!(at(0.0), WORK);
        assert_eq!(at(60.0), WORK);
        assert_eq!(at(60.5), None);
        assert_eq!(at(3_600.0), None);
    }

    #[test]
    fn browsers_excluded_apps_and_no_app_count_as_nothing() {
        let catalogue = Catalogue::bundled().unwrap();
        let excluded = HashSet::from(["com.microsoft.vscode".to_owned()]);
        let sample = |bundle_id| Sample {
            bundle_id,
            idle_secs: 0.0,
        };
        assert_eq!(
            attended(sample(Some("com.google.Chrome")), &catalogue, &excluded),
            None
        );
        assert_eq!(
            attended(sample(Some("com.microsoft.VSCode")), &catalogue, &excluded),
            None
        );
        assert_eq!(attended(sample(None), &catalogue, &excluded), None);
        assert_eq!(
            attended(sample(Some("com.apple.Preview")), &catalogue, &excluded),
            READ
        );
    }
}
