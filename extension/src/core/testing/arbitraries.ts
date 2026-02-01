import * as fc from 'fast-check';
import {
  CATEGORIES,
  DWELL_BUCKET_EDGES_MS,
  FOCUS_BLOCK_MS,
  FORMATS,
  MODES,
  SCORING_VERSION,
  SOURCES,
  TopicIdSchema,
  type DailyRollup,
  type Scope,
} from '../domain';
import type { RollupTotals } from '../rollup/merge';
import type { DayKey } from '../time';

/** Shared fast-check generators for core tests. */
const ms = fc.integer({ min: 0, max: 50_000_000 });
const positiveMs = fc.integer({ min: 1, max: 50_000_000 });
const count = fc.integer({ min: 0, max: 5_000 });
const descending = (values: number[]) => [...values].sort((a, b) => b - a);

function fullRecord<K extends string>(keys: readonly K[]): fc.Arbitrary<Record<K, number>> {
  return fc
    .tuple(...keys.map(() => ms))
    .map(
      (values) =>
        Object.fromEntries(keys.map((key, index) => [key, values[index] ?? 0])) as Record<
          K,
          number
        >,
    );
}

function partialRecord<K extends string>(
  keys: readonly K[],
): fc.Arbitrary<Partial<Record<K, number>>> {
  return fc.dictionary(fc.constantFrom(...keys), positiveMs, { maxKeys: keys.length });
}

/**
 * Consistent totals: attended time is the sum of mode time and quick skips never outnumber
 * impressions. At most 15 creators, so three totals merge without reaching the cap.
 */
export const rollupTotalsArb: fc.Arbitrary<RollupTotals> = fc
  .record({
    attendedMs: ms,
    impressions: count,
    dwellHistogram: fc.array(count, {
      minLength: DWELL_BUCKET_EDGES_MS.length,
      maxLength: DWELL_BUCKET_EDGES_MS.length,
    }),
    msBySource: fullRecord(SOURCES),
    msByTopic: partialRecord(TopicIdSchema.options),
    msByFormat: partialRecord(FORMATS),
    msByHour: fc.array(ms, { minLength: 24, maxLength: 24 }),
    creatorMs: fc.dictionary(fc.stringMatching(/^[0-9a-f]{14}$/), positiveMs, { maxKeys: 15 }),
    sessionMs: fc.array(ms, { maxLength: 8 }).map(descending),
    quickSkips: count,
    afterBedtimeMs: ms,
    msByMode: fullRecord(MODES),
    msByCategory: partialRecord(CATEGORIES),
    switches: count,
    focusBlocks: fc
      .array(fc.integer({ min: FOCUS_BLOCK_MS, max: 20_000_000 }), { maxLength: 5 })
      .map(descending),
  })
  .map((totals) => ({
    ...totals,
    attendedMs: MODES.reduce((sum, mode) => sum + totals.msByMode[mode], 0),
    quickSkips: Math.min(totals.quickSkips, totals.impressions),
  }));

export function rollupArb(
  day: DayKey = '2026-12-01',
  scope: Scope = 'youtube',
): fc.Arbitrary<DailyRollup> {
  return rollupTotalsArb.map((totals) => ({
    day,
    scope,
    scoringVersion: SCORING_VERSION,
    ...totals,
  }));
}
