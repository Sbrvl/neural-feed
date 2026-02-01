import { z } from 'zod';
import {
  ACTIVE_MODES,
  CategorySchema,
  MODES,
  PLATFORMS,
  PlatformSchema,
  type DailyRollup,
  type Platform,
} from './domain';
import { formatDuration, formatShare, PLATFORM_LABELS } from './labels';
import { computeMetrics } from './metrics/registry';
import { daysWithData } from './readout';
import { sumRollups } from './rollup/merge';

/** Share goals are judged only once their denominator holds this much time. */
export const MIN_SHARE_GOAL_MS = 10 * 60_000;

const GoalId = z.string().min(1).max(64);
const Share = z.number().min(0).max(1);
const DurationMs = z.number().int().nonnegative();

/**
 * What the user can aim for. Budgets cap minutes per platform or category per day; composition
 * goals cap or set a floor on a share; the bedtime goal caps feed time after bedtime (the bedtime
 * itself is a setting, because rollups are built with it).
 */
export const GoalSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('budget'),
    id: GoalId,
    target: z.discriminatedUnion('type', [
      z.object({ type: z.literal('platform'), platform: PlatformSchema }),
      z.object({ type: z.literal('category'), category: CategorySchema }),
    ]),
    maxMsPerDay: DurationMs.positive(),
  }),
  z.object({ kind: z.literal('chosen_for_you_cap'), id: GoalId, maxShare: Share }),
  z.object({ kind: z.literal('scroll_share_cap'), id: GoalId, maxShare: Share }),
  z.object({ kind: z.literal('active_share_min'), id: GoalId, minShare: Share }),
  z.object({ kind: z.literal('bedtime'), id: GoalId, allowanceMs: DurationMs }),
]);
export type Goal = z.infer<typeof GoalSchema>;

/**
 * `within` and `over` are for caps and budgets, `below` and `reached` for minimums; `no_data`
 * means the day doesn't hold enough time to judge the goal yet.
 */
export type GoalStatus = 'no_data' | 'within' | 'over' | 'below' | 'reached';

export interface GoalProgress {
  goalId: string;
  kind: Goal['kind'];
  /** Today's value: milliseconds for budgets and bedtime, a share otherwise. */
  value: number | null;
  /** The limit or the minimum, in the same unit. */
  target: number;
  /** value / target, for progress bars; 1 once over a zero allowance. Null without a value. */
  fraction: number | null;
  status: GoalStatus;
}

const isPlatform = (scope: string): scope is Platform =>
  (PLATFORMS as readonly string[]).includes(scope);

/** Today's value for a goal and the minimum denominator it needs. */
function valueOf(goal: Goal, rollups: readonly DailyRollup[]): number | null {
  const all = sumRollups(rollups);
  const feeds = sumRollups(rollups.filter((rollup) => isPlatform(rollup.scope)));
  switch (goal.kind) {
    case 'budget': {
      const { target } = goal;
      return target.type === 'platform'
        ? sumRollups(rollups.filter((rollup) => rollup.scope === target.platform)).attendedMs
        : (all.msByCategory[target.category] ?? 0);
    }
    case 'chosen_for_you_cap': {
      const { followed, suggested, sponsored, searched } = feeds.msBySource;
      const known = followed + suggested + sponsored + searched;
      return known >= MIN_SHARE_GOAL_MS ? (suggested + sponsored) / known : null;
    }
    case 'scroll_share_cap':
      return all.attendedMs >= MIN_SHARE_GOAL_MS ? all.msByMode.scroll / all.attendedMs : null;
    case 'active_share_min': {
      const total = MODES.reduce((sum, mode) => sum + all.msByMode[mode], 0);
      const active = ACTIVE_MODES.reduce((sum, mode) => sum + all.msByMode[mode], 0);
      return total >= MIN_SHARE_GOAL_MS ? active / total : null;
    }
    case 'bedtime':
      return feeds.afterBedtimeMs;
  }
}

function targetOf(goal: Goal): number {
  switch (goal.kind) {
    case 'budget':
      return goal.maxMsPerDay;
    case 'chosen_for_you_cap':
    case 'scroll_share_cap':
      return goal.maxShare;
    case 'active_share_min':
      return goal.minShare;
    case 'bedtime':
      return goal.allowanceMs;
  }
}

/** Progress on one goal from one day's rollups (every scope). */
export function evaluateGoal(goal: Goal, rollups: readonly DailyRollup[]): GoalProgress {
  const value = valueOf(goal, rollups);
  const target = targetOf(goal);
  const base = { goalId: goal.id, kind: goal.kind, value, target };
  if (value === null) return { ...base, fraction: null, status: 'no_data' };
  const fraction = target > 0 ? value / target : value > 0 ? 1 : 0;
  if (goal.kind === 'active_share_min')
    return { ...base, fraction, status: value >= target ? 'reached' : 'below' };
  return { ...base, fraction, status: value > target ? 'over' : 'within' };
}

export interface GoalCrossing {
  goalId: string;
  /** `exceeded`: a cap or budget went over. `met`: a minimum was reached. */
  kind: 'exceeded' | 'met';
  value: number;
}

export interface CrossingResult {
  /** Crossings to announce now. */
  crossings: GoalCrossing[];
  /** Every crossing announced today, as `<goalId>:<kind>`; pass it back on the next call. */
  emitted: string[];
}

/**
 * Crossings to announce from today's progress: a goal over its cap or budget is `exceeded`, a
 * minimum reached is `met`. Each is announced at most once per goal per day, however often
 * progress moves back and forth across the line, because `emitted` (empty at the start of each
 * day) remembers what was already announced. Nudges use these (D32).
 */
export function goalCrossings(
  progress: readonly GoalProgress[],
  emitted: readonly string[],
): CrossingResult {
  const announced = new Set(emitted);
  const crossings = progress.flatMap(({ goalId, status, value }): GoalCrossing[] => {
    const kind = status === 'over' ? 'exceeded' : status === 'reached' ? 'met' : null;
    if (kind === null || value === null || announced.has(`${goalId}:${kind}`)) return [];
    announced.add(`${goalId}:${kind}`);
    return [{ goalId, kind, value }];
  });
  return { crossings, emitted: [...announced] };
}

export interface GoalSuggestion {
  goal: Goal;
  /** Why, in one neutral sentence about last week. */
  reason: string;
}

/** A suggestion needs at least this many days of data in the week. */
export const MIN_SUGGESTION_DAYS = 3;
const MINUTE = 60_000;
/** value / step, with float noise removed so 0.6 - 0.05 counts as 11 steps of 0.05, not 10.99. */
const steps = (value: number, step: number) => Math.round((value / step) * 1e9) / 1e9;
const floorTo = (value: number, step: number) => Math.floor(steps(value, step)) * step;
const ceilTo = (value: number, step: number) => Math.ceil(steps(value, step)) * step;
const round2 = (share: number) => Math.round(share * 100) / 100;

/**
 * One goal to suggest from a week of rollups, or null. Checked in order, first match wins:
 * chosen for you at 60% or more (with 20 min of feed time a day) suggests a cap 5 points lower
 * on a 5% step; 15 min or more a day after bedtime suggests an allowance of half that; a platform
 * at 45 min or more a day suggests a budget of 80% of it on a 15-minute step; an active share under
 * 30% (with an hour a day on screen) suggests a floor 5 points higher.
 */
export function suggestGoal(week: readonly DailyRollup[]): GoalSuggestion | null {
  const days = daysWithData(week);
  if (days < MIN_SUGGESTION_DAYS) return null;
  const values = computeMetrics({ rollups: week });
  const all = sumRollups(week);
  const chosen = values.chosen_for_you;
  if (chosen !== null && chosen >= 0.6 && (values.feed_time ?? 0) / days >= 20 * MINUTE)
    return {
      goal: {
        kind: 'chosen_for_you_cap',
        id: 'suggested-chosen-for-you',
        maxShare: round2(floorTo(chosen - 0.05, 0.05)),
      },
      reason: `Last week ${formatShare(chosen)} of your feed time was chosen for you.`,
    };
  const afterBedtime = (values.after_bedtime ?? 0) / days;
  if (afterBedtime >= 15 * MINUTE)
    return {
      goal: {
        kind: 'bedtime',
        id: 'suggested-bedtime',
        allowanceMs: floorTo(afterBedtime / 2, 5 * MINUTE),
      },
      reason: `Last week you spent about ${formatDuration(afterBedtime)} a day in feeds after bedtime.`,
    };
  const byPlatform = PLATFORMS.map((platform) => ({
    platform,
    ms: sumRollups(week.filter((rollup) => rollup.scope === platform)).attendedMs / days,
  })).sort((a, b) => b.ms - a.ms);
  const top = byPlatform[0];
  if (top !== undefined && top.ms >= 45 * MINUTE)
    return {
      goal: {
        kind: 'budget',
        id: `suggested-budget-${top.platform}`,
        target: { type: 'platform', platform: top.platform },
        maxMsPerDay: Math.max(15 * MINUTE, floorTo(top.ms * 0.8, 15 * MINUTE)),
      },
      reason: `Last week you spent about ${formatDuration(top.ms)} a day on ${PLATFORM_LABELS[top.platform]}.`,
    };
  const active = values.active_share;
  if (active !== null && active < 0.3 && all.attendedMs / days >= 60 * MINUTE)
    return {
      goal: {
        kind: 'active_share_min',
        id: 'suggested-active-share',
        minShare: round2(ceilTo(active + 0.05, 0.05)),
      },
      reason: `Last week ${formatShare(active)} of your time on screen was active.`,
    };
  return null;
}
