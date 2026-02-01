import type { DailyRollup } from '../domain';

/** The five headline numbers (D19, amended by D33). */
export const HEADLINE_METRIC_IDS = [
  'active_share',
  'focus_blocks',
  'switches_per_hour',
  'chosen_for_you',
  'after_bedtime',
] as const;

/** Numbers shown in the Feeds drill-down. */
export const FEED_METRIC_IDS = ['feed_time', 'quick_skips', 'longest_feed_session'] as const;

export const METRIC_IDS = [...HEADLINE_METRIC_IDS, ...FEED_METRIC_IDS] as const;
export type MetricId = (typeof METRIC_IDS)[number];

/** `ms` is a duration, `share` a fraction from 0 to 1, `count` a whole number, `per_hour` a rate. */
export type MetricUnit = 'ms' | 'share' | 'count' | 'per_hour';

/** The rollups for a window (a day, a week), any scopes. Metrics see nothing else. */
export interface MetricInput {
  rollups: readonly DailyRollup[];
}

/** One number, computed by a pure function at SCORING_VERSION. */
export interface Metric {
  id: MetricId;
  unit: MetricUnit;
  /** The one-sentence definition shown beside the number (D31). */
  sentence: string;
  /** Null when the window has no data for it, such as a share with an empty denominator. */
  compute(input: MetricInput): number | null;
}
