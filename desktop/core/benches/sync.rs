//! Rollup sync over native messaging (spec section 18): one day's rollups, a full set of scopes
//! with every list at its cap, handled from the wire into SQLite on disk in at most SYNC_BUDGET at
//! the 95th percentile, in a message under the 1 MB native-messaging limit.
//!
//!   cargo bench -p neuralfeed-desktop-core --bench sync
#![allow(clippy::print_stdout, reason = "a bench reports its numbers")]

use std::error::Error;
use std::process::ExitCode;
use std::time::{Duration, Instant};

use neuralfeed_desktop_core::native::{MAX_MESSAGE_BYTES, Response, Session};
use neuralfeed_desktop_core::store::Store;
use serde_json::{Value, json};

const SYNC_BUDGET: Duration = Duration::from_millis(50);
const RUNS: usize = 200;
const SCOPES: [&str; 8] = [
    "youtube",
    "tiktok",
    "instagram",
    "linkedin",
    "x",
    "reddit",
    "web",
    "desktop",
];

/// A heavy day's rollup: every histogram filled, 50 creators, 100 sessions and focus blocks.
fn rollup(scope: &str) -> Value {
    let hours: Vec<i64> = (0..24).map(|h| h * 60_000).collect();
    let creators: serde_json::Map<String, Value> = (0..50)
        .map(|i| (format!("{i:014x}"), json!(i * 1_000)))
        .collect();
    let topics: serde_json::Map<String, Value> = (0..25)
        .map(|i| (format!("topic_{i}"), json!(i * 500)))
        .collect();
    json!({
        "day": "2026-12-19",
        "scope": scope,
        "closed": false,
        "data": {
            "day": "2026-12-19", "scope": scope, "scoringVersion": "3.0.0",
            "attendedMs": 3_600_000, "impressions": 2_500, "itemsSeen": 3_000, "quickSkips": 900,
            "dwellHistogram": [900, 600, 400, 300, 200, 150, 100, 80, 50, 20, 10],
            "msByHour": hours, "msByTopic": topics, "creatorMs": creators,
            "msBySource": {"followed": 1, "suggested": 2, "sponsored": 3, "searched": 4, "unknown": 5},
            "msByFormat": {"short_video": 1, "long_video": 2, "text": 3, "image": 4, "carousel": 5},
            "msByMode": {"create": 1, "deep_read": 2, "learn": 3, "scroll": 4, "watch": 5},
            "msByCategory": {"social": 1, "news": 2, "longform": 3},
            "sessionMs": (0..100).map(|i| i * 10_000).collect::<Vec<i64>>(),
            "focusBlocks": (0..100).map(|i| i * 60_000).collect::<Vec<i64>>(),
            "switches": 400, "afterBedtimeMs": 1_800_000
        }
    })
}

fn main() -> Result<ExitCode, Box<dyn Error>> {
    let dir = tempfile::tempdir()?;
    let mut store = Store::open(&dir.path().join("bench.db"))?;
    let rollups: Vec<Value> = SCOPES.iter().map(|scope| rollup(scope)).collect();
    let message = serde_json::to_vec(&json!({"v": 1, "type": "rollups", "rollups": rollups}))?;
    let mut session = Session::default();
    let mut times = Vec::with_capacity(RUNS);
    for run in 0..RUNS {
        let start = Instant::now();
        let response = session.handle(
            &mut store,
            &message,
            1_800_000_000_000 + i64::try_from(run)?,
        );
        times.push(start.elapsed());
        if !matches!(response, Response::Stored { stored: 8, .. }) {
            println!("the rollups were not stored: {response:?}");
            return Ok(ExitCode::FAILURE);
        }
    }
    times.sort_unstable();
    let percentile = |p: usize| times[(times.len() * p).div_ceil(100).saturating_sub(1)];
    let (median, p95) = (percentile(50), percentile(95));
    println!(
        "rollup sync: {} bytes, median {median:?}, p95 {p95:?}, budget {SYNC_BUDGET:?} (p95) and {MAX_MESSAGE_BYTES} bytes",
        message.len()
    );
    if p95 > SYNC_BUDGET || message.len() >= MAX_MESSAGE_BYTES {
        println!("rollup sync is over budget");
        return Ok(ExitCode::FAILURE);
    }
    Ok(ExitCode::SUCCESS)
}
