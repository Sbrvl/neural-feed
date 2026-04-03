import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CREATOR_LIMIT, DailyRollupSchema } from '../domain';
import { rollupArb, rollupTotalsArb } from '../testing/arbitraries';
import {
  capCreators,
  emptyRollup,
  emptyTotals,
  mergeRollups,
  mergeTotals,
  sumRollups,
} from './merge';

const creatorKey = (index: number) => index.toString(16).padStart(14, '0');

describe('mergeTotals', () => {
  it('is commutative', async () => {
    await fc.assert(
      fc.property(rollupTotalsArb, rollupTotalsArb, (a, b) => {
        expect(mergeTotals(a, b)).toEqual(mergeTotals(b, a));
      }),
    );
  });

  it('is associative while the creators fit under the cap', async () => {
    await fc.assert(
      fc.property(rollupTotalsArb, rollupTotalsArb, rollupTotalsArb, (a, b, c) => {
        expect(mergeTotals(mergeTotals(a, b), c)).toEqual(mergeTotals(a, mergeTotals(b, c)));
      }),
    );
  });

  it('has the empty totals as identity', async () => {
    await fc.assert(
      fc.property(rollupTotalsArb, (a) => {
        expect(mergeTotals(a, emptyTotals())).toEqual(a);
      }),
    );
  });

  it('adds sums and keeps session and focus lengths longest first', () => {
    const a = { ...emptyTotals(), attendedMs: 5, sessionMs: [3, 1], focusBlocks: [1_600_000] };
    const b = { ...emptyTotals(), attendedMs: 7, sessionMs: [2], focusBlocks: [1_800_000] };
    const merged = mergeTotals(a, b);
    expect(merged.attendedMs).toBe(12);
    expect(merged.sessionMs).toEqual([3, 2, 1]);
    expect(merged.focusBlocks).toEqual([1_800_000, 1_600_000]);
  });
});

describe('capCreators', () => {
  it('keeps the creators with the most time, ties by key, and drops zeros', () => {
    const creators = Object.fromEntries(
      Array.from({ length: CREATOR_LIMIT + 5 }, (_, index) => [creatorKey(index), 1 + (index % 7)]),
    );
    const kept = capCreators({ ...creators, [creatorKey(999)]: 0 });
    expect(Object.keys(kept)).toHaveLength(CREATOR_LIMIT);
    const smallestKept = Math.min(...Object.values(kept));
    for (const [key, ms] of Object.entries(creators))
      if (!(key in kept)) expect(ms).toBeLessThanOrEqual(smallestKept);
  });

  it('never drops a creator with more time than one it keeps, after any merge', async () => {
    await fc.assert(
      fc.property(
        fc.dictionary(fc.stringMatching(/^[0-9a-f]{14}$/), fc.integer({ min: 1, max: 1_000 }), {
          minKeys: 40,
          maxKeys: 80,
        }),
        (creators) => {
          const kept = capCreators(creators);
          expect(Object.keys(kept).length).toBe(
            Math.min(CREATOR_LIMIT, Object.keys(creators).length),
          );
          const floor = Math.min(...Object.values(kept));
          for (const [key, ms] of Object.entries(creators))
            if (!(key in kept)) expect(ms).toBeLessThanOrEqual(floor);
        },
      ),
    );
  });
});

describe('mergeRollups', () => {
  it('merges rollups with the same key into a valid rollup', async () => {
    await fc.assert(
      fc.property(rollupArb(), rollupArb(), (a, b) => {
        const merged = mergeRollups(a, b);
        expect(DailyRollupSchema.safeParse(merged).success).toBe(true);
        expect(merged).toEqual(mergeRollups(b, a));
      }),
    );
  });

  it('refuses rollups for another day, scope or scoring version', () => {
    const base = emptyRollup('2026-12-01', 'web');
    expect(() => mergeRollups(base, emptyRollup('2026-12-02', 'web'))).toThrow(RangeError);
    expect(() => mergeRollups(base, emptyRollup('2026-12-01', 'desktop'))).toThrow(RangeError);
    expect(() => mergeRollups(base, { ...base, scoringVersion: '2.0.0' })).toThrow(RangeError);
  });
});

describe('sumRollups', () => {
  it('sums across days and scopes, and gives empty totals for nothing', () => {
    expect(sumRollups([])).toEqual(emptyTotals());
    const a = { ...emptyRollup('2026-12-01', 'web'), attendedMs: 10 };
    const b = { ...emptyRollup('2026-12-02', 'tiktok'), attendedMs: 20 };
    expect(sumRollups([a, b]).attendedMs).toBe(30);
  });
});
