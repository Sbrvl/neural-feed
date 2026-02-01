//! The recorder's once-a-second tick, without the store: read the frontmost app, idle time and
//! media state from the system, classify the sample and feed the sessionizer. At 1 Hz, 3 ms of
//! work a tick would already be the 0.3% idle-CPU budget (spec section 18); this fails above
//! TICK_BUDGET at the 95th percentile, which leaves room for the store and the run loop.
//!
//! It runs twice: with whatever app is in front (on a CI runner that may be none, or one the
//! catalogue doesn't list), and with a fixed listed bundle id, so the catalogue lookup is always
//! measured.
//!
//!   cargo bench -p neuralfeed-desktop-core --bench sampler
#![allow(clippy::print_stdout, reason = "a bench reports its numbers")]

use std::collections::HashSet;
use std::hint::black_box;
use std::process::ExitCode;
use std::time::{Duration, Instant};

use neuralfeed_desktop_core::catalogue::{AppClass, Catalogue};
use neuralfeed_desktop_core::platform;
use neuralfeed_desktop_core::session::{self, Sample, Sessionizer};

const TICK_BUDGET: Duration = Duration::from_millis(1);
const TICKS: usize = 2_000;
/// A listed editor, so the sample classifies as Create and the sessionizer keeps a span open.
const KNOWN_APP: &str = "com.microsoft.VSCode";

/// Times TICKS ticks, each reading the system and then classifying `app` (or the frontmost
/// app when `None`). Returns the median and the 95th percentile.
fn measure(catalogue: &Catalogue, app: Option<&str>) -> (Duration, Duration) {
    let excluded = HashSet::new();
    let mut sessionizer = Sessionizer::default();
    let mut at = 1_800_000_000_000_i64;
    let mut times = Vec::with_capacity(TICKS);
    for _ in 0..TICKS {
        let start = Instant::now();
        let frontmost = platform::frontmost_bundle_id();
        let idle_secs = platform::idle_seconds();
        let sample = Sample {
            bundle_id: app.or(frontmost.as_deref()),
            // A fixed app is measured as attended, so its span stays open and grows.
            idle_secs: if app.is_some() { 0.0 } else { idle_secs },
            media_playing: platform::display_sleep_prevented(),
        };
        let attention = session::attended(sample, catalogue, &excluded);
        black_box(sessionizer.observe(at, attention, session::secs_to_ms(sample.idle_secs)));
        times.push(start.elapsed());
        at += 1_000;
    }
    times.sort_unstable();
    let percentile = |p: usize| times[(times.len() * p).div_ceil(100).saturating_sub(1)];
    (percentile(50), percentile(95))
}

fn main() -> ExitCode {
    let catalogue = match Catalogue::bundled() {
        Ok(catalogue) => catalogue,
        Err(error) => {
            println!("could not load the bundled catalogue: {error}");
            return ExitCode::FAILURE;
        }
    };
    if !matches!(catalogue.classify(KNOWN_APP), AppClass::Track { .. }) {
        println!("{KNOWN_APP} is not a tracked app in the bundled catalogue");
        return ExitCode::FAILURE;
    }
    let mut over = false;
    for (label, app) in [("frontmost app", None), (KNOWN_APP, Some(KNOWN_APP))] {
        let (median, p95) = measure(&catalogue, app);
        println!(
            "sampler tick ({label}): median {median:?}, p95 {p95:?}, budget {TICK_BUDGET:?} (p95)"
        );
        over |= p95 > TICK_BUDGET;
    }
    if over {
        println!("the sampler tick is over budget");
        return ExitCode::FAILURE;
    }
    ExitCode::SUCCESS
}
