import { storage } from '@wxt-dev/storage';
import type { DailyRollup } from '@neuralfeed/core/domain';
import type { RollupSettings } from '@neuralfeed/core/rollup/build';
import { dayKey, type DayKey } from '@neuralfeed/core/time';
import type { Database } from '../storage/db';
import { rebuildDay } from '../storage/repo';
import { rollupsBuiltAt } from './rollups-built';

export const ROLLUP_ALARM = 'neuralfeed-rollups';
/** A day's rollups are rebuilt at most this often while batches keep arriving. */
export const ROLLUP_THROTTLE_MS = 30_000;

/**
 * Days whose raw records changed since their rollups were built, each with a generation that
 * every change bumps. Kept in local storage, so a restart still rebuilds them.
 */
const dirtyItem = storage.defineItem<Record<string, number>>('local:rollupsDirty', {
  fallback: {},
});

export interface RollupSchedulerDeps {
  db: Promise<Database>;
  /** The time zone and bedtime the rollups are built with. */
  settings(): Promise<RollupSettings>;
  now(): number;
  /** Hears the days whose rollups were just rebuilt, such as for goal nudges. */
  rebuilt?(days: readonly DayKey[]): void;
}

export interface RollupScheduler {
  /**
   * Marks days whose raw records a stored batch changed. Past days (a closed day) and, when
   * `urgent` (the page hid or closed), every day are rebuilt at once; the current day otherwise
   * within ROLLUP_THROTTLE_MS.
   */
  touched(days: readonly DayKey[], urgent: boolean): Promise<void>;
  /** Rebuilds every day still marked; the alarm, the dashboard's refresh and reads call it. */
  flush(): Promise<void>;
  /** A day's rollups, rebuilt first when its raw records changed since. */
  read(day: DayKey): Promise<DailyRollup[]>;
  /** Calls `listener` with each day whose rollups were just rebuilt. */
  onRebuilt(listener: (day: DayKey) => void): void;
}

export function createRollupScheduler(deps: RollupSchedulerDeps): RollupScheduler {
  // Changes to the dirty map run one at a time, and so do rebuilds, each on its own chain.
  let marks: Promise<unknown> = Promise.resolve();
  let builds: Promise<unknown> = Promise.resolve();
  const listeners: ((day: DayKey) => void)[] = [];
  const serial = <T>(chain: 'marks' | 'builds', run: () => Promise<T>): Promise<T> => {
    const next = (chain === 'marks' ? marks : builds).then(run);
    const settled = next.catch(() => undefined);
    if (chain === 'marks') marks = settled;
    else builds = settled;
    return next;
  };

  const rebuild = (only?: readonly DayKey[]) =>
    serial('builds', async () => {
      const dirty = await dirtyItem.getValue();
      const days = (Object.keys(dirty) as DayKey[]).filter(
        (day) => only === undefined || only.includes(day),
      );
      if (days.length === 0) return;
      const [db, settings] = await Promise.all([deps.db, deps.settings()]);
      for (const day of days) {
        await rebuildDay(db, day, settings);
        for (const listener of listeners) listener(day);
        // A batch stored during the rebuild bumped the generation: the day stays marked.
        await serial('marks', async () => {
          const now = await dirtyItem.getValue();
          if (now[day] !== dirty[day]) return;
          await dirtyItem.setValue(
            Object.fromEntries(Object.entries(now).filter(([d]) => d !== day)),
          );
        });
      }
      deps.rebuilt?.(days);
      await rollupsBuiltAt.setValue(deps.now());
    });

  const inBackground = (work: Promise<void>) => {
    work.catch((error: unknown) => {
      console.error('NeuralFeed could not rebuild its daily rollups', error);
    });
  };

  return {
    async touched(days, urgent) {
      if (days.length === 0) return;
      await serial('marks', async () => {
        const dirty = await dirtyItem.getValue();
        await dirtyItem.setValue({
          ...dirty,
          ...Object.fromEntries(days.map((day) => [day, (dirty[day] ?? 0) + 1])),
        });
      });
      const { timeZone } = await deps.settings();
      const today = dayKey(deps.now(), timeZone);
      const now = urgent ? days : days.filter((day) => day < today);
      if (now.length > 0) inBackground(rebuild(now));
      if (now.length < days.length && (await browser.alarms.get(ROLLUP_ALARM)) === undefined)
        await browser.alarms.create(ROLLUP_ALARM, { when: deps.now() + ROLLUP_THROTTLE_MS });
    },
    flush: () => rebuild(),
    async read(day) {
      if ((await dirtyItem.getValue())[day] !== undefined) await rebuild([day]);
      return (await deps.db).getAllFromIndex('daily', 'byDay', day);
    },
    onRebuilt(listener) {
      listeners.push(listener);
    },
  };
}

/** Rebuilds the marked days when the throttle alarm fires. */
export function watchRollupAlarm(scheduler: RollupScheduler): void {
  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name !== ROLLUP_ALARM) return;
    scheduler.flush().catch((error: unknown) => {
      console.error('NeuralFeed could not rebuild its daily rollups', error);
    });
  });
}
