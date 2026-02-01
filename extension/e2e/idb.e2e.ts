import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

/** The last run's numbers, for CI logs and docs/performance.md; not committed. */
const RESULTS = resolve(import.meta.dirname, '../../perf/results/idb.json');

/**
 * What a heavy day's rollup rebuild reads, timed in Chrome's own IndexedDB: the Node bench runs
 * on fake-indexeddb, which costs far less per record than Chrome does. It records the numbers and
 * doesn't gate them (docs/performance.md says why). The second layout, one record per session
 * holding its impressions, shows what fewer records would save.
 */
test('a heavy day of raw records reads from Chrome IndexedDB @perf', async ({ page }) => {
  await page.route('https://bench.test/', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>bench</title>' }),
  );
  await page.goto('https://bench.test/');
  const measured = await page.evaluate(async () => {
    const DAY = '2026-12-19';
    const START = Date.UTC(2026, 11, 19, 5);
    const PLATFORMS = ['youtube', 'tiktok', 'instagram', 'linkedin', 'x', 'reddit'];
    const open = indexedDB.open('heavy-day', 1);
    // The extension's stores and indexes as storage/db.ts makes them, plus the per-session layout.
    open.onupgradeneeded = () => {
      const db = open.result;
      db.createObjectStore('items', { keyPath: 'key' }).createIndex('byFirstSeen', 'firstSeenAt');
      const impressions = db.createObjectStore('impressions', { keyPath: 'id' });
      impressions.createIndex('byDay', 'day');
      impressions.createIndex('byItem', 'itemKey');
      impressions.createIndex('bySession', 'sessionId');
      impressions.createIndex('byPlatformDay', ['platform', 'day']);
      db.createObjectStore('sessionImpressions', { keyPath: ['day', 'sessionId'] });
    };
    const db = await new Promise<IDBDatabase>((done) => {
      open.onsuccess = () => {
        done(open.result);
      };
    });
    const result = <T>(request: IDBRequest<T>) =>
      new Promise<T>((done) => {
        request.onsuccess = () => {
          done(request.result);
        };
      });

    // The bench's day: 200 sessions of 100 impressions, 12,000 items.
    const write = db.transaction(['items', 'impressions', 'sessionImpressions'], 'readwrite');
    for (let s = 0; s < 200; s++) {
      const platform = PLATFORMS[s % PLATFORMS.length] ?? 'youtube';
      const impressions = [];
      for (let i = 0; i < 100; i++) {
        const n = s * 100 + i;
        const key = `${platform}:item${n % 12_000}`;
        const at = START + n * 2_000;
        if (n < 12_000)
          write.objectStore('items').put({
            key,
            platform,
            format: 'text',
            source: 'suggested',
            author: `h${n % 400}`,
            topic: 'technology',
            firstSeenAt: at,
          });
        const impression = {
          id: `i${n}`,
          itemKey: key,
          sessionId: `s${s}`,
          platform,
          source: 'suggested',
          day: DAY,
          startedAt: at,
          endedAt: at + 1_500,
          attendedMs: 1_500,
          expanded: false,
        };
        write.objectStore('impressions').put(impression);
        impressions.push(impression);
      }
      write.objectStore('sessionImpressions').put({ day: DAY, sessionId: `s${s}`, impressions });
    }
    await new Promise((done) => {
      write.oncomplete = done;
    });

    const median = async (read: () => Promise<unknown[]>) => {
      const times: number[] = [];
      let count = 0;
      for (let run = 0; run < 11; run++) {
        const started = performance.now();
        count = (await read()).length;
        times.push(performance.now() - started);
      }
      times.sort((a, b) => a - b);
      return { medianMs: Math.round((times[5] ?? 0) * 10) / 10, count };
    };
    const day = IDBKeyRange.bound([DAY], [DAY, []]);
    return {
      impressionsByDay: await median(() =>
        result(db.transaction('impressions').objectStore('impressions').index('byDay').getAll(DAY)),
      ),
      itemsByFirstSeen: await median(() =>
        result(
          db
            .transaction('items')
            .objectStore('items')
            .index('byFirstSeen')
            .getAll(IDBKeyRange.bound(START, START + 86_400_000)),
        ),
      ),
      sessionImpressions: await median(() =>
        result(db.transaction('sessionImpressions').objectStore('sessionImpressions').getAll(day)),
      ),
    };
  });

  expect(measured.impressionsByDay.count).toBe(20_000);
  expect(measured.itemsByFirstSeen.count).toBe(12_000);
  expect(measured.sessionImpressions.count).toBe(200);
  mkdirSync(resolve(RESULTS, '..'), { recursive: true });
  writeFileSync(RESULTS, `${JSON.stringify(measured, null, 2)}\n`);
});
