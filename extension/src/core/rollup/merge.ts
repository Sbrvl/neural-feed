import {
  CREATOR_LIMIT,
  DWELL_BUCKET_EDGES_MS,
  MODES,
  SCORING_VERSION,
  SOURCES,
  type DailyRollup,
  type Scope,
} from '../domain';
import type { DayKey } from '../time';

/** A rollup's additive fields without its key. Totals over any days and scopes have this shape. */
export type RollupTotals = Omit<DailyRollup, 'day' | 'scope' | 'scoringVersion'>;

const zeros = (length: number): number[] => Array.from({ length }, () => 0);

function zeroRecord<K extends string>(keys: readonly K[]): Record<K, number> {
  return Object.fromEntries(keys.map((key) => [key, 0])) as Record<K, number>;
}

export function emptyTotals(): RollupTotals {
  return {
    attendedMs: 0,
    impressions: 0,
    dwellHistogram: zeros(DWELL_BUCKET_EDGES_MS.length),
    msBySource: zeroRecord(SOURCES),
    msByTopic: {},
    msByFormat: {},
    msByHour: zeros(24),
    creatorMs: {},
    sessionMs: [],
    quickSkips: 0,
    afterBedtimeMs: 0,
    msByMode: zeroRecord(MODES),
    msByCategory: {},
    switches: 0,
    focusBlocks: [],
  };
}

export function emptyRollup(day: DayKey, scope: Scope): DailyRollup {
  return { day, scope, scoringVersion: SCORING_VERSION, ...emptyTotals() };
}

/** Adds two records key by key. Keys whose sum is zero are left out, so equal totals compare equal. */
function addPartial<K extends string>(
  a: Partial<Record<K, number>>,
  b: Partial<Record<K, number>>,
): Partial<Record<K, number>> {
  const sum: Partial<Record<K, number>> = {};
  for (const part of [a, b])
    for (const [key, ms] of Object.entries(part) as [K, number][]) {
      const total = (sum[key] ?? 0) + ms;
      if (total > 0) sum[key] = total;
    }
  return sum;
}

function addFull<K extends string>(
  keys: readonly K[],
  a: Record<K, number>,
  b: Record<K, number>,
): Record<K, number> {
  return Object.fromEntries(keys.map((key) => [key, a[key] + b[key]])) as Record<K, number>;
}

const addArrays = (a: readonly number[], b: readonly number[]) =>
  a.map((value, index) => value + (b[index] ?? 0));

/** Longest first, so concatenation in either order gives the same array. */
const mergeDescending = (a: readonly number[], b: readonly number[]) =>
  [...a, ...b].sort((x, y) => y - x);

/**
 * Keeps the CREATOR_LIMIT creators with the most time (ties by key), and drops zero entries.
 * The cap is why merging is exactly associative only while the creators involved fit under it.
 */
export function capCreators(
  creators: Readonly<Partial<Record<string, number>>>,
): Record<string, number> {
  const entries = Object.entries(creators).flatMap(([key, ms]) =>
    ms !== undefined && ms > 0 ? [[key, ms] as const] : [],
  );
  if (entries.length > CREATOR_LIMIT)
    entries.sort(([keyA, a], [keyB, b]) => b - a || (keyA < keyB ? -1 : 1));
  return Object.fromEntries(entries.slice(0, CREATOR_LIMIT));
}

/** Adds every field of two totals. Commutative, and associative up to the creator cap. */
export function mergeTotals(a: RollupTotals, b: RollupTotals): RollupTotals {
  return {
    attendedMs: a.attendedMs + b.attendedMs,
    impressions: a.impressions + b.impressions,
    dwellHistogram: addArrays(a.dwellHistogram, b.dwellHistogram),
    msBySource: addFull(SOURCES, a.msBySource, b.msBySource),
    msByTopic: addPartial(a.msByTopic, b.msByTopic),
    msByFormat: addPartial(a.msByFormat, b.msByFormat),
    msByHour: addArrays(a.msByHour, b.msByHour),
    creatorMs: capCreators(addPartial(a.creatorMs, b.creatorMs)),
    sessionMs: mergeDescending(a.sessionMs, b.sessionMs),
    quickSkips: a.quickSkips + b.quickSkips,
    afterBedtimeMs: a.afterBedtimeMs + b.afterBedtimeMs,
    msByMode: addFull(MODES, a.msByMode, b.msByMode),
    msByCategory: addPartial(a.msByCategory, b.msByCategory),
    switches: a.switches + b.switches,
    focusBlocks: mergeDescending(a.focusBlocks, b.focusBlocks),
  };
}

/**
 * Merges two rollups for the same day and scope, at the same scoring version. Exact for every
 * field but `switches` and `focusBlocks`, which depend on order across the two halves; rebuild a
 * day from raw events when they matter.
 */
export function mergeRollups(a: DailyRollup, b: DailyRollup): DailyRollup {
  if (a.day !== b.day || a.scope !== b.scope)
    throw new RangeError(`Cannot merge ${a.day}/${a.scope} with ${b.day}/${b.scope}`);
  if (a.scoringVersion !== b.scoringVersion)
    throw new RangeError(`Cannot merge scoring ${a.scoringVersion} with ${b.scoringVersion}`);
  return {
    day: a.day,
    scope: a.scope,
    scoringVersion: a.scoringVersion,
    ...mergeTotals(a, b),
  };
}

/** The totals of any rollups: several days, several scopes or both. */
export function sumRollups(rollups: readonly DailyRollup[]): RollupTotals {
  return rollups.reduce<RollupTotals>(mergeTotals, emptyTotals());
}
