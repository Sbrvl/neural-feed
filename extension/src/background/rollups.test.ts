import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import * as build from '@neuralfeed/core/rollup/build';
import { generateSyntheticData, localInstant } from '@neuralfeed/core/fixtures/synthetic';
import type { DailyRollup } from '@neuralfeed/core/domain';
import type { DayKey } from '@neuralfeed/core/time';
import { openDatabase, type Database } from '../storage/db';
import {
  createRollupScheduler,
  ROLLUP_ALARM,
  ROLLUP_THROTTLE_MS,
  watchRollupAlarm,
} from './rollups';

vi.mock('@neuralfeed/core/rollup/build', async (original) => {
  const actual = await original<typeof build>();
  return { ...actual, buildDailyRollups: vi.fn(actual.buildDailyRollups) };
});

const TZ = 'Europe/Paris';
const DAY: DayKey = '2026-11-16';
const SETTINGS = { timeZone: TZ, bedtimeMinute: 23 * 60 };
/** Noon of DAY, local time. */
const NOW = localInstant(DAY, 12 * 60, TZ);

let db: Database;
const builds = vi.mocked(build.buildDailyRollups);

/**
 * A synthetic day blown up to about 20,000 impressions, written straight to the stores; with
 * `seenBefore`, every item was first seen a week earlier.
 */
async function seedHeavyDay(seenBefore = false) {
  const data = generateSyntheticData({ start: DAY, days: 1, timeZone: TZ });
  const base = data.impressions;
  const impressions = Array.from({ length: 20_000 }, (_, i) => {
    const impression = base[i % base.length];
    if (impression === undefined) throw new Error('the synthetic day has no impressions');
    return { ...impression, id: `imp-${i}` };
  });
  const tx = db.transaction(['items', 'impressions', 'sessions', 'visits'], 'readwrite');
  await Promise.all([
    ...data.items.map((item) =>
      tx
        .objectStore('items')
        .put(seenBefore ? { ...item, firstSeenAt: item.firstSeenAt - 7 * 86_400_000 } : item),
    ),
    ...impressions.map((impression) => tx.objectStore('impressions').put(impression)),
    ...data.sessions.map((session) => tx.objectStore('sessions').put(session)),
    ...data.visits.map((visit) => tx.objectStore('visits').put(visit)),
  ]);
  await tx.done;
}

const byScope = (rollups: DailyRollup[]) =>
  [...rollups].sort((a, b) => a.scope.localeCompare(b.scope));

async function fullRebuild(day: DayKey) {
  const [impressions, sessions, visits, items] = await Promise.all([
    db.getAllFromIndex('impressions', 'byDay', day),
    db.getAllFromIndex('sessions', 'byDay', day),
    db.getAllFromIndex('visits', 'byDay', day),
    db.getAll('items'),
  ]);
  return byScope(
    (await vi.importActual<typeof build>('@neuralfeed/core/rollup/build')).buildDailyRollups(
      day,
      { impressions, sessions, visits, items: new Map(items.map((item) => [item.key, item])) },
      SETTINGS,
    ),
  );
}

beforeEach(async () => {
  fakeBrowser.reset();
  builds.mockClear();
  db = await openDatabase(`rollups-${Math.random()}`);
});

afterEach(() => {
  db.close();
});

const scheduler = () =>
  createRollupScheduler({
    db: Promise.resolve(db),
    settings: () => Promise.resolve(SETTINGS),
    now: () => NOW,
  });

describe('rollup scheduler', () => {
  it('rebuilds a heavy current day at most once per throttle window, matching a full rebuild', async () => {
    await seedHeavyDay();
    const rollups = scheduler();
    for (let i = 0; i < 50; i++) await rollups.touched([DAY], false);
    expect(builds).not.toHaveBeenCalled();
    const alarm = await fakeBrowser.alarms.get(ROLLUP_ALARM);
    expect(alarm?.scheduledTime).toBe(NOW + ROLLUP_THROTTLE_MS);

    watchRollupAlarm(rollups);
    await fakeBrowser.alarms.onAlarm.trigger({
      name: ROLLUP_ALARM,
      scheduledTime: NOW,
    } as Browser.alarms.Alarm);
    await vi.waitFor(() => {
      expect(builds).toHaveBeenCalledOnce();
    });
    const expected = await fullRebuild(DAY);
    expect(expected.length).toBeGreaterThan(0);
    await vi.waitFor(async () => {
      expect(byScope(await rollups.read(DAY))).toEqual(expected);
    });
    // Clean now: reading again rebuilds nothing.
    await rollups.read(DAY);
    expect(builds).toHaveBeenCalledOnce();
  });

  it('rebuilds at once for a page that hid or closed, and for a closed day', async () => {
    await seedHeavyDay();
    const rollups = scheduler();
    await rollups.touched([DAY], true);
    await vi.waitFor(() => {
      expect(builds).toHaveBeenCalledOnce();
    });
    await rollups.touched(['2026-11-15'], false);
    await vi.waitFor(() => {
      expect(builds).toHaveBeenCalledTimes(2);
    });
    expect(await fakeBrowser.alarms.get(ROLLUP_ALARM)).toBeUndefined();
  });

  it('reports the days it rebuilt', async () => {
    await seedHeavyDay();
    const rebuilt = vi.fn();
    const rollups = createRollupScheduler({
      db: Promise.resolve(db),
      settings: () => Promise.resolve(SETTINGS),
      now: () => NOW,
      rebuilt,
    });
    await rollups.touched([DAY], true);
    await vi.waitFor(() => {
      expect(rebuilt).toHaveBeenCalledWith([DAY]);
    });
  });

  it('rebuilds a dirty day when it is read, and nothing when no day is dirty', async () => {
    await seedHeavyDay();
    const rollups = scheduler();
    await rollups.flush();
    expect(builds).not.toHaveBeenCalled();
    await rollups.touched([DAY], false);
    expect(byScope(await rollups.read(DAY))).toEqual(await fullRebuild(DAY));
    expect(builds).toHaveBeenCalledOnce();
  });

  it('finds items first seen on an earlier day', async () => {
    await seedHeavyDay(true);
    const rollups = scheduler();
    await rollups.touched([DAY], false);
    const expected = await fullRebuild(DAY);
    expect(expected.some((rollup) => Object.keys(rollup.creatorMs).length > 0)).toBe(true);
    expect(byScope(await rollups.read(DAY))).toEqual(expected);
  });

  it('keeps the items between rebuilds of a day, yet sees items stored since', async () => {
    await seedHeavyDay();
    const [late] = await db.getAll('items', undefined, 1);
    if (late === undefined) throw new Error('the synthetic day has no items');
    await db.delete('items', late.key);
    const rollups = scheduler();
    await rollups.touched([DAY], false);
    expect(byScope(await rollups.read(DAY))).toEqual(await fullRebuild(DAY));

    // Its item event came in a later batch, with a new item and impression.
    const [impression] = await db.getAllFromIndex('impressions', 'byDay', DAY, 1);
    if (impression === undefined) throw new Error('the synthetic day has no impressions');
    const fresh = { ...late, key: `${late.platform}:fresh` as const, topic: 'music' as const };
    await db.put('items', late);
    await db.put('items', fresh);
    await db.put('impressions', { ...impression, id: 'imp-fresh', itemKey: fresh.key });
    await rollups.touched([DAY], false);
    const expected = await fullRebuild(DAY);
    expect(byScope(await rollups.read(DAY))).toEqual(expected);
    expect(builds).toHaveBeenCalledTimes(2);
  });

  it('logs a rebuild that failed, and keeps the day marked', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    builds.mockImplementationOnce(() => {
      throw new Error('bad record');
    });
    const rollups = scheduler();
    await rollups.touched([DAY], true);
    await vi.waitFor(() => {
      expect(error).toHaveBeenCalledWith(
        'NeuralFeed could not rebuild its daily rollups',
        expect.any(Error),
      );
    });
    await rollups.flush();
    expect(builds).toHaveBeenCalledTimes(2);
  });
});
