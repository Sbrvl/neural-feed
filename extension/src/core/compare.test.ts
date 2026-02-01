import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  CUMULATIVE_METRICS,
  median,
  perDay,
  rankByChange,
  rankByRobustZ,
  relativeChange,
  robustZ,
  SCORE_CAP,
  weekDays,
  weekOverWeek,
  weekStart,
} from './compare';
import type { MetricValues } from './metrics/registry';
import { METRIC_IDS, type MetricId } from './metrics/types';

const values = (fields: Partial<Record<MetricId, number | null>> = {}): MetricValues => ({
  ...(Object.fromEntries(METRIC_IDS.map((id) => [id, null])) as Record<MetricId, null>),
  ...fields,
});

describe('median', () => {
  it('takes the middle value, or the mean of the two middle values', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(() => median([])).toThrow(RangeError);
  });
});

describe('robustZ', () => {
  it('scores against the median and the scaled MAD', () => {
    // median 10, MAD 2, spread 2.9652
    expect(robustZ(16, [8, 10, 12, 10, 14, 6])).toBeCloseTo(6 / (1.4826 * 2));
  });

  it('floors the spread at 5% of the median and clamps', () => {
    expect(robustZ(11, [10, 10, 10])).toBeCloseTo(2);
    expect(robustZ(1_000, [10, 10, 10])).toBe(SCORE_CAP);
  });

  it('handles all-zero history', () => {
    expect(robustZ(0, [0, 0])).toBe(0);
    expect(robustZ(5, [0, 0])).toBe(SCORE_CAP);
    expect(robustZ(-5, [0, 0])).toBe(-SCORE_CAP);
  });

  it('is null without history', () => {
    expect(robustZ(1, [])).toBeNull();
  });
});

describe('relativeChange', () => {
  it('is the change relative to the earlier value, capped', () => {
    expect(relativeChange(15, 10)).toBe(0.5);
    expect(relativeChange(5, -10)).toBe(1.5);
    expect(relativeChange(3, 0)).toBe(SCORE_CAP);
    expect(relativeChange(0, 0)).toBe(0);
    expect(relativeChange(1_000, 1)).toBe(SCORE_CAP);
  });
});

describe('weekOverWeek', () => {
  it('gives change and relative change, with nulls where they are undefined', () => {
    const deltas = weekOverWeek(
      values({ feed_time: 30, quick_skips: 0.5, focus_blocks: 2 }),
      values({ feed_time: 20, quick_skips: null, focus_blocks: 0 }),
    );
    expect(deltas.feed_time).toEqual({ current: 30, previous: 20, change: 10, relative: 0.5 });
    expect(deltas.quick_skips).toEqual({
      current: 0.5,
      previous: null,
      change: null,
      relative: null,
    });
    expect(deltas.focus_blocks.relative).toBeNull();
  });
});

describe('rankByRobustZ', () => {
  it('ranks by |z|, skips missing values and zero scores, and keeps id order on ties', () => {
    const history = [
      values({ feed_time: 10, quick_skips: 0.4, active_share: 0.3 }),
      values({ feed_time: 12, quick_skips: 0.4, active_share: 0.3 }),
    ];
    const ranked = rankByRobustZ(
      values({ feed_time: 30, quick_skips: 0.4, active_share: 0.1, chosen_for_you: 0.9 }),
      history,
    );
    expect(ranked.map((entry) => entry.id)).toEqual(['active_share', 'feed_time']);
    expect(ranked[0]?.baseline).toBe(0.3);
  });

  it('only scores the ids asked for', () => {
    const ranked = rankByRobustZ(
      values({ feed_time: 30, active_share: 0.9 }),
      [values({ feed_time: 1, active_share: 0.1 })],
      ['active_share'],
    );
    expect(ranked.map((entry) => entry.id)).toEqual(['active_share']);
  });

  it('gives the same ranking when a metric and its history are rescaled', async () => {
    const metric = fc.integer({ min: 0, max: 1_000 });
    const valuesArb = fc
      .tuple(...METRIC_IDS.map(() => metric))
      .map((list) =>
        values(Object.fromEntries(METRIC_IDS.map((id, index) => [id, list[index] ?? 0]))),
      );
    await fc.assert(
      fc.property(
        valuesArb,
        fc.array(valuesArb, { minLength: 1, maxLength: 4 }),
        fc.constantFrom(...METRIC_IDS),
        fc.constantFrom(2 ** -10, 0.5, 60_000, 3.6e6),
        (current, history, id, factor) => {
          const scale = (input: MetricValues) => ({ ...input, [id]: (input[id] ?? 0) * factor });
          const before = rankByRobustZ(current, history).map((entry) => entry.id);
          const after = rankByRobustZ(scale(current), history.map(scale)).map((entry) => entry.id);
          expect(after).toEqual(before);
        },
      ),
    );
  });
});

describe('rankByChange', () => {
  it('ranks by relative change against one earlier window', () => {
    const ranked = rankByChange(
      values({ feed_time: 30, quick_skips: 0.5, after_bedtime: 5 }),
      values({ feed_time: 20, quick_skips: 0.5, after_bedtime: null }),
    );
    expect(ranked).toEqual([{ id: 'feed_time', score: 0.5, baseline: 20 }]);
  });
});

describe('perDay', () => {
  it('divides cumulative metrics only', () => {
    const result = perDay(
      values({
        feed_time: 70,
        focus_blocks: 14,
        after_bedtime: 7,
        quick_skips: 0.5,
        longest_feed_session: 9,
      }),
      7,
    );
    expect(result).toMatchObject({
      feed_time: 10,
      focus_blocks: 2,
      after_bedtime: 1,
      quick_skips: 0.5,
      longest_feed_session: 9,
      active_share: null,
    });
    expect(CUMULATIVE_METRICS).toHaveLength(3);
    expect(() => perDay(values(), 0)).toThrow(RangeError);
  });
});

describe('weeks', () => {
  it('start on Monday', () => {
    expect(weekStart('2026-12-19')).toBe('2026-12-14');
    expect(weekStart('2026-12-14')).toBe('2026-12-14');
    expect(weekStart('2026-12-20')).toBe('2026-12-14');
    expect(weekStart('2027-01-01')).toBe('2026-12-28');
    expect(() => weekStart('19-12-2026')).toThrow(RangeError);
  });

  it('have seven days', () => {
    expect(weekDays('2026-12-28')).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
    ]);
  });
});
