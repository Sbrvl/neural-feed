import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { SCOPES, type DailyRollup, type Scope } from '../domain';
import { emptyRollup } from '../rollup/merge';
import { rollupArb } from '../testing/arbitraries';
import { chosenForYou, computeMetrics, METRICS, MIN_RATE_ATTENDED_MS } from './registry';
import { METRIC_IDS } from './types';

const HOUR = 3_600_000;
const rollup = (scope: Scope, fields: Partial<DailyRollup>): DailyRollup => ({
  ...emptyRollup('2026-12-01', scope),
  ...fields,
});

describe('METRICS', () => {
  it('defines every metric id once, with a one-sentence definition', () => {
    expect(Object.keys(METRICS).sort()).toEqual([...METRIC_IDS].sort());
    for (const id of METRIC_IDS) {
      expect(METRICS[id].id).toBe(id);
      expect(METRICS[id].sentence).toMatch(/^[A-Z][^.]*\.$/);
      expect(METRICS[id].sentence).not.toMatch(/brain|attention span|healthy|addict|good|bad/i);
    }
  });

  it('returns null for every metric over an empty window', () => {
    expect(Object.values(computeMetrics({ rollups: [] })).every((value) => value === null)).toBe(
      true,
    );
  });

  it('computes each metric from its fields', () => {
    const web = rollup('web', {
      attendedMs: 2 * HOUR,
      msByMode: {
        create: HOUR,
        deep_read: 0,
        learn: 0,
        scroll: 0,
        watch: 0,
        communicate: HOUR,
        other: 0,
      },
      switches: 6,
      focusBlocks: [HOUR],
    });
    const tiktok = rollup('tiktok', {
      attendedMs: HOUR,
      msByMode: {
        create: 0,
        deep_read: 0,
        learn: 0,
        scroll: HOUR,
        watch: 0,
        communicate: 0,
        other: 0,
      },
      msBySource: { followed: 10, suggested: 25, sponsored: 5, searched: 0, unknown: 60 },
      impressions: 10,
      itemsSeen: 10,
      quickSkips: 4,
      afterBedtimeMs: 1_000,
      sessionMs: [500, 900],
      switches: 3,
    });
    const web2 = rollup('web', { afterBedtimeMs: 99_999 });
    expect(computeMetrics({ rollups: [web, tiktok, web2] })).toEqual({
      active_share: 1 / 3,
      focus_blocks: 1,
      switches_per_hour: 3,
      chosen_for_you: 0.75,
      after_bedtime: 1_000,
      feed_time: 100,
      quick_skips: 0.4,
      longest_feed_session: 900,
    });
  });

  it('leaves unknown sources out of the chosen-for-you denominator', () => {
    const only = rollup('x', {
      msBySource: { followed: 0, suggested: 0, sponsored: 0, searched: 0, unknown: 50 },
    });
    expect(METRICS.chosen_for_you.compute({ rollups: [only] })).toBeNull();
  });

  it('needs MIN_RATE_ATTENDED_MS before giving a switch rate', () => {
    const short = rollup('web', { attendedMs: MIN_RATE_ATTENDED_MS - 1, switches: 3 });
    expect(METRICS.switches_per_hour.compute({ rollups: [short] })).toBeNull();
    const enough = rollup('web', { attendedMs: MIN_RATE_ATTENDED_MS, switches: 3 });
    expect(METRICS.switches_per_hour.compute({ rollups: [enough] })).toBe(12);
  });

  it('gives zero feed time, not null, for a day with only other sites', () => {
    const web = rollup('web', { attendedMs: HOUR });
    expect(METRICS.feed_time.compute({ rollups: [web] })).toBe(0);
    expect(METRICS.after_bedtime.compute({ rollups: [web] })).toBe(0);
    expect(METRICS.longest_feed_session.compute({ rollups: [web] })).toBeNull();
  });

  it('keeps shares in [0, 1] and every value finite and non-negative', async () => {
    await fc.assert(
      fc.property(
        fc.array(
          fc.constantFrom(...SCOPES).chain((scope) => rollupArb('2026-12-01', scope)),
          { maxLength: 6 },
        ),
        (rollups) => {
          const values = computeMetrics({ rollups });
          for (const id of METRIC_IDS) {
            const value = values[id];
            if (value === null) continue;
            expect(Number.isFinite(value)).toBe(true);
            expect(value).toBeGreaterThanOrEqual(0);
            if (METRICS[id].unit === 'share') expect(value).toBeLessThanOrEqual(1);
          }
        },
      ),
    );
  });
});

describe('chosenForYou', () => {
  it('leaves unknown out of the denominator and is null without labelled time', () => {
    const ms = { followed: 10, suggested: 20, sponsored: 10, searched: 0, unknown: 60 };
    expect(chosenForYou(ms)).toBe(0.75);
    expect(chosenForYou({ ...ms, followed: 0, suggested: 0, sponsored: 0 })).toBeNull();
  });
});
