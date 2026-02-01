//! The local queue: closed app spans wait in SQLite until the extension acknowledges them, so
//! the companion keeps recording while Chrome is closed and syncs on reconnect (D43). Rows are
//! kept for RETENTION_MS either way, for the tray's totals; the extension refuses older events.

use std::collections::BTreeMap;
use std::path::Path;
use std::time::Duration;

use rusqlite::{Connection, params};

use crate::model::{DesktopAppEvent, EventType, Mode};
use crate::{Error, Result};

/// Same as RAW_RETENTION_MS in the extension.
pub const RETENTION_MS: i64 = 30 * 86_400_000;

pub struct Queue {
    conn: Connection,
}

impl Queue {
    /// Opens or creates the queue. WAL lets the tray app write while the native host reads.
    pub fn open(path: &Path) -> Result<Self> {
        Self::init(Connection::open(path)?)
    }

    #[cfg(test)]
    pub fn open_in_memory() -> Result<Self> {
        Self::init(Connection::open_in_memory()?)
    }

    fn init(conn: Connection) -> Result<Self> {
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
            CREATE INDEX IF NOT EXISTS events_ended ON events (ended_at);",
        )?;
        Ok(Self { conn })
    }

    /// Adds a closed span. Adding the same id again changes nothing.
    pub fn push(&self, event: &DesktopAppEvent) -> Result<()> {
        let category: &'static str = event.app_category.into();
        let mode: &'static str = event.mode.into();
        self.conn.execute(
            "INSERT OR IGNORE INTO events (id, app_category, mode, started_at, ended_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![event.id, category, mode, event.started_at, event.ended_at],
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

    /// Deletes events that ended more than RETENTION_MS ago, delivered or not.
    pub fn prune(&self, now: i64) -> Result<usize> {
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
        let q = Queue::open_in_memory().unwrap();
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
        let mut q = Queue::open_in_memory().unwrap();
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
        let path = dir.path().join("queue.sqlite3");
        let recorder = Queue::open(&path).unwrap();
        recorder.push(&event(0, 1_000, Mode::Create)).unwrap();

        // Chrome connects, pulls, then disconnects before acknowledging.
        let pulled = Queue::open(&path).unwrap().pending(10).unwrap();
        assert_eq!(pulled.len(), 1);

        // Chrome stays closed while the app keeps recording.
        recorder.push(&event(1_000, 2_000, Mode::DeepRead)).unwrap();

        // On reconnect everything unacknowledged comes again, and an ack clears it.
        let mut host = Queue::open(&path).unwrap();
        let again = host.pending(10).unwrap();
        assert_eq!(again.len(), 2);
        let ids: Vec<String> = again.into_iter().map(|e| e.id).collect();
        assert_eq!(host.ack(&ids, 3_000).unwrap(), 2);
        assert!(Queue::open(&path).unwrap().pending(10).unwrap().is_empty());
    }

    #[test]
    fn prune_drops_events_past_retention() {
        let mut q = Queue::open_in_memory().unwrap();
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
        let mut q = Queue::open_in_memory().unwrap();
        q.push(&event(0, 10_000, Mode::Create)).unwrap();
        q.push(&event(10_000, 12_000, Mode::DeepRead)).unwrap();
        q.ack(&[event(10_000, 12_000, Mode::DeepRead).id], 1)
            .unwrap();
        let totals = q.totals_since(4_000).unwrap();
        assert_eq!(totals.get(&Mode::Create), Some(&6_000));
        assert_eq!(totals.get(&Mode::DeepRead), Some(&2_000));
    }
}
