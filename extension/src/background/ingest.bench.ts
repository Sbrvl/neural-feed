import 'fake-indexeddb/auto';
import { test, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { ContentEvent } from '@neuralfeed/core/domain';
import { openDatabase } from '../storage/db';
import { BENCH_OPTIONS, expectWithinBudget } from '../perf-budget';
import { createIngest } from './ingest';

/** 2026-12-19 12:00 UTC. */
const NOW = Date.UTC(2026, 11, 19, 12);

fakeBrowser.reset();
const sender = {
  id: fakeBrowser.runtime.id,
  tab: { id: 1, incognito: false } as Browser.tabs.Tab,
  frameId: 0,
  url: 'https://www.youtube.com/shorts/abc',
};
/** Each attempt gets an empty database, so a retry isn't slowed by the last attempt's records. */
let attempt = 0;
async function freshIngest() {
  const db = await openDatabase(`ingest-bench-${++attempt}`);
  // The stub classifier keeps model load and inference out of the ingest number (spec section 18).
  return createIngest({
    db: Promise.resolve(db),
    classifier: { classify: () => Promise.resolve({ topic: 'technology', model: 'bench' }) },
    categories: { category: () => null },
    rollups: { touched: () => Promise.resolve() },
    attended: { addAttended: () => Promise.resolve() },
    newId: () => crypto.randomUUID(),
    now: () => NOW,
    timeZone: () => 'UTC',
  });
}

let run = 0;
/** A full feed batch: a page event, 24 items with their impressions and one activity event. */
function feedBatch(): { id: string; scope: 'youtube'; sentAt: number; events: ContentEvent[] } {
  run++;
  const t = NOW - 600_000 + run * 100;
  const events: ContentEvent[] = [
    { type: 'page', id: `p${run}`, state: 'feed', surfaceSource: 'suggested', at: t },
  ];
  for (let i = 0; i < 24; i++) {
    const key = `youtube:v${run}-${i}` as const;
    const at = t + i * 2;
    events.push(
      {
        type: 'item',
        key,
        platform: 'youtube',
        format: 'short_video',
        source: 'suggested',
        author: '@maker',
        text: 'A post about chips and boards',
        at,
      },
      {
        type: 'impression',
        id: `i${run}-${i}`,
        itemKey: key,
        source: 'suggested',
        startedAt: at,
        endedAt: at + 1_500,
        attendedMs: 1_500,
        expanded: false,
      },
    );
  }
  events.push({
    type: 'activity',
    id: `a${run}`,
    domain: 'www.youtube.com',
    segments: [{ mode: 'scroll', startedAt: t, endedAt: t + 50 }],
    keystrokeCount: 0,
  });
  return { id: `b${run}`, scope: 'youtube', sentAt: NOW, events };
}

/** Spec section 18: p95 per 50-event batch, with no model load. */
const BUDGET_MS = 20;

test('ingest stores a 50-event feed batch within budget', BENCH_OPTIONS, async ({ bench }) => {
  // Inside the test: the config restores mocks before each one.
  vi.spyOn(fakeBrowser.permissions, 'getAll').mockResolvedValue({
    origins: ['https://www.youtube.com/*'],
  } as never);
  const ingest = await freshIngest();
  const { latency } = await bench('ingest 50-event batch', async () => {
    await ingest(feedBatch(), sender);
    // A fixed count (no minimum time), so every attempt fills the database to the same size.
  }).run({ retainSamples: true, iterations: 200, time: 0 });
  expectWithinBudget('ingest-50-event-batch', latency, { ms: BUDGET_MS, on: 'p95' });
});
