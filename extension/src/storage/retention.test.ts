import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import type { DailyRollup, FeedItem, Impression, Session, Visit } from '@neuralfeed/core/domain';
import { addDays, dayKey, type DayKey } from '@neuralfeed/core/time';
import { openDatabase, type Database } from './db';
import { deleteExpiredRawEvents, RAW_RETENTION_DAYS } from './retention';

const TZ = 'UTC';
const NOW = Date.UTC(2026, 11, 19, 12);
const DAY = 86_400_000;
const today = dayKey(NOW, TZ);

let db: Database | undefined;
afterEach(() => {
  db?.close();
});

const item = (key: FeedItem['key'], firstSeenAt: number): FeedItem => ({
  key,
  platform: 'youtube',
  format: 'short_video',
  source: 'suggested',
  topic: 'unclassified',
  firstSeenAt,
});
const impression = (id: string, itemKey: FeedItem['key'], day: DayKey, at: number): Impression => ({
  id,
  itemKey,
  sessionId: `s-${id}`,
  platform: 'youtube',
  source: 'suggested',
  day,
  startedAt: at,
  endedAt: at + 2_000,
  attendedMs: 2_000,
  expanded: false,
});
const session = (id: string, day: DayKey, at: number): Session => ({
  id,
  platform: 'youtube',
  day,
  startedAt: at,
  endedAt: at,
  attendedMs: 0,
  impressions: 0,
  fastPasses: 0,
});
const visit = (id: string, day: DayKey, at: number): Visit => ({
  id,
  domain: 'example.com',
  category: 'other',
  day,
  startedAt: at,
  endedAt: at + 1_000,
  segments: [{ mode: 'other', startedAt: at, endedAt: at + 1_000 }],
  source: 'browser',
});
const rollup = (day: DayKey): DailyRollup => ({
  day,
  scope: 'web',
  scoringVersion: '3.0.0',
  attendedMs: 0,
  impressions: 0,
  itemsSeen: 0,
  dwellHistogram: Array<number>(11).fill(0),
  msBySource: { followed: 0, suggested: 0, sponsored: 0, searched: 0, unknown: 0 },
  msByTopic: {},
  msByFormat: {},
  msByHour: Array<number>(24).fill(0),
  creatorMs: {},
  sessionMs: [],
  quickSkips: 0,
  afterBedtimeMs: 0,
  msByMode: { create: 0, deep_read: 0, learn: 0, scroll: 0, watch: 0, communicate: 0, other: 0 },
  msByCategory: {},
  switches: 0,
  focusBlocks: [],
});

describe('deleteExpiredRawEvents', () => {
  it('deletes only raw events older than the retention window, and keeps rollups', async () => {
    db = await openDatabase('retention');
    const oldDay = addDays(today, -RAW_RETENTION_DAYS - 1);
    const edgeDay = addDays(today, -RAW_RETENTION_DAYS);
    const old = NOW - (RAW_RETENTION_DAYS + 1) * DAY;
    await db.put('items', item('youtube:old', old));
    await db.put('items', item('youtube:still-seen', old));
    await db.put('items', item('youtube:new', NOW));
    await db.put('impressions', impression('i-old', 'youtube:old', oldDay, old));
    await db.put(
      'impressions',
      impression('i-edge', 'youtube:still-seen', edgeDay, NOW - RAW_RETENTION_DAYS * DAY),
    );
    await db.put('sessions', session('s-old', oldDay, old));
    await db.put('sessions', session('s-new', today, NOW));
    await db.put('visits', visit('v-old', oldDay, old));
    await db.put('visits', visit('v-new', today, NOW));
    await db.put('daily', rollup(oldDay));

    await expect(deleteExpiredRawEvents(db, NOW, TZ)).resolves.toBe(4);

    expect(await db.getAllKeys('items')).toEqual(['youtube:new', 'youtube:still-seen']);
    expect(await db.getAllKeys('impressions')).toEqual(['i-edge']);
    expect(await db.getAllKeys('sessions')).toEqual(['s-new']);
    expect(await db.getAllKeys('visits')).toEqual(['v-new']);
    expect(await db.count('daily')).toBe(1);
  });
});
