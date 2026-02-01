import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { afterEach, describe, expect, it } from 'vitest';
import type { DailyRollup, FeedItem, Impression, Session, Visit } from '@neuralfeed/core/domain';
import { DB_VERSION, openDatabase, type Database } from './db';

const open: Database[] = [];

async function openV2(name: string): Promise<Database> {
  const db = await openDatabase(name);
  open.push(db);
  return db;
}

afterEach(() => {
  for (const db of open.splice(0)) db.close();
});

/** The schema NeuralFeed 2.0 shipped, written without the current code. */
async function createVersion1(name: string): Promise<void> {
  const db = await openDB(name, 1, {
    upgrade(v1) {
      const clips = v1.createObjectStore('clips', { keyPath: 'clipId' });
      clips.createIndex('bySession', 'sessionId');
      clips.createIndex('byRecordedAt', 'recordedAt');
      v1.createObjectStore('uploads', { keyPath: 'clipId' });
    },
  });
  await db.put('clips', {
    clipId: 'clip-1',
    source: 'server',
    sessionId: 'session-1',
    platform: 'tiktok',
    recordedAt: 1_700_000_000_000,
    result: { kept: true },
  });
  await db.put('uploads', { clipId: 'clip-2', target: 'demo', attempts: 1 });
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

describe('database upgrade from version 1 to 2', () => {
  it('keeps every v1 record and index, and adds the NeuralFeed 3 stores', async () => {
    const name = `migrate-${crypto.randomUUID()}`;
    await createVersion1(name);

    const db = await openV2(name);

    expect(db.version).toBe(DB_VERSION);
    expect([...db.objectStoreNames].sort()).toEqual(
      ['batches', 'clips', 'daily', 'impressions', 'items', 'sessions', 'uploads', 'visits'].sort(),
    );
    expect(await db.get('clips', 'clip-1')).toMatchObject({ sessionId: 'session-1' });
    expect(await db.getAllFromIndex('clips', 'bySession', 'session-1')).toHaveLength(1);
    expect(await db.get('uploads', 'clip-2')).toMatchObject({ target: 'demo', attempts: 1 });
  });

  it('creates the same schema on a fresh install', async () => {
    const db = await openV2(`fresh-${crypto.randomUUID()}`);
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
    const db = await openV2(`records-${crypto.randomUUID()}`);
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
