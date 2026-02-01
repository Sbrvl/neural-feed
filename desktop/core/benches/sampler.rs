//! The recorder's once-a-second tick, without the store: read the frontmost app, idle time and
//! media state from the system, classify the sample and feed the sessionizer. At 1 Hz, 3 ms of
//! work a tick would already be the 0.3% idle-CPU budget (spec section 18); this fails above
//! TICK_BUDGET at the 95th percentile, which leaves room for the store and the run loop.
//!
//!   cargo bench -p neuralfeed-desktop-core --bench sampler
#![allow(clippy::print_stdout, reason = "a bench reports its numbers")]

use std::collections::HashSet;
use std::hint::black_box;
use std::process::ExitCode;
use std::time::{Duration, Instant};

use neuralfeed_desktop_core::catalogue::Catalogue;
use neuralfeed_desktop_core::platform;
use neuralfeed_desktop_core::session::{self, Sample, Sessionizer};

const TICK_BUDGET: Duration = Duration::from_millis(1);
const TICKS: usize = 2_000;

fn main() -> ExitCode {
    let catalogue = match Catalogue::bundled() {
        Ok(catalogue) => catalogue,
        Err(error) => {
            println!("could not load the bundled catalogue: {error}");
            return ExitCode::FAILURE;
        }
    };
    let excluded = HashSet::new();
    let mut sessionizer = Sessionizer::default();
    let mut at = 1_800_000_000_000_i64;
    let mut times = Vec::with_capacity(TICKS);
    for _ in 0..TICKS {
        let start = Instant::now();
        let bundle_id = platform::frontmost_bundle_id();
        let idle_secs = platform::idle_seconds();
        let sample = Sample {
            bundle_id: bundle_id.as_deref(),
            idle_secs,
            media_playing: platform::display_sleep_prevented(),
        };
        let attention = session::attended(sample, &catalogue, &excluded);
        black_box(sessionizer.observe(at, attention, session::secs_to_ms(idle_secs)));
        times.push(start.elapsed());
        at += 1_000;
    }
    times.sort_unstable();
    let percentile = |p: usize| times[(times.len() * p).div_ceil(100).saturating_sub(1)];
    let (median, p95) = (percentile(50), percentile(95));
    println!("sampler tick: median {median:?}, p95 {p95:?}, budget {TICK_BUDGET:?} (p95)");
    if p95 > TICK_BUDGET {
        println!("the sampler tick is over budget");
        return ExitCode::FAILURE;
    }
    ExitCode::SUCCESS
}
