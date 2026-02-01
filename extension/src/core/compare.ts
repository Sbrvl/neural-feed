import type { MetricValues } from './metrics/registry';
import { METRIC_IDS, type MetricId } from './metrics/types';
import { addDays, DAY_KEY_PATTERN, type DayKey } from './time';

/** Makes the median absolute deviation estimate a standard deviation for normal data. */
export const MAD_SCALE = 1.4826;
/** The spread never counts as less than this fraction of the median, so flat history stays calm. */
export const MIN_RELATIVE_SPREAD = 0.05;
/** Scores are clamped to this, which also stands in for "changed from nothing". */
export const SCORE_CAP = 10;
/** Robust z-scores rank movers only once this many days of data exist (D20). */
export const MIN_DAYS_FOR_Z = 7;
/** How many past weeks the robust z-score looks at. */
export const HISTORY_WEEKS = 4;
/** Metrics that add up over a window; weeks compare them per day with data. */
export const CUMULATIVE_METRICS: readonly MetricId[] = [
  'feed_time',
  'focus_blocks',
  'after_bedtime',
];

const clamp = (score: number) => Math.max(-SCORE_CAP, Math.min(SCORE_CAP, score));

export function median(values: readonly number[]): number {
  if (values.length === 0) throw new RangeError('The median of nothing');
  const sorted = [...values].sort((a, b) => a - b);
  // One middle value for an odd count, the two middle values for an even one.
  const middle = sorted.slice(
    Math.floor((sorted.length - 1) / 2),
    Math.floor(sorted.length / 2) + 1,
  );
  return middle.reduce((sum, value) => sum + value, 0) / middle.length;
}

/**
 * How unusual `value` is against `history`: (value - median) / (1.4826 x MAD), with the spread
 * floored at 5% of the median and the result clamped to +-10. Scale-free: multiplying the value
 * and the history by any positive number gives the same score. Null with no history.
 */
export function robustZ(value: number, history: readonly number[]): number | null {
  if (history.length === 0) return null;
  const centre = median(history);
  const mad = median(history.map((past) => Math.abs(past - centre)));
  const spread = Math.max(MAD_SCALE * mad, MIN_RELATIVE_SPREAD * Math.abs(centre));
  if (spread === 0) return value === centre ? 0 : Math.sign(value - centre) * SCORE_CAP;
  return clamp((value - centre) / spread);
}

/** The change from `previous` relative to its size, clamped; a change from 0 scores the cap. */
export function relativeChange(current: number, previous: number): number {
  if (previous === 0) return Math.sign(current) * SCORE_CAP;
  return clamp((current - previous) / Math.abs(previous));
}

export interface Delta {
  current: number | null;
  previous: number | null;
  /** current - previous, or null when either is missing. */
  change: number | null;
  /** change / |previous|, or null when either is missing or previous is 0. */
  relative: number | null;
}

/** Each metric this week against last week. */
export function weekOverWeek(
  current: MetricValues,
  previous: MetricValues,
): Record<MetricId, Delta> {
  return Object.fromEntries(
    METRIC_IDS.map((id) => {
      const now = current[id];
      const before = previous[id];
      const change = now === null || before === null ? null : now - before;
      const relative =
        change === null || before === null || before === 0 ? null : change / Math.abs(before);
      return [id, { current: now, previous: before, change, relative }];
    }),
  ) as Record<MetricId, Delta>;
}

export interface Ranked {
  id: MetricId;
  /** A robust z-score or a relative change, signed: above zero means the number went up. */
  score: number;
  /** The value compared against: the history's median, or last week's value. */
  baseline: number;
}

/** |score| to nine decimals, so float noise from rescaling never reorders a tie. */
const magnitude = (entry: Ranked) => Math.round(Math.abs(entry.score) * 1e9);

/** Biggest |score| first; ties keep METRIC_IDS order. Scores of zero are left out. */
function rank(scored: Ranked[]): Ranked[] {
  return scored
    .filter((entry) => magnitude(entry) !== 0)
    .sort(
      (a, b) => magnitude(b) - magnitude(a) || METRIC_IDS.indexOf(a.id) - METRIC_IDS.indexOf(b.id),
    );
}

/** Metrics ranked by robust z-score against their own history (D20). Missing values are skipped. */
export function rankByRobustZ(
  current: MetricValues,
  history: readonly MetricValues[],
  ids: readonly MetricId[] = METRIC_IDS,
): Ranked[] {
  return rank(
    ids.flatMap((id) => {
      const value = current[id];
      const past = history.flatMap((values) => (values[id] === null ? [] : [values[id]]));
      const score = value === null ? null : robustZ(value, past);
      return score === null || value === null ? [] : [{ id, score, baseline: median(past) }];
    }),
  );
}

/** Metrics ranked by relative change against one earlier window, before z-scores apply. */
export function rankByChange(
  current: MetricValues,
  previous: MetricValues,
  ids: readonly MetricId[] = METRIC_IDS,
): Ranked[] {
  return rank(
    ids.flatMap((id) => {
      const now = current[id];
      const before = previous[id];
      return now === null || before === null
        ? []
        : [{ id, score: relativeChange(now, before), baseline: before }];
    }),
  );
}

/** Cumulative metrics divided by the number of days, so a partial week compares fairly. */
export function perDay(values: MetricValues, days: number): MetricValues {
  if (!(days > 0)) throw new RangeError(`Not a number of days: ${days}`);
  return Object.fromEntries(
    METRIC_IDS.map((id) => {
      const value = values[id];
      return [id, value !== null && CUMULATIVE_METRICS.includes(id) ? value / days : value];
    }),
  ) as Record<MetricId, number | null>;
}

/** The Monday that starts the week holding `day`. */
export function weekStart(day: DayKey): DayKey {
  if (!DAY_KEY_PATTERN.test(day)) throw new RangeError(`Not a day key: ${day}`);
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return addDays(day, -((weekday + 6) % 7));
}

/** The seven days of the week starting `start`. */
export function weekDays(start: DayKey): DayKey[] {
  return Array.from({ length: 7 }, (_, offset) => addDays(start, offset));
}
