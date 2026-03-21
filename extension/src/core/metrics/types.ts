import type { DailyRollup } from '../domain';

export const METRIC_IDS = [
  'feed_time',
  'chosen_for_you',
  'quick_skips',
  'longest_session',
  'after_bedtime',
] as const;
export type MetricId = (typeof METRIC_IDS)[number];

/** `ms` is a duration; `share` is a fraction from 0 to 1. */
export type MetricUnit = 'ms' | 'share';

/** The rollups for a window (a day, a week), any platforms. Metrics see nothing else. */
export interface MetricInput {
  rollups: readonly DailyRollup[];
}

/** One of the five headline numbers (D19), computed by a pure function at SCORING_VERSION. */
export interface Metric {
  id: MetricId;
  unit: MetricUnit;
  /** The one-sentence definition shown beside the number (D31). */
  sentence: string;
  /** Null when the window has no data for it, such as a share with an empty denominator. */
  compute(input: MetricInput): number | null;
}
