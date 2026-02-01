//! The local store: closed app spans wait in SQLite until the extension acknowledges them, so
//! the companion keeps recording while Chrome is closed and syncs on reconnect (D43). Rows are
//! kept for RETENTION_MS either way, for the tray's totals; the extension refuses older events.

use std::collections::BTreeMap;
use std::path::Path;
use std::time::Duration;

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

use crate::activity::DayActivity;
use crate::day::feed_day;
use crate::model::{App, DesktopAppEvent, EventType, Mode};
use crate::{Error, Result};

/// Same as RAW_RETENTION_MS in the extension.
pub const RETENTION_MS: i64 = 30 * 86_400_000;

pub struct Store {
    conn: Connection,
    store_id: String,
}

impl Store {
    /// Opens or creates the store. WAL lets the tray app write while the native host reads.
    pub fn open(path: &Path) -> Result<Self> {
        Self::init(Connection::open(path)?)
    }

    #[cfg(test)]
    pub fn open_in_memory() -> Result<Self> {
        Self::init(Connection::open_in_memory()?)
    }

    fn init(mut conn: Connection) -> Result<Self> {
        conn.busy_timeout(Duration::from_secs(5))?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS events (
                id TEXT PRIMARY KEY,
                app_category TEXT NOT NULL,
                mode TEXT NOT NULL,
                started_at INTEGER NOT NULL,
                ended_at INTEGER NOT NULL,
                acked_at INTEGER
            );
            CREATE INDEX IF NOT EXISTS events_pending ON events (acked_at, started_at);
            CREATE INDEX IF NOT EXISTS events_ended ON events (ended_at);
            CREATE TABLE IF NOT EXISTS rollups (
                day TEXT NOT NULL,
                scope TEXT NOT NULL,
                closed INTEGER NOT NULL,
                data TEXT NOT NULL,
                received_at INTEGER NOT NULL,
                PRIMARY KEY (day, scope)
            );
            CREATE TABLE IF NOT EXISTS summaries (
                day TEXT PRIMARY KEY,
                data TEXT NOT NULL,
                received_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS meta (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS notifications (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                body TEXT NOT NULL,
                route TEXT NOT NULL,
                queued_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS browser_config (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                revision INTEGER NOT NULL,
                config TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS activity (
                day TEXT PRIMARY KEY,
                data TEXT NOT NULL,
                received_at INTEGER NOT NULL
            );",
        )?;
        // Spans recorded before the app was kept have neither column, and stay category-only.
        // Immediate, so the app and the native host opening together add them once.
        let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let has_app: bool = tx.query_row(
            "SELECT COUNT(*) > 0 FROM pragma_table_info('events') WHERE name = 'bundle_id'",
            [],
            |row| row.get(0),
        )?;
        if !has_app {
            tx.execute_batch(
                "ALTER TABLE events ADD COLUMN bundle_id TEXT;
                 ALTER TABLE events ADD COLUMN app_name TEXT;",
            )?;
        }
        tx.commit()?;
        conn.execute(
            "INSERT OR IGNORE INTO meta (key, value) VALUES ('store_id', ?1)",
            [random_id()],
        )?;
        let store_id =
            conn.query_row("SELECT value FROM meta WHERE key = 'store_id'", [], |row| {
                row.get(0)
            })?;
        Ok(Self { conn, store_id })
    }

    /// Random per database and kept for its life, so the extension can tell a reset or
    /// reinstalled app, whose revisions start again, from the one it synced with.
    pub fn store_id(&self) -> &str {
        &self.store_id
    }

    /// Adds a closed span. Adding the same id again changes nothing.
    pub fn push(&self, event: &DesktopAppEvent) -> Result<()> {
        let category: &'static str = event.app_category.into();
        let mode: &'static str = event.mode.into();
        let app = event.app.as_ref();
        self.conn.execute(
            "INSERT OR IGNORE INTO events
                (id, app_category, mode, started_at, ended_at, bundle_id, app_name)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                event.id,
                category,
                mode,
                event.started_at,
                event.ended_at,
                app.map(|app| &app.bundle_id),
                app.map(|app| &app.name)
            ],
        )?;
        Ok(())
    }

    /// Up to `limit` events not yet acknowledged, oldest first. They stay pending until acked,
    /// so a pull the extension never acknowledges is sent again.
    pub fn pending(&self, limit: usize) -> Result<Vec<DesktopAppEvent>> {
        let limit = i64::try_from(limit).unwrap_or(i64::MAX);
        let mut statement = self.conn.prepare_cached(
            "SELECT id, app_category, mode, started_at, ended_at FROM events
             WHERE acked_at IS NULL ORDER BY started_at LIMIT ?1",
        )?;
        let rows = statement.query_map([limit], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, i64>(3)?,
                row.get::<_, i64>(4)?,
            ))
        })?;
        rows.map(|row| {
            let (id, category, mode, started_at, ended_at) = row?;
            Ok(DesktopAppEvent {
                event_type: EventType::App,
                id,
                app_category: parse(&category, "category")?,
                mode: parse(&mode, "mode")?,
                started_at,
                ended_at,
                app: None,
            })
        })
        .collect()
    }

    /// Marks events as delivered. Unknown or already acknowledged ids are ignored. Returns how
    /// many were newly acknowledged.
    pub fn ack(&mut self, ids: &[String], now: i64) -> Result<usize> {
        let tx = self.conn.transaction()?;
        let mut count = 0;
        {
            let mut statement = tx.prepare_cached(
                "UPDATE events SET acked_at = ?1 WHERE id = ?2 AND acked_at IS NULL",
            )?;
            for id in ids {
                count += statement.execute(params![now, id])?;
            }
        }
        tx.commit()?;
        Ok(count)
    }

    /// Deletes events that ended more than RETENTION_MS ago, delivered or not, and the
    /// browser's sites and sessions of days that old, by their day, not when they came: the
    /// extension sends no day it no longer has raw records for. Returns how many events went.
    pub fn prune(&self, now: i64) -> Result<usize> {
        if let Some(oldest) = feed_day(now - RETENTION_MS) {
            self.conn
                .execute("DELETE FROM activity WHERE day < ?1", [oldest.key])?;
        }
        Ok(self.conn.execute(
            "DELETE FROM events WHERE ended_at < ?1",
            [now - RETENTION_MS],
        )?)
    }

    /// Recorded milliseconds per mode from `since` on, delivered or not.
    pub fn totals_since(&self, since: i64) -> Result<BTreeMap<Mode, i64>> {
        let mut statement = self.conn.prepare_cached(
            "SELECT mode, SUM(ended_at - MAX(started_at, ?1)) FROM events
             WHERE ended_at > ?1 GROUP BY mode",
        )?;
        let rows = statement.query_map([since], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
        })?;
        rows.map(|row| {
            let (mode, ms) = row?;
            Ok((parse(&mode, "mode")?, ms))
        })
        .collect()
    }

    /// Every recorded span that overlaps `from` to `to` (ms), oldest first, with whether the
    /// extension has acknowledged it. The window builds the days the extension hasn't rolled up
    /// from these.
    pub fn events_between(&self, from: i64, to: i64) -> Result<Vec<RecordedSpan>> {
        let mut statement = self.conn.prepare_cached(
            "SELECT id, app_category, mode, started_at, ended_at, acked_at IS NOT NULL,
                bundle_id, app_name
             FROM events WHERE ended_at > ?1 AND started_at < ?2 ORDER BY started_at",
        )?;
        let rows = statement.query_map([from, to], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, i64>(3)?,
                row.get::<_, i64>(4)?,
                row.get::<_, bool>(5)?,
                row.get::<_, Option<String>>(6)?,
                row.get::<_, Option<String>>(7)?,
            ))
        })?;
        rows.map(|row| {
            let (id, category, mode, started_at, ended_at, acked, bundle_id, name) = row?;
            Ok(RecordedSpan {
                event: DesktopAppEvent {
                    event_type: EventType::App,
                    id,
                    app_category: parse(&category, "category")?,
                    mode: parse(&mode, "mode")?,
                    started_at,
                    ended_at,
                    app: None,
                },
                acked,
                app: bundle_id
                    .zip(name)
                    .map(|(bundle_id, name)| App { bundle_id, name }),
            })
        })
        .collect()
    }

    /// Changes each time another connection (the native host) commits, so the app can tell the
    /// window that the browser sent something without being told.
    pub fn data_version(&self) -> Result<i64> {
        Ok(self
            .conn
            .query_row("PRAGMA data_version", [], |row| row.get(0))?)
    }

    /// Deletes everything: the app's spans, what the browser sent, the shared config and queued
    /// notifications, and takes a new store id. Each browser that has connected is told to delete
    /// its copy the next time it does (`hello` answers `wipeRequested`), until it sends `wipe`.
    pub fn wipe_all(&mut self) -> Result<()> {
        let store_id = random_id();
        let tx = self.conn.transaction()?;
        tx.execute_batch(
            "DELETE FROM events; DELETE FROM rollups; DELETE FROM summaries;
             DELETE FROM activity; DELETE FROM browser_config; DELETE FROM notifications;
             DELETE FROM meta WHERE key = 'extension_seen_at';
             INSERT INTO meta (key, value) VALUES ('wipe_generation', '1')
                 ON CONFLICT (key) DO UPDATE SET value = CAST(value AS INTEGER) + 1;",
        )?;
        tx.execute(
            "UPDATE meta SET value = ?1 WHERE key = 'store_id'",
            [&store_id],
        )?;
        tx.commit()?;
        self.store_id = store_id;
        Ok(())
    }

    /// Whether the user deleted everything in the app since `browser` (the id its extension
    /// keeps) last deleted its copy. A browser seen for the first time has nothing from before.
    pub fn wipe_requested(&self, browser: &str) -> Result<bool> {
        let generation = self.wipe_generation()?;
        let key = format!("wiped:{browser}");
        let Some(wiped) = self.meta(&key)? else {
            self.conn.execute(
                "INSERT INTO meta (key, value) VALUES (?1, ?2)",
                params![key, generation.to_string()],
            )?;
            return Ok(false);
        };
        Ok(parse::<i64>(&wiped, "wipe generation")? < generation)
    }

    /// How many times the user deleted everything in the app.
    fn wipe_generation(&self) -> Result<i64> {
        self.meta("wipe_generation")?
            .map_or(Ok(0), |value| parse(&value, "wipe generation"))
    }

    /// Records that the extension said hello, for "Connected" in Settings and first run.
    pub fn extension_seen(&self, now: i64) -> Result<()> {
        self.conn.execute(
            "INSERT OR REPLACE INTO meta (key, value) VALUES ('extension_seen_at', ?1)",
            [now.to_string()],
        )?;
        Ok(())
    }

    /// When the extension last said hello, if ever since the last wipe.
    pub fn extension_seen_at(&self) -> Result<Option<i64>> {
        Ok(self
            .meta("extension_seen_at")?
            .and_then(|at| at.parse().ok()))
    }

    fn meta(&self, key: &str) -> Result<Option<String>> {
        Ok(self
            .conn
            .query_row("SELECT value FROM meta WHERE key = ?1", [key], |row| {
                row.get(0)
            })
            .optional()?)
    }

    /// Everything stored, as JSON for the user's export: spans, the browser's rollups and
    /// summaries, and the shared config. Never more than the store holds.
    pub fn export(&self) -> Result<serde_json::Value> {
        let events: Vec<serde_json::Value> = self
            .events_between(i64::MIN, i64::MAX)?
            .into_iter()
            .map(serde_json::to_value)
            .collect::<serde_json::Result<_>>()?;
        let mut statement = self
            .conn
            .prepare("SELECT day, data FROM summaries ORDER BY day")?;
        let summaries = statement
            .query_map([], |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)))?
            .map(|row| {
                let (day, data) = row?;
                Ok(serde_json::json!({ "day": day, "data": serde_json::from_str::<serde_json::Value>(&data)? }))
            })
            .collect::<Result<Vec<_>>>()?;
        let config = self.browser_config()?.map(
            |(revision, config)| serde_json::json!({ "revision": revision, "config": config }),
        );
        Ok(serde_json::json!({
            "events": events,
            "rollups": self.rollups_between("0000-00-00", "9999-99-99")?,
            "summaries": summaries,
            "activity": self.activity_between("0000-00-00", "9999-99-99")?,
            "browserConfig": config,
        }))
    }
}

/// A span the app recorded, whether the extension has it, and the app in front, when known.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordedSpan {
    #[serde(flatten)]
    pub event: DesktopAppEvent,
    pub acked: bool,
    pub app: Option<App>,
}

impl RecordedSpan {
    /// A span with its app moved out of the event, where serialising would drop it.
    pub fn new(mut event: DesktopAppEvent, acked: bool) -> Self {
        let app = event.app.take();
        Self { event, acked, app }
    }
}

/// One day's rollup for one scope, as the extension computes it. The app keeps `data` as sent
/// (sums and lists only, never raw events).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Rollup {
    pub day: String,
    pub scope: String,
    /// A closed day is frozen: later copies of it are refused.
    pub closed: bool,
    pub data: serde_json::Map<String, serde_json::Value>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryBounds {
    pub first_rollup_day: Option<String>,
    pub first_event_at: Option<i64>,
    pub scopes: Vec<String>,
}

/// What the app tells the extension to enforce: settings, site rules and feature-block
/// switches. The app owns it; the extension applies it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserConfig {
    pub settings: serde_json::Map<String, serde_json::Value>,
    pub site_rules: Vec<serde_json::Value>,
    pub feature_blocks: BTreeMap<String, bool>,
}

/// How a batch of rollups was stored.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Stored {
    pub stored: usize,
    /// Copies of closed days, left unchanged.
    pub frozen: usize,
}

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

pub(crate) fn valid_day(day: &str) -> bool {
    let bytes = day.as_bytes();
    bytes.len() == 10
        && bytes.iter().enumerate().all(|(i, b)| {
            if i == 4 || i == 7 {
                *b == b'-'
            } else {
                b.is_ascii_digit()
            }
        })
}

impl Store {
    /// Upserts rollups keyed by (day, scope). The current day is re-sent as it grows; once a day
    /// is stored closed, it never changes again.
    pub fn put_rollups(&mut self, rollups: &[Rollup], now: i64) -> Result<Stored> {
        if let Some(bad) = rollups
            .iter()
            .find(|r| !valid_day(&r.day) || !SCOPES.contains(&r.scope.as_str()))
        {
            return Err(Error::InvalidRollup(format!("{} / {}", bad.day, bad.scope)));
        }
        let tx = self.conn.transaction()?;
        let mut result = Stored::default();
        {
            let mut statement = tx.prepare_cached(
                "INSERT INTO rollups (day, scope, closed, data, received_at) VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT (day, scope) DO UPDATE SET
                    closed = excluded.closed, data = excluded.data, received_at = excluded.received_at
                 WHERE rollups.closed = 0",
            )?;
            for rollup in rollups {
                let data = serde_json::to_string(&rollup.data)?;
                match statement.execute(params![
                    rollup.day,
                    rollup.scope,
                    rollup.closed,
                    data,
                    now
                ])? {
                    0 => result.frozen += 1,
                    _ => result.stored += 1,
                }
            }
        }
        tx.commit()?;
        Ok(result)
    }

    /// Every stored rollup for a day.
    /// Where history starts: the first day with a rollup, the first app span, and every scope
    /// the extension has sent, for the screens' first-week states and feed switches.
    pub fn history_bounds(&self) -> Result<HistoryBounds> {
        let (first_rollup_day, first_event_at) = self.conn.query_row(
            "SELECT (SELECT MIN(day) FROM rollups), (SELECT MIN(started_at) FROM events)",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?;
        let mut statement = self
            .conn
            .prepare_cached("SELECT DISTINCT scope FROM rollups ORDER BY scope")?;
        let scopes = statement
            .query_map([], |row| row.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        Ok(HistoryBounds {
            first_rollup_day,
            first_event_at,
            scopes,
        })
    }

    pub fn rollups(&self, day: &str) -> Result<Vec<Rollup>> {
        self.rollups_between(day, day)
    }

    /// Queues a notification from the extension for the app to post. The same id again changes
    /// nothing, so a retried request never shows twice.
    pub fn queue_notification(&self, notification: &Notification, now: i64) -> Result<()> {
        self.conn.execute(
            "INSERT OR IGNORE INTO notifications (id, title, body, route, queued_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                notification.id,
                notification.title,
                notification.body,
                notification.route,
                now
            ],
        )?;
        Ok(())
    }

    /// Removes the queued notifications and returns those queued at or after `since`, oldest
    /// first; older ones are dropped.
    pub fn take_notifications(&mut self, since: i64) -> Result<Vec<Notification>> {
        let tx = self.conn.transaction()?;
        let taken = {
            let mut statement = tx.prepare_cached(
                "SELECT id, title, body, route FROM notifications WHERE queued_at >= ?1
                 ORDER BY queued_at, id",
            )?;
            statement
                .query_map([since], |row| {
                    Ok(Notification {
                        id: row.get(0)?,
                        title: row.get(1)?,
                        body: row.get(2)?,
                        route: row.get(3)?,
                    })
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?
        };
        tx.execute("DELETE FROM notifications", [])?;
        tx.commit()?;
        Ok(taken)
    }

    /// Every stored rollup from `from` to `to` (day keys, both included), for the window to merge
    /// with the core: the extension's scopes already trim desktop time the browser covered.
    pub fn rollups_between(&self, from: &str, to: &str) -> Result<Vec<Rollup>> {
        let mut statement = self.conn.prepare_cached(
            "SELECT day, scope, closed, data FROM rollups WHERE day BETWEEN ?1 AND ?2
             ORDER BY day, scope",
        )?;
        let rows = statement.query_map([from, to], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, bool>(2)?,
                row.get::<_, String>(3)?,
            ))
        })?;
        rows.map(|row| {
            let (day, scope, closed, data) = row?;
            Ok(Rollup {
                day,
                scope,
                closed,
                data: serde_json::from_str(&data)?,
            })
        })
        .collect()
    }

    /// Keeps the latest raw-free summary for a day.
    pub fn put_summary(
        &self,
        day: &str,
        data: &serde_json::Map<String, serde_json::Value>,
        now: i64,
    ) -> Result<()> {
        if !valid_day(day) {
            return Err(Error::InvalidRollup(day.to_owned()));
        }
        self.conn.execute(
            "INSERT INTO summaries (day, data, received_at) VALUES (?1, ?2, ?3)
             ON CONFLICT (day) DO UPDATE SET data = excluded.data, received_at = excluded.received_at",
            params![day, serde_json::to_string(data)?, now],
        )?;
        Ok(())
    }

    /// Saves a new browser config and returns its revision, one more than the last.
    pub fn set_browser_config(&self, config: &BrowserConfig) -> Result<i64> {
        Ok(self.conn.query_row(
            "INSERT INTO browser_config (id, revision, config) VALUES (1, 1, ?1)
             ON CONFLICT (id) DO UPDATE SET revision = revision + 1, config = excluded.config
             RETURNING revision",
            [serde_json::to_string(config)?],
            |row| row.get(0),
        )?)
    }

    /// Stores a config the extension edited, last writer wins by revision: it replaces the
    /// stored one only when `revision` is higher, so on a tie the copy stored first stays.
    /// Returns the config that won and its revision.
    pub fn put_browser_config(
        &mut self,
        revision: i64,
        config: &BrowserConfig,
    ) -> Result<(i64, BrowserConfig)> {
        let tx = self.conn.transaction()?;
        tx.execute(
            "INSERT INTO browser_config (id, revision, config) VALUES (1, ?1, ?2)
             ON CONFLICT (id) DO UPDATE SET revision = excluded.revision, config = excluded.config
             WHERE excluded.revision > browser_config.revision",
            params![revision, serde_json::to_string(config)?],
        )?;
        let (revision, text) = tx.query_row(
            "SELECT revision, config FROM browser_config WHERE id = 1",
            [],
            |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
        )?;
        tx.commit()?;
        Ok((revision, serde_json::from_str(&text)?))
    }

    /// Forgets everything the browser sent and the shared config, in one transaction, after the
    /// user deleted everything in the extension, and takes a new store id so no copy of the old
    /// config counts again. The app's own events are its records and stay, and go to the
    /// extension again, since its rollups that held them are gone. A wipe the app asked for is
    /// done for `browser` once its extension sends this.
    pub fn wipe_browser(&mut self, browser: &str) -> Result<()> {
        let store_id = random_id();
        let generation = self.wipe_generation()?;
        let tx = self.conn.transaction()?;
        tx.execute_batch(
            "DELETE FROM rollups; DELETE FROM summaries; DELETE FROM activity;
             DELETE FROM browser_config; UPDATE events SET acked_at = NULL;",
        )?;
        tx.execute(
            "INSERT OR REPLACE INTO meta (key, value) VALUES (?1, ?2)",
            params![format!("wiped:{browser}"), generation.to_string()],
        )?;
        tx.execute(
            "UPDATE meta SET value = ?1 WHERE key = 'store_id'",
            [&store_id],
        )?;
        tx.commit()?;
        self.store_id = store_id;
        Ok(())
    }

    /// Keeps each day's sites and feed sessions as the extension last sent them. A day is
    /// replaced whole, closed or not, so a site the user excluded since goes from here too.
    pub fn put_activity(&mut self, days: &[DayActivity], now: i64) -> Result<usize> {
        for day in days {
            day.validate()?;
        }
        let tx = self.conn.transaction()?;
        {
            let mut statement = tx.prepare_cached(
                "INSERT INTO activity (day, data, received_at) VALUES (?1, ?2, ?3)
                 ON CONFLICT (day) DO UPDATE SET data = excluded.data, received_at = excluded.received_at",
            )?;
            for day in days {
                statement.execute(params![day.day, serde_json::to_string(day)?, now])?;
            }
        }
        tx.commit()?;
        Ok(days.len())
    }

    /// The sites and feed sessions of days `from` to `to` (day keys, both included).
    pub fn activity_between(&self, from: &str, to: &str) -> Result<Vec<DayActivity>> {
        let mut statement = self
            .conn
            .prepare_cached("SELECT data FROM activity WHERE day BETWEEN ?1 AND ?2 ORDER BY day")?;
        let rows = statement.query_map([from, to], |row| row.get::<_, String>(0))?;
        rows.map(|data| Ok(serde_json::from_str(&data?)?)).collect()
    }

    /// The browser config and its revision, if the app has set one.
    pub fn browser_config(&self) -> Result<Option<(i64, BrowserConfig)>> {
        let row = self
            .conn
            .query_row(
                "SELECT revision, config FROM browser_config WHERE id = 1",
                [],
                |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
            )
            .optional()?;
        row.map(|(revision, config)| Ok((revision, serde_json::from_str(&config)?)))
            .transpose()
    }
}

/// A reminder the extension asks the app to show as a native notification.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Notification {
    pub id: String,
    pub title: String,
    pub body: String,
    /// The dashboard view a click opens: `today` or `week`.
    pub route: String,
}

/// 128 random bits as hex, from the standard library's randomly keyed hasher.
fn random_id() -> String {
    use std::hash::{BuildHasher, RandomState};
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_nanos());
    let high = RandomState::new().hash_one(nanos);
    let low = RandomState::new().hash_one((nanos, std::process::id()));
    format!("{high:016x}{low:016x}")
}

fn parse<T: std::str::FromStr>(value: &str, kind: &'static str) -> Result<T> {
    value.parse().map_err(|_| Error::CorruptRow {
        kind,
        value: value.to_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::Category;

    fn event(start: i64, end: i64, mode: Mode) -> DesktopAppEvent {
        DesktopAppEvent::new(Category::Work, mode, start, end).unwrap()
    }

    #[test]
    fn push_is_idempotent_and_pending_is_ordered() {
        let q = Store::open_in_memory().unwrap();
        q.push(&event(2_000, 3_000, Mode::Create)).unwrap();
        q.push(&event(0, 1_000, Mode::Create)).unwrap();
        q.push(&event(0, 1_000, Mode::Create)).unwrap();
        let pending = q.pending(10).unwrap();
        assert_eq!(
            pending.iter().map(|e| e.started_at).collect::<Vec<_>>(),
            vec![0, 2_000]
        );
        assert_eq!(pending[0], event(0, 1_000, Mode::Create));
        assert_eq!(q.pending(1).unwrap().len(), 1);
    }

    #[test]
    fn ack_removes_from_pending_once() {
        let mut q = Store::open_in_memory().unwrap();
        q.push(&event(0, 1_000, Mode::Create)).unwrap();
        q.push(&event(1_000, 2_000, Mode::Create)).unwrap();
        let first = vec![
            event(0, 1_000, Mode::Create).id,
            "desktop-unknown".to_owned(),
        ];
        assert_eq!(q.ack(&first, 5).unwrap(), 1);
        assert_eq!(q.ack(&first, 6).unwrap(), 0);
        assert_eq!(
            q.pending(10).unwrap(),
            vec![event(1_000, 2_000, Mode::Create)]
        );
    }

    #[test]
    fn events_wait_across_a_disconnect_until_acked() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("store.sqlite3");
        let recorder = Store::open(&path).unwrap();
        recorder.push(&event(0, 1_000, Mode::Create)).unwrap();

        // Chrome connects, pulls, then disconnects before acknowledging.
        let pulled = Store::open(&path).unwrap().pending(10).unwrap();
        assert_eq!(pulled.len(), 1);

        // Chrome stays closed while the app keeps recording.
        recorder.push(&event(1_000, 2_000, Mode::DeepRead)).unwrap();

        // On reconnect everything unacknowledged comes again, and an ack clears it.
        let mut host = Store::open(&path).unwrap();
        let again = host.pending(10).unwrap();
        assert_eq!(again.len(), 2);
        let ids: Vec<String> = again.into_iter().map(|e| e.id).collect();
        assert_eq!(host.ack(&ids, 3_000).unwrap(), 2);
        assert!(Store::open(&path).unwrap().pending(10).unwrap().is_empty());
    }

    #[test]
    fn prune_drops_events_past_retention() {
        let mut q = Store::open_in_memory().unwrap();
        let now = RETENTION_MS + 10_000;
        q.push(&event(0, 1_000, Mode::Create)).unwrap();
        q.push(&event(9_000, 11_000, Mode::Create)).unwrap();
        q.push(&event(20_000, 21_000, Mode::Create)).unwrap();
        q.ack(&[event(20_000, 21_000, Mode::Create).id], now)
            .unwrap();
        assert_eq!(q.prune(now).unwrap(), 1);
        assert_eq!(
            q.pending(10).unwrap(),
            vec![event(9_000, 11_000, Mode::Create)]
        );
        assert_eq!(q.totals_since(0).unwrap().get(&Mode::Create), Some(&3_000));
    }

    #[test]
    fn totals_clip_at_since_and_include_acked() {
        let mut q = Store::open_in_memory().unwrap();
        q.push(&event(0, 10_000, Mode::Create)).unwrap();
        q.push(&event(10_000, 12_000, Mode::DeepRead)).unwrap();
        q.ack(&[event(10_000, 12_000, Mode::DeepRead).id], 1)
            .unwrap();
        let totals = q.totals_since(4_000).unwrap();
        assert_eq!(totals.get(&Mode::Create), Some(&6_000));
        assert_eq!(totals.get(&Mode::DeepRead), Some(&2_000));
    }

    fn rollup(day: &str, scope: &str, closed: bool, attended: i64) -> Rollup {
        let data = serde_json::json!({ "attendedMs": attended })
            .as_object()
            .unwrap()
            .clone();
        Rollup {
            day: day.into(),
            scope: scope.into(),
            closed,
            data,
        }
    }

    #[test]
    fn current_day_is_replaced_and_closed_days_are_frozen() {
        let mut q = Store::open_in_memory().unwrap();
        let first = q
            .put_rollups(&[rollup("2026-12-19", "web", false, 10)], 1)
            .unwrap();
        assert_eq!(
            first,
            Stored {
                stored: 1,
                frozen: 0
            }
        );
        q.put_rollups(&[rollup("2026-12-19", "web", false, 20)], 2)
            .unwrap();
        assert_eq!(
            q.rollups("2026-12-19").unwrap(),
            vec![rollup("2026-12-19", "web", false, 20)]
        );
        q.put_rollups(&[rollup("2026-12-19", "web", true, 30)], 3)
            .unwrap();
        let late = q
            .put_rollups(
                &[
                    rollup("2026-12-19", "web", false, 99),
                    rollup("2026-12-19", "youtube", false, 5),
                ],
                4,
            )
            .unwrap();
        assert_eq!(
            late,
            Stored {
                stored: 1,
                frozen: 1
            }
        );
        assert_eq!(
            q.rollups("2026-12-19").unwrap(),
            vec![
                rollup("2026-12-19", "web", true, 30),
                rollup("2026-12-19", "youtube", false, 5)
            ]
        );
    }

    #[test]
    fn bad_days_and_scopes_are_refused_whole() {
        let mut q = Store::open_in_memory().unwrap();
        for bad in [
            rollup("19-12-2026", "web", false, 1),
            rollup("2026-12-19", "myspace", false, 1),
        ] {
            let batch = [rollup("2026-12-18", "web", false, 1), bad];
            assert!(matches!(
                q.put_rollups(&batch, 0),
                Err(Error::InvalidRollup(_))
            ));
        }
        assert!(q.rollups("2026-12-18").unwrap().is_empty());
    }

    #[test]
    fn notifications_queue_once_and_drop_when_stale() {
        let mut store = Store::open_in_memory().unwrap();
        let nudge = |id: &str| Notification {
            id: id.into(),
            title: "Bedtime".into(),
            body: "Feeds after 23:00".into(),
            route: "today".into(),
        };
        store.queue_notification(&nudge("old"), 10).unwrap();
        store.queue_notification(&nudge("a"), 100).unwrap();
        store.queue_notification(&nudge("a"), 200).unwrap();
        assert_eq!(store.take_notifications(50).unwrap(), vec![nudge("a")]);
        assert_eq!(store.take_notifications(0).unwrap(), vec![]);
    }

    #[test]
    fn the_store_id_is_random_and_kept() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("store.sqlite3");
        let id = Store::open(&path).unwrap().store_id().to_owned();
        assert_eq!(id.len(), 32);
        assert_eq!(Store::open(&path).unwrap().store_id(), id);
        assert_ne!(Store::open_in_memory().unwrap().store_id(), id);
    }

    #[test]
    fn rollups_between_includes_both_ends() {
        let mut q = Store::open_in_memory().unwrap();
        let days = ["2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"];
        let batch: Vec<Rollup> = days.iter().map(|d| rollup(d, "web", true, 1)).collect();
        q.put_rollups(&batch, 0).unwrap();
        let got = q.rollups_between("2026-12-18", "2026-12-19").unwrap();
        assert_eq!(got, batch[1..3].to_vec());
    }

    #[test]
    fn an_extension_config_wins_only_with_a_higher_revision() {
        let mut q = Store::open_in_memory().unwrap();
        let config = |domain: &str| BrowserConfig {
            settings: serde_json::Map::new(),
            site_rules: vec![serde_json::json!({ "domain": domain })],
            feature_blocks: BTreeMap::new(),
        };
        // Nothing stored yet: the extension's copy seeds it at its revision.
        assert_eq!(
            q.put_browser_config(1, &config("a.com")).unwrap(),
            (1, config("a.com"))
        );
        // The app edits (revision 2), then the extension sends an edit made on revision 1.
        assert_eq!(q.set_browser_config(&config("app.com")).unwrap(), 2);
        assert_eq!(
            q.put_browser_config(2, &config("ext.com")).unwrap(),
            (2, config("app.com")),
            "a tie keeps the copy stored first"
        );
        assert_eq!(
            q.put_browser_config(3, &config("ext.com")).unwrap(),
            (3, config("ext.com"))
        );
        assert_eq!(q.browser_config().unwrap(), Some((3, config("ext.com"))));
        // The app's next edit builds on the newest revision.
        assert_eq!(q.set_browser_config(&config("b.com")).unwrap(), 4);
    }

    #[test]
    fn events_between_overlap_the_range_and_say_if_acked() {
        let mut q = Store::open_in_memory().unwrap();
        for (start, end) in [(0, 1_000), (1_000, 2_000), (5_000, 6_000)] {
            q.push(&event(start, end, Mode::Create)).unwrap();
        }
        q.ack(&[event(0, 1_000, Mode::Create).id], 9).unwrap();
        let got = q.events_between(500, 5_000).unwrap();
        assert_eq!(
            got.iter()
                .map(|s| (s.event.started_at, s.acked))
                .collect::<Vec<_>>(),
            vec![(0, true), (1_000, false)],
            "a span that ends at the range start or starts at its end is outside"
        );
    }

    #[test]
    fn wipe_all_deletes_everything_until_the_extension_wipes_too() {
        let mut q = Store::open_in_memory().unwrap();
        q.push(&event(0, 1_000, Mode::Create)).unwrap();
        q.put_rollups(&[rollup("2026-12-19", "web", false, 1)], 0)
            .unwrap();
        q.extension_seen(5).unwrap();
        assert_eq!(q.extension_seen_at().unwrap(), Some(5));
        let before = q.store_id().to_owned();
        assert!(!q.wipe_requested("chrome").unwrap());
        assert!(!q.wipe_requested("brave").unwrap());

        q.wipe_all().unwrap();
        assert!(q.events_between(i64::MIN, i64::MAX).unwrap().is_empty());
        assert!(q.rollups("2026-12-19").unwrap().is_empty());
        assert_eq!(q.extension_seen_at().unwrap(), None);
        assert_ne!(q.store_id(), before);
        assert!(q.wipe_requested("chrome").unwrap());

        // Each browser deletes its own copy; one first seen after the wipe has none.
        q.wipe_browser("chrome").unwrap();
        assert!(!q.wipe_requested("chrome").unwrap());
        assert!(q.wipe_requested("brave").unwrap());
        assert!(!q.wipe_requested("arc").unwrap());
        q.wipe_browser("brave").unwrap();
        assert!(!q.wipe_requested("brave").unwrap());

        q.wipe_all().unwrap();
        assert!(q.wipe_requested("chrome").unwrap());
        assert!(q.wipe_requested("arc").unwrap());
    }

    #[test]
    fn history_starts_at_the_first_rollup_or_span() {
        let mut q = Store::open_in_memory().unwrap();
        let empty = q.history_bounds().unwrap();
        assert_eq!(empty.first_rollup_day, None);
        assert_eq!(empty.first_event_at, None);
        q.push(&event(5_000, 6_000, Mode::Create)).unwrap();
        q.push(&event(2_000, 3_000, Mode::Create)).unwrap();
        q.put_rollups(
            &[
                rollup("2026-12-19", "youtube", true, 1),
                rollup("2026-12-18", "web", true, 1),
            ],
            0,
        )
        .unwrap();
        let bounds = q.history_bounds().unwrap();
        assert_eq!(bounds.first_rollup_day.as_deref(), Some("2026-12-18"));
        assert_eq!(bounds.first_event_at, Some(2_000));
        assert_eq!(bounds.scopes, vec!["web", "youtube"]);
    }

    #[test]
    fn a_browser_wipe_sends_the_apps_spans_again() {
        let mut q = Store::open_in_memory().unwrap();
        q.push(&event(0, 1_000, Mode::Create)).unwrap();
        q.ack(&[event(0, 1_000, Mode::Create).id], 5).unwrap();
        assert!(q.pending(10).unwrap().is_empty());
        q.wipe_browser("chrome").unwrap();
        assert_eq!(q.pending(10).unwrap(), vec![event(0, 1_000, Mode::Create)]);
    }

    #[test]
    fn spans_keep_their_app_and_old_rows_stay_category_only() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("store.sqlite3");
        // A store from before apps were kept.
        Connection::open(&path)
            .unwrap()
            .execute_batch(
                "CREATE TABLE events (id TEXT PRIMARY KEY, app_category TEXT NOT NULL,
                    mode TEXT NOT NULL, started_at INTEGER NOT NULL, ended_at INTEGER NOT NULL,
                    acked_at INTEGER);
                 INSERT INTO events VALUES ('desktop-0', 'work', 'create', 0, 1000, NULL);",
            )
            .unwrap();
        let q = Store::open(&path).unwrap();
        let code = App {
            bundle_id: "com.microsoft.VSCode".into(),
            name: "Visual Studio Code".into(),
        };
        let mut with_app = event(1_000, 2_000, Mode::Create);
        with_app.app = Some(code.clone());
        q.push(&with_app).unwrap();
        let spans = q.events_between(0, 9_000).unwrap();
        assert_eq!(spans[0].app, None);
        assert_eq!(spans[1].app, Some(code));
        assert_eq!(spans[1].event.app, None);
        // The app is for the window: the extension's copy has no app.
        assert!(
            !serde_json::to_string(&q.pending(10).unwrap())
                .unwrap()
                .contains("VSCode")
        );
        // Opening again finds the columns there.
        drop(q);
        assert_eq!(
            Store::open(&path)
                .unwrap()
                .events_between(0, 9_000)
                .unwrap()
                .len(),
            2
        );
    }

    #[test]
    fn activity_is_replaced_by_day_pruned_and_wiped() {
        let mut q = Store::open_in_memory().unwrap();
        let day = |day: &str| DayActivity {
            day: day.into(),
            sites: vec![],
            sessions: vec![],
        };
        // 2026-12-20 at noon UTC; every day arrives now, as in a first backfill.
        let now = 1797768000000;
        q.put_activity(&[day("2026-11-10"), day("2026-11-25")], now)
            .unwrap();
        q.put_activity(&[day("2026-12-19"), day("2026-12-19")], now)
            .unwrap();
        assert!(q.put_activity(&[day("today")], 0).is_err());
        q.prune(now).unwrap();
        let days: Vec<String> = q
            .activity_between("0000-00-00", "9999-99-99")
            .unwrap()
            .into_iter()
            .map(|d| d.day)
            .collect();
        assert_eq!(days, ["2026-11-25", "2026-12-19"]);
        assert_eq!(q.export().unwrap()["activity"][1]["day"], "2026-12-19");
        q.wipe_browser("chrome").unwrap();
        assert!(
            q.activity_between("0000-00-00", "9999-99-99")
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn export_holds_spans_rollups_summaries_and_config() {
        let mut q = Store::open_in_memory().unwrap();
        q.push(&event(0, 1_000, Mode::Create)).unwrap();
        q.put_rollups(&[rollup("2026-12-19", "web", true, 1)], 0)
            .unwrap();
        q.put_summary("2026-12-19", &serde_json::Map::new(), 0)
            .unwrap();
        let export = q.export().unwrap();
        assert_eq!(export["events"][0]["id"], "desktop-0");
        assert_eq!(export["rollups"][0]["scope"], "web");
        assert_eq!(export["summaries"][0]["day"], "2026-12-19");
        assert!(export["browserConfig"].is_null());
    }

    #[test]
    fn data_version_moves_when_another_connection_commits() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("store.sqlite3");
        let app = Store::open(&path).unwrap();
        let host = Store::open(&path).unwrap();
        let before = app.data_version().unwrap();
        app.push(&event(0, 1_000, Mode::Create)).unwrap();
        assert_eq!(
            app.data_version().unwrap(),
            before,
            "its own writes don't count"
        );
        host.push(&event(1_000, 2_000, Mode::Create)).unwrap();
        assert_ne!(app.data_version().unwrap(), before);
    }

    #[test]
    fn browser_config_revisions_increase() {
        let q = Store::open_in_memory().unwrap();
        assert!(q.browser_config().unwrap().is_none());
        let config = BrowserConfig {
            settings: serde_json::Map::new(),
            site_rules: vec![serde_json::json!({ "domain": "example.com", "action": "block" })],
            feature_blocks: BTreeMap::from([("instagram.reels".to_owned(), true)]),
        };
        assert_eq!(q.set_browser_config(&config).unwrap(), 1);
        assert_eq!(q.set_browser_config(&config).unwrap(), 2);
        assert_eq!(q.browser_config().unwrap(), Some((2, config)));
    }
}
