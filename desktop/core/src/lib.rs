//! The NeuralFeed desktop companion's core: no UI.
//!
//! It samples which app is in front once a second, turns the samples into app spans by category
//! and mode, queues them in a local SQLite file, and hands them to the browser extension over
//! Chrome native messaging. It never reads window titles or screen contents (D36).

pub mod activity;
pub mod catalogue;
pub mod config;
pub mod day;
pub mod error;
pub mod focus;
pub mod location;
pub mod manifest;
pub mod model;
pub mod native;
pub mod paths;
pub mod platform;
pub mod session;
pub mod settings;
pub mod store;
pub mod system;

pub use error::{Error, Result};

/// Logs to stderr only: in native-messaging mode stdout carries the protocol.
pub fn init_logging() {
    tracing_subscriber::fmt()
        .with_writer(std::io::stderr)
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .init();
}

/// Milliseconds since the Unix epoch, the unit every event time uses.
pub fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| {
            i64::try_from(elapsed.as_millis()).unwrap_or(i64::MAX)
        })
}
