import { openDB } from 'idb';
import type { DBSchema, IDBPDatabase } from 'idb';
import type { Platform as ClipPlatform } from '../adapters';
import type { AnalysisResult } from '../api/schema';
import type { DailyRollup, FeedItem, Impression, Platform, Session } from '../core/domain';
import type { DayKey } from '../core/time';

/** Where a result came from. "Your usual" only compares results from the same source. */
export type ResultSource = 'demo' | 'server';

export interface StoredClip {
  clipId: string;
  source: ResultSource;
  sessionId: string;
  platform: ClipPlatform;
  recordedAt: number;
  result: AnalysisResult;
}

export interface PendingUpload {
  /** Where the user agreed to send this clip: 'demo' or the server URL. */
  target: string;
  clipId: string;
  sessionId: string;
  platform: ClipPlatform;
  recordedAt: number;
  video: Blob;
  attempts: number;
  notBefore: number;
  /** When the clip entered the queue; missing on clips queued by older versions. */
  queuedAt?: number;
}

export const DB_VERSION = 2;

interface NeuralFeedDb extends DBSchema {
  /** v2 lens results; removed with the lens. */
  clips: {
    key: string;
    value: StoredClip;
    indexes: { bySession: string; byRecordedAt: number };
  };
  /** v2 lens upload queue; removed with the lens. */
  uploads: { key: string; value: PendingUpload };
  /** Raw events: items, impressions and sessions are kept for 30 days. */
  items: {
    key: FeedItem['key'];
    value: FeedItem;
    indexes: { byTopic: FeedItem['topic']; byFirstSeen: number };
  };
  impressions: {
    key: string;
    value: Impression;
    indexes: {
      byDay: DayKey;
      byItem: Impression['itemKey'];
      bySession: string;
      byPlatformDay: [Platform, DayKey];
    };
  };
  sessions: {
    key: string;
    value: Session;
    indexes: { byDay: DayKey; byStartedAt: number };
  };
  /** Rollups, kept for good (D29). */
  daily: {
    key: [DayKey, Platform];
    value: DailyRollup;
    indexes: { byDay: DayKey };
  };
}

export type Database = IDBPDatabase<NeuralFeedDb>;

export function openDatabase(name = 'neuralfeed'): Promise<Database> {
  return openDB<NeuralFeedDb>(name, DB_VERSION, {
    // Each block upgrades one version, so a database at any older version runs the ones it lacks.
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        const clips = db.createObjectStore('clips', { keyPath: 'clipId' });
        clips.createIndex('bySession', 'sessionId');
        clips.createIndex('byRecordedAt', 'recordedAt');
        db.createObjectStore('uploads', { keyPath: 'clipId' });
      }
      if (oldVersion < 2) {
        const items = db.createObjectStore('items', { keyPath: 'key' });
        items.createIndex('byTopic', 'topic');
        items.createIndex('byFirstSeen', 'firstSeenAt');
        const impressions = db.createObjectStore('impressions', { keyPath: 'id' });
        impressions.createIndex('byDay', 'day');
        impressions.createIndex('byItem', 'itemKey');
        impressions.createIndex('bySession', 'sessionId');
        impressions.createIndex('byPlatformDay', ['platform', 'day']);
        const sessions = db.createObjectStore('sessions', { keyPath: 'id' });
        sessions.createIndex('byDay', 'day');
        sessions.createIndex('byStartedAt', 'startedAt');
        const daily = db.createObjectStore('daily', { keyPath: ['day', 'platform'] });
        daily.createIndex('byDay', 'day');
      }
    },
  });
}
