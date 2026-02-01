import { ACTIVE_MODES, MODES, PLATFORMS, type Scope, type Source } from '../constants';
import { sumRollups } from '../rollup/merge';
import { METRIC_IDS, type Metric, type MetricId, type MetricInput } from './types';

/** Below this much attended time, a per-hour rate is too noisy to show. */
export const MIN_RATE_ATTENDED_MS = 15 * 60_000;

const isFeedScope = (scope: Scope) => (PLATFORMS as readonly Scope[]).includes(scope);

const share = (part: number, whole: number): number | null => (whole > 0 ? part / whole : null);

/**
 * Suggested and sponsored time over the time whose source is known; unknown is left out of both,
 * so an unlabelled post never counts as chosen by you. Null without labelled time.
 */
export function chosenForYou(msBySource: Readonly<Record<Source, number>>): number | null {
  const { followed, suggested, sponsored, searched } = msBySource;
  return share(suggested + sponsored, followed + suggested + sponsored + searched);
}

/** The window's totals, with feed-only totals for the metrics defined on feed time. */
function totals({ rollups }: MetricInput) {
  return {
    all: sumRollups(rollups),
    feeds: sumRollups(rollups.filter((r) => isFeedScope(r.scope))),
  };
}

/** Every number at SCORING_VERSION, by id. Each returns null when its window lacks the data. */
export const METRICS: Readonly<Record<MetricId, Metric>> = {
  active_share: {
    id: 'active_share',
    unit: 'share',
    sentence: 'Share of your time on screen spent writing, deep reading or learning.',
    compute(input) {
      const { all } = totals(input);
      const active = ACTIVE_MODES.reduce((sum, mode) => sum + all.msByMode[mode], 0);
      return share(
        active,
        MODES.reduce((sum, mode) => sum + all.msByMode[mode], 0),
      );
    },
  },
  focus_blocks: {
    id: 'focus_blocks',
    unit: 'count',
    sentence:
      'Stretches of 25 minutes or more of writing, deep reading or learning, with no break longer than a minute.',
    compute(input) {
      const { all } = totals(input);
      return all.attendedMs > 0 ? all.focusBlocks.length : null;
    },
  },
  switches_per_hour: {
    id: 'switches_per_hour',
    unit: 'per_hour',
    sentence: 'Changes of site or activity per hour on screen.',
    compute(input) {
      const { all } = totals(input);
      return all.attendedMs >= MIN_RATE_ATTENDED_MS
        ? all.switches / (all.attendedMs / 3_600_000)
        : null;
    },
  },
  chosen_for_you: {
    id: 'chosen_for_you',
    unit: 'share',
    sentence:
      "Share of your feed time spent on posts you didn't follow or search for (suggested or sponsored).",
    compute(input) {
      return chosenForYou(totals(input).feeds.msBySource);
    },
  },
  after_bedtime: {
    id: 'after_bedtime',
    unit: 'ms',
    sentence: 'Minutes on feed sites after the bedtime you set, until 04:00.',
    compute(input) {
      return input.rollups.length > 0 ? totals(input).feeds.afterBedtimeMs : null;
    },
  },
  feed_time: {
    id: 'feed_time',
    unit: 'ms',
    sentence: 'Minutes a feed post was on screen while you were active.',
    compute(input) {
      if (input.rollups.length === 0) return null;
      return Object.values(totals(input).feeds.msBySource).reduce((sum, ms) => sum + ms, 0);
    },
  },
  quick_skips: {
    id: 'quick_skips',
    unit: 'share',
    sentence: 'Share of posts you moved past within 3 seconds.',
    compute(input) {
      const { feeds } = totals(input);
      return share(feeds.quickSkips, feeds.itemsSeen);
    },
  },
  longest_feed_session: {
    id: 'longest_feed_session',
    unit: 'ms',
    sentence: 'Your longest continuous time in one feed.',
    compute(input) {
      const lengths = totals(input).feeds.sessionMs;
      return lengths.length > 0 ? Math.max(...lengths) : null;
    },
  },
};

export type MetricValues = Readonly<Record<MetricId, number | null>>;

/** Every metric over one window. */
export function computeMetrics(input: MetricInput): MetricValues {
  return Object.fromEntries(METRIC_IDS.map((id) => [id, METRICS[id].compute(input)])) as Record<
    MetricId,
    number | null
  >;
}
