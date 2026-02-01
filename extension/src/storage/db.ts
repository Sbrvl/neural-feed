import { openDB } from 'idb';
import type { DBSchema, IDBPDatabase } from 'idb';
import type {
  DailyRollup,
  FeedItem,
  Impression,
  Platform,
  Scope,
  Session,
  Visit,
} from '@neuralfeed/core/domain';
import type { DayKey } from '@neuralfeed/core/time';

export const DB_VERSION = 4;

/** A batch already written, so a resent batch is stored once. Pruned after a day. */
export interface SeenBatch {
  id: string;
  receivedAt: number;
}

interface NeuralFeedDb extends DBSchema {
  /** Raw events: items, impressions, sessions and visits are kept for 30 days. */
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
  /** Time on any site or desktop app category (D33); raw, kept for 30 days. */
  visits: {
    key: string;
    value: Visit;
    indexes: { byDay: DayKey; byDomainDay: [string, DayKey] };
  };
  /** Ids of recently written batches (v3). */
  batches: {
    key: string;
    value: SeenBatch;
    indexes: { byReceivedAt: number };
  };
  /** Rollups, kept for good (D29). */
  daily: {
    key: [DayKey, Scope];
    value: DailyRollup;
    indexes: { byDay: DayKey };
  };
}

export type Database = IDBPDatabase<NeuralFeedDb>;

export function openDatabase(name = 'neuralfeed'): Promise<Database> {
  return openDB<NeuralFeedDb>(name, DB_VERSION, {
    // Each block upgrades one version, so a database at any older version runs the ones it lacks.
    // Version 1 held only the v2 lens stores, which version 4 deletes.
    upgrade(db, oldVersion) {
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
        const visits = db.createObjectStore('visits', { keyPath: 'id' });
        visits.createIndex('byDay', 'day');
        visits.createIndex('byDomainDay', ['domain', 'day']);
        const daily = db.createObjectStore('daily', { keyPath: ['day', 'scope'] });
        daily.createIndex('byDay', 'day');
      }
      if (oldVersion < 3) {
        const batches = db.createObjectStore('batches', { keyPath: 'id' });
        batches.createIndex('byReceivedAt', 'receivedAt');
      }
      if (oldVersion < 4) {
        // The v2 lens went (D30): its recorded results and queued clips are deleted with it.
        const untyped = db as unknown as IDBPDatabase;
        for (const store of ['clips', 'uploads']) {
          if (untyped.objectStoreNames.contains(store)) untyped.deleteObjectStore(store);
        }
      }
    },
  });
}
