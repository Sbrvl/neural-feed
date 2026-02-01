import 'fake-indexeddb/auto';
import { test } from 'vitest';
import type { FeedItem, Impression, Session, Visit } from '@neuralfeed/core/domain';
import { dayStart } from '@neuralfeed/core/time';
import { BENCH_OPTIONS, expectWithinBudget } from '../perf-budget';
import { openDatabase } from './db';
import { rebuildDay } from './repo';

/** Spec section 18: a heavy day of 20k impressions rebuilds in at most 150 ms (no percentile named). */
const BUDGET_MS = 150;
const IMPRESSIONS = 20_000;
const DAY = '2026-12-19';
const SETTINGS = { timeZone: 'UTC', bedtimeMinute: 1_380 };
const PLATFORMS = ['youtube', 'tiktok', 'instagram', 'linkedin', 'x', 'reddit'] as const;
const FORMATS = ['short_video', 'long_video', 'text', 'image'] as const;
const SOURCES = ['followed', 'suggested', 'sponsored', 'searched'] as const;

const start = dayStart(DAY, SETTINGS.timeZone) + 3_600_000;
const db = await openDatabase('rollup-bench');
const items: FeedItem[] = [];
const impressions: Impression[] = [];
const sessions: Session[] = [];
const visits: Visit[] = [];
// 200 sessions of 100 impressions each, two seconds apart, with one visit per session.
for (let s = 0; s < IMPRESSIONS / 100; s++) {
  const platform = PLATFORMS[s % PLATFORMS.length] ?? 'youtube';
  const startedAt = start + s * 240_000;
  const sessionId = `s${s}`;
  for (let i = 0; i < 100; i++) {
    const n = s * 100 + i;
    const key = `${platform}:item${n % 12_000}` as const;
    const at = startedAt + i * 2_000;
    if (n < 12_000)
      items.push({
        key,
        platform,
        format: FORMATS[n % FORMATS.length] ?? 'text',
        source: SOURCES[n % SOURCES.length] ?? 'suggested',
        author: `h${(n % 400).toString(16).padStart(14, '0')}`,
        topic: 'technology',
        firstSeenAt: at,
      });
    impressions.push({
      id: `i${n}`,
      itemKey: key,
      sessionId,
      platform,
      source: SOURCES[n % SOURCES.length] ?? 'suggested',
      day: DAY,
      startedAt: at,
      endedAt: at + 1_500,
      attendedMs: 1_500,
      expanded: n % 9 === 0,
    });
  }
  const endedAt = startedAt + 200_000;
  sessions.push({
    id: sessionId,
    platform,
    day: DAY,
    startedAt,
    endedAt,
    attendedMs: 200_000,
    impressions: 100,
    fastPasses: 20,
  });
  visits.push({
    id: `v${s}`,
    domain: `${platform === 'x' ? 'x' : platform}.com`,
    category: 'social',
    day: DAY,
    startedAt,
    endedAt,
    segments: [{ mode: 'scroll', startedAt, endedAt }],
    source: 'browser',
  });
}
const tx = db.transaction(['items', 'impressions', 'sessions', 'visits'], 'readwrite');
await Promise.all([
  ...items.map((item) => tx.objectStore('items').put(item)),
  ...impressions.map((impression) => tx.objectStore('impressions').put(impression)),
  ...sessions.map((session) => tx.objectStore('sessions').put(session)),
  ...visits.map((visit) => tx.objectStore('visits').put(visit)),
  tx.done,
]);

/** Separate connections, so each cold rebuild starts without the items an earlier one kept. */
const connections = await Promise.all(
  Array.from({ length: 64 }, () => openDatabase('rollup-bench')),
);
let next = 0;

test('a 20k-impression day rebuilds within budget', BENCH_OPTIONS, async ({ bench }) => {
  const { latency } = await bench('rebuild a 20k-impression day', async () => {
    await rebuildDay(connections[next++ % connections.length] ?? db, DAY, SETTINGS);
  }).run({ retainSamples: true, iterations: 20 });
  expectWithinBudget('rollup-rebuild-20k-day', latency, { ms: BUDGET_MS, on: 'median' });
});

// The current day is rebuilt every ROLLUP_THROTTLE_MS while the user scrolls.
test('the same day rebuilds again within budget', BENCH_OPTIONS, async ({ bench }) => {
  const { latency } = await bench('rebuild the same 20k-impression day again', async () => {
    await rebuildDay(db, DAY, SETTINGS);
  }).run({ retainSamples: true, iterations: 20 });
  expectWithinBudget('rollup-rebuild-20k-day-again', latency, { ms: BUDGET_MS, on: 'median' });
});
