import 'fake-indexeddb/auto';
import { openDB, type IDBPDatabase } from 'idb';
import { afterEach, describe, expect, it } from 'vitest';
import type { DailyRollup, FeedItem, Impression, Session, Visit } from '@neuralfeed/core/domain';
import { DB_VERSION, openDatabase, type Database } from './db';

const open: Database[] = [];

async function openCurrent(name: string): Promise<Database> {
  const db = await openDatabase(name);
  open.push(db);
  return db;
}

afterEach(() => {
  for (const db of open.splice(0)) db.close();
});

const V3_STORES = ['batches', 'daily', 'impressions', 'items', 'sessions', 'visits'];

/**
 * An older schema written without the current code: the v2 lens stores (version 1) with a
 * recorded result and a queued clip, plus at version 3 the NeuralFeed 3 stores (indexes left
 * out, version 4 does not touch them).
 */
async function createOld(
  name: string,
  version: 1 | 3,
  records: (db: IDBPDatabase) => Promise<void>,
) {
  const db = await openDB(name, version, {
    upgrade(old) {
      const clips = old.createObjectStore('clips', { keyPath: 'clipId' });
      clips.createIndex('bySession', 'sessionId');
      clips.createIndex('byRecordedAt', 'recordedAt');
      old.createObjectStore('uploads', { keyPath: 'clipId' });
      if (version === 1) return;
      old.createObjectStore('items', { keyPath: 'key' });
      old.createObjectStore('impressions', { keyPath: 'id' });
      old.createObjectStore('sessions', { keyPath: 'id' });
      old.createObjectStore('visits', { keyPath: 'id' });
      old.createObjectStore('daily', { keyPath: ['day', 'scope'] });
      old.createObjectStore('batches', { keyPath: 'id' });
    },
  });
  await db.put('clips', { clipId: 'clip-1', sessionId: 'session-1', recordedAt: 1 });
  await db.put('uploads', { clipId: 'clip-2', target: 'demo', attempts: 1 });
  await records(db);
  db.close();
}

const item: FeedItem = {
  key: 'reddit:t3_abc',
  platform: 'reddit',
  format: 'link',
  source: 'suggested',
  topic: 'science',
  firstSeenAt: 1_700_000_000_000,
};

const impression: Impression = {
  id: 'imp-1',
  itemKey: 'reddit:t3_abc',
  sessionId: 'session-1',
  platform: 'reddit',
  source: 'suggested',
  day: '2026-12-19',
  startedAt: 1_700_000_000_000,
  endedAt: 1_700_000_004_000,
  attendedMs: 4_000,
  expanded: false,
};

const session: Session = {
  id: 'session-1',
  platform: 'reddit',
  day: '2026-12-19',
  startedAt: 1_700_000_000_000,
  endedAt: 1_700_000_004_000,
  attendedMs: 4_000,
  impressions: 1,
  fastPasses: 0,
};

const rollup = (scope: DailyRollup['scope']): DailyRollup => ({
  day: '2026-12-19',
  scope,
  scoringVersion: '3.0.0',
  attendedMs: 4_000,
  impressions: 1,
  itemsSeen: 1,
  dwellHistogram: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0],
  msBySource: { followed: 0, suggested: 4_000, sponsored: 0, searched: 0, unknown: 0 },
  msByTopic: { science: 4_000 },
  msByFormat: { link: 4_000 },
  msByHour: Array.from({ length: 24 }, () => 0),
  creatorMs: {},
  sessionMs: [4_000],
  quickSkips: 0,
  afterBedtimeMs: 0,
  msByMode: {
    create: 0,
    deep_read: 0,
    learn: 0,
    scroll: 4_000,
    watch: 0,
    communicate: 0,
    other: 0,
  },
  msByCategory: { social: 4_000 },
  switches: 1,
  focusBlocks: [],
});

const visit: Visit = {
  id: 'visit-1',
  domain: 'example.com',
  category: 'reference',
  day: '2026-12-19',
  startedAt: 1_700_000_000_000,
  endedAt: 1_700_000_060_000,
  segments: [{ mode: 'learn', startedAt: 1_700_000_000_000, endedAt: 1_700_000_060_000 }],
  source: 'browser',
};

describe('database upgrades', () => {
  it('deletes the v2 lens stores from a version 1 database and adds the NeuralFeed 3 stores', async () => {
    const name = `v1-${crypto.randomUUID()}`;
    await createOld(name, 1, () => Promise.resolve());

    const db = await openCurrent(name);

    expect(db.version).toBe(DB_VERSION);
    expect([...db.objectStoreNames].sort()).toEqual(V3_STORES);
  });

  it('deletes the v2 lens stores from a version 3 database and keeps NeuralFeed 3 data', async () => {
    const name = `v3-${crypto.randomUUID()}`;
    await createOld(name, 3, async (old) => {
      await old.put('items', item);
      await old.put('visits', visit);
      await old.put('daily', rollup('web'));
    });

    const db = await openCurrent(name);

    expect(db.version).toBe(DB_VERSION);
    expect([...db.objectStoreNames].sort()).toEqual(V3_STORES);
    expect(await db.get('items', item.key)).toEqual(item);
    expect(await db.get('visits', visit.id)).toEqual(visit);
    expect(await db.get('daily', ['2026-12-19', 'web'])).toEqual(rollup('web'));
  });

  it('creates the NeuralFeed 3 schema, without lens stores, on a fresh install', async () => {
    const db = await openCurrent(`fresh-${crypto.randomUUID()}`);
    expect([...db.objectStoreNames].sort()).toEqual(V3_STORES);
    const tx = db.transaction(['items', 'impressions', 'sessions', 'visits', 'daily']);
    expect([...tx.objectStore('items').indexNames].sort()).toEqual(['byFirstSeen', 'byTopic']);
    expect([...tx.objectStore('impressions').indexNames].sort()).toEqual([
      'byDay',
      'byItem',
      'byPlatformDay',
      'bySession',
    ]);
    expect([...tx.objectStore('sessions').indexNames].sort()).toEqual(['byDay', 'byStartedAt']);
    expect([...tx.objectStore('visits').indexNames].sort()).toEqual(['byDay', 'byDomainDay']);
    expect([...tx.objectStore('daily').indexNames]).toEqual(['byDay']);
    await tx.done;
  });

  it('stores and queries NeuralFeed 3 records by their indexes', async () => {
    const db = await openCurrent(`records-${crypto.randomUUID()}`);
    await db.put('items', item);
    await db.put('impressions', impression);
    await db.put('sessions', session);
    await db.put('daily', rollup('reddit'));
    await db.put('daily', rollup('web'));
    await db.put('visits', visit);

    expect(await db.getAllFromIndex('items', 'byTopic', 'science')).toEqual([item]);
    expect(
      await db.getAllFromIndex('impressions', 'byPlatformDay', ['reddit', '2026-12-19']),
    ).toEqual([impression]);
    expect(await db.getAllFromIndex('impressions', 'bySession', 'session-1')).toHaveLength(1);
    expect(await db.getAllFromIndex('sessions', 'byDay', '2026-12-19')).toEqual([session]);
    expect(await db.get('daily', ['2026-12-19', 'web'])).toMatchObject({ scope: 'web' });
    expect(
      await db.getAllFromIndex('visits', 'byDomainDay', ['example.com', '2026-12-19']),
    ).toEqual([visit]);
    expect(await db.getAllFromIndex('daily', 'byDay', '2026-12-19')).toHaveLength(2);
  });
});
