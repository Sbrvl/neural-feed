import {
  rankByChange,
  rankByRobustZ,
  MIN_DAYS_FOR_Z,
  MIN_DAILY_POINTS_FOR_Z,
  HISTORY_WEEKS,
  meanValues,
  weekDays,
  weekStart,
  type Ranked,
} from './compare';
import { ACTIVE_MODES, FORMATS, type Mode } from './constants';
import type { DailyRollup } from './domain';
import { FORMAT_LABELS, formatDuration, formatShare, listPhrase, MODE_LABELS } from './labels';
import { computeMetrics, METRICS, type MetricValues } from './metrics/registry';
import type { MetricId, MetricUnit } from './metrics/types';
import { sumRollups, type RollupTotals } from './rollup/merge';
import type { DayKey } from './time';

export type ReadoutState = 'empty' | 'first_week' | 'steady' | 'moved';
export type Direction = 'up' | 'down';

export interface Mover {
  id: MetricId;
  direction: Direction;
  current: number;
  /** The usual value (median of the history) or last week's value. */
  baseline: number;
  /** The robust z-score or relative change that ranked it. */
  score: number;
}

export interface Readout {
  state: ReadoutState;
  /** One neutral sentence (D31): it says what changed, never whether that is good or bad. */
  sentence: string;
  /** At most MAX_MOVERS, biggest first. */
  movers: Mover[];
  /** How movers were picked; null when nothing was compared. */
  method: 'robust_z' | 'week_over_week' | null;
}

/** A robust z-score must reach this to be mentioned. */
export const MIN_MOVER_Z = 1;
/** Before z-scores apply, a week-over-week change must reach this fraction to be mentioned. */
export const MIN_MOVER_CHANGE = 0.1;
/** The sentence names at most this many numbers. */
export const MAX_MOVERS = 2;
/** A change smaller than this, in the metric's unit, is never mentioned, whatever its score. */
export const MATERIAL_CHANGE: Readonly<Record<MetricUnit, number>> = {
  ms: 5 * 60_000,
  share: 0.05,
  count: 0.5,
  per_hour: 1,
};
const PASSIVE_MODES: readonly Mode[] = ['scroll', 'watch', 'communicate'];

export type Period = 'that day' | 'this week';
export type ComparedWith = 'usual' | 'last week';

export interface SentenceContext {
  period: Period;
  comparedWith: ComparedWith;
  /** Text appended to a metric's phrase when it leads the sentence, such as ": 3 h of writing". */
  details: Partial<Record<MetricId, string>>;
}

const PHRASES: Readonly<Record<MetricId, Readonly<Record<Direction, string>>>> = {
  active_share: { up: 'more of {period} was active', down: 'less of {period} was active' },
  focus_blocks: { up: 'more focus blocks', down: 'fewer focus blocks' },
  switches_per_hour: { up: 'more switches', down: 'fewer switches' },
  chosen_for_you: {
    up: 'more of your feed time was chosen for you',
    down: 'less of your feed time was chosen for you',
  },
  after_bedtime: { up: 'more feed time after bedtime', down: 'less feed time after bedtime' },
  feed_time: { up: 'more feed time', down: 'less feed time' },
  quick_skips: { up: 'more quick skips', down: 'fewer quick skips' },
  longest_feed_session: {
    up: 'a longer stretch in one feed',
    down: 'a shorter longest stretch in one feed',
  },
};

const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function phrase(mover: Pick<Mover, 'id' | 'direction'>, period: Period): string {
  return PHRASES[mover.id][mover.direction].replace('{period}', period);
}

/**
 * The sentence for one or two movers: the first leads with its comparison and detail, the second
 * follows after "and". Deterministic, and neutral in every combination.
 */
export function composeSentence(
  movers: readonly Pick<Mover, 'id' | 'direction'>[],
  context: SentenceContext,
): string {
  const [lead, second] = movers;
  if (lead === undefined) throw new RangeError('A sentence needs at least one mover');
  const head = `${capitalise(phrase(lead, context.period))} than ${context.comparedWith}${context.details[lead.id] ?? ''}`;
  return second === undefined ? `${head}.` : `${head}, and ${phrase(second, context.period)}.`;
}

/** Named modes with time, most first, and their total. */
function modeDetail(totals: RollupTotals, modes: readonly Mode[]): string {
  const used = modes.filter((mode) => totals.msByMode[mode] > 0);
  used.sort((a, b) => totals.msByMode[b] - totals.msByMode[a]);
  if (used.length === 0) return '';
  const ms = used.reduce((sum, mode) => sum + totals.msByMode[mode], 0);
  return `: ${formatDuration(ms)} of ${listPhrase(used.map((mode) => MODE_LABELS[mode]))}`;
}

/** ", mostly short video" when one format holds at least half of the feed time. */
function formatDetail(totals: RollupTotals): string {
  const total = FORMATS.reduce((sum, format) => sum + (totals.msByFormat[format] ?? 0), 0);
  const top = FORMATS.find((format) => 2 * (totals.msByFormat[format] ?? 0) >= total && total > 0);
  return top === undefined ? '' : `, mostly ${FORMAT_LABELS[top]}`;
}

function details(
  movers: readonly Mover[],
  totals: RollupTotals,
  period: Period,
): Partial<Record<MetricId, string>> {
  const lead = movers[0];
  if (lead?.id === 'active_share')
    return {
      active_share: modeDetail(totals, lead.direction === 'up' ? ACTIVE_MODES : PASSIVE_MODES),
    };
  if (lead?.id === 'chosen_for_you') return { chosen_for_you: formatDetail(totals) };
  // A week's feed time is already a mean per day.
  if (lead?.id === 'feed_time' && period === 'this week')
    return { feed_time: `: ${formatDuration(lead.current)} a day` };
  return {};
}

const hasData = (rollup: DailyRollup) => rollup.attendedMs > 0 || rollup.impressions > 0;

/** Distinct days with any attended time or impressions. */
export function daysWithData(rollups: readonly DailyRollup[]): number {
  return new Set(rollups.filter(hasData).map((rollup) => rollup.day)).size;
}

/** "5 h on screen, 32% of it active", or the feed time when no visits were recorded. */
function summary(totals: RollupTotals, values: MetricValues): string {
  const active = values.active_share;
  if (totals.attendedMs === 0 || active === null)
    return `${formatDuration(values.feed_time ?? 0)} of feed posts on screen`;
  return `${formatDuration(totals.attendedMs)} on screen, ${formatShare(active)} of it active`;
}

function toMovers(ranked: readonly Ranked[], current: MetricValues, minScore: number): Mover[] {
  return ranked
    .flatMap((entry) => {
      const value = current[entry.id];
      if (value === null || Math.abs(entry.score) < minScore) return [];
      if (Math.abs(value - entry.baseline) < MATERIAL_CHANGE[METRICS[entry.id].unit]) return [];
      const direction: Direction = entry.score > 0 ? 'up' : 'down';
      return [
        { id: entry.id, direction, current: value, baseline: entry.baseline, score: entry.score },
      ];
    })
    .slice(0, MAX_MOVERS);
}

interface Picked {
  movers: Mover[];
  method: 'robust_z' | 'week_over_week';
  comparedWith: ComparedWith;
}

/** A readout with no comparison: what the period holds so far, and when comparisons start. */
function uncompared(
  lead: string,
  current: readonly DailyRollup[],
  state: 'first_week' | 'steady',
  next: string,
): Readout {
  const totals = sumRollups(current);
  const sentence = `${lead}: ${summary(totals, computeMetrics({ rollups: current }))}. ${next}`;
  return { state, sentence, movers: [], method: null };
}

function finish(period: Period, current: readonly DailyRollup[], picked: Picked): Readout {
  const totals = sumRollups(current);
  const { movers, method, comparedWith } = picked;
  if (movers.length === 0)
    return {
      state: 'steady',
      sentence: `Much like ${comparedWith}: ${summary(totals, computeMetrics({ rollups: current }))}.`,
      movers,
      method,
    };
  const sentence = composeSentence(movers, {
    period,
    comparedWith,
    details: details(movers, totals, period),
  });
  return { state: 'moved', sentence, movers, method };
}

const EMPTY = {
  today: 'Nothing recorded yet today.',
  day: 'Nothing was recorded that day.',
  'this week': 'Nothing recorded yet this week.',
};

export interface TodayInput {
  /** Today's rollups so far, every scope. */
  today: readonly DailyRollup[];
  /** True when any earlier day has data, which decides between first_week and steady. */
  hasHistory: boolean;
}

/**
 * The Today readout, while the day is still running: a live summary and no comparison. Every
 * number in a rollup builds up through the day in its own rhythm (work in the morning, feeds in
 * the evening), and the rollups keep only attended time per hour, not modes or sources per hour,
 * so no fair comparison with whole earlier days exists until the day closes; then `dayReadout`
 * compares it.
 */
export function todayReadout({ today, hasHistory }: TodayInput): Readout {
  if (!today.some(hasData))
    return { state: 'empty', sentence: EMPTY.today, movers: [], method: null };
  return hasHistory
    ? uncompared(
        'Today so far',
        today,
        'steady',
        'It is compared with your usual once the day ends.',
      )
    : uncompared('Today so far', today, 'first_week', 'Comparisons start after a week of data.');
}

export interface DayInput {
  /** A day that has closed (past the 04:00 rollover), every scope. */
  day: readonly DailyRollup[];
  /** One entry per earlier day, any order; the last 28 days is plenty. */
  previousDays: readonly (readonly DailyRollup[])[];
}

/**
 * The readout for a closed day, such as yesterday. Compares every number with the median of
 * earlier whole days by robust z-score once MIN_DAYS_FOR_Z days of data exist; before that it
 * shows totals only.
 */
export function dayReadout({ day, previousDays }: DayInput): Readout {
  if (!day.some(hasData)) return { state: 'empty', sentence: EMPTY.day, movers: [], method: null };
  const values = computeMetrics({ rollups: day });
  const history = previousDays.filter((rollups) => rollups.some(hasData));
  if (daysWithData(history.flat()) < MIN_DAYS_FOR_Z)
    return uncompared('That day', day, 'first_week', 'Comparisons start after a week of data.');
  const ranked = rankByRobustZ(
    values,
    history.map((rollups) => computeMetrics({ rollups })),
  );
  return finish('that day', day, {
    movers: toMovers(ranked, values, MIN_MOVER_Z),
    method: 'robust_z',
    comparedWith: 'usual',
  });
}

export interface WeekInput {
  /** This week's rollups so far, every scope. */
  week: readonly DailyRollup[];
  /** Earlier weeks, newest first: `previousWeeks[0]` is last week. Only HISTORY_WEEKS are used. */
  previousWeeks: readonly (readonly DailyRollup[])[];
  /** The day still running. It and later days are left out of comparisons. */
  today: DayKey;
}

/** 0 for Monday to 6 for Sunday. */
const weekdayIndex = (day: DayKey) => weekDays(weekStart(day)).indexOf(day);

/** The metrics of each day with data that falls in the first `weekdays` days of its week. */
function dailyValues(rollups: readonly DailyRollup[], weekdays: number): MetricValues[] {
  const days = new Map<DayKey, DailyRollup[]>();
  for (const rollup of rollups)
    if (hasData(rollup) && weekdayIndex(rollup.day) < weekdays)
      days.set(rollup.day, [...(days.get(rollup.day) ?? []), rollup]);
  return [...days.values()].map((day) => computeMetrics({ rollups: day }));
}

/**
 * The Week readout (D20). Like is compared with like: only this week's closed days count (today
 * is left out until it ends), each number is the mean of its daily values, and earlier weeks
 * contribute the same weekdays only (Monday to yesterday). With MIN_DAILY_POINTS_FOR_Z such days
 * over at least two earlier weeks it ranks numbers by robust z-score against those daily values;
 * otherwise by plain change against the same days last week; with neither it shows totals.
 */
export function weekReadout({ week, previousWeeks, today }: WeekInput): Readout {
  if (!week.some(hasData))
    return { state: 'empty', sentence: EMPTY['this week'], movers: [], method: null };
  const start = weekStart(week.find(hasData)?.day ?? today);
  // Days of this week before today: Monday to yesterday, or all seven once the week is over.
  const elapsed = weekDays(start).filter((day) => day < today).length;
  const closed = dailyValues(week, elapsed);
  const history = previousWeeks
    .slice(0, HISTORY_WEEKS)
    .map((rollups) => dailyValues(rollups, elapsed));
  if (closed.length === 0)
    return previousWeeks.slice(0, HISTORY_WEEKS).some((rollups) => rollups.some(hasData))
      ? uncompared('This week so far', week, 'steady', 'Comparisons start once today ends.')
      : uncompared('This week so far', week, 'first_week', 'Comparisons start next week.');
  const values = meanValues(closed);
  const points = history.flat();
  if (
    points.length >= MIN_DAILY_POINTS_FOR_Z &&
    history.filter((days) => days.length > 0).length >= 2
  )
    return finish('this week', week, {
      movers: toMovers(rankByRobustZ(values, points), values, MIN_MOVER_Z),
      method: 'robust_z',
      comparedWith: 'usual',
    });
  const lastWeek = history[0] ?? [];
  if (lastWeek.length === 0)
    return uncompared('This week so far', week, 'first_week', 'Comparisons start next week.');
  return finish('this week', week, {
    movers: toMovers(rankByChange(values, meanValues(lastWeek)), values, MIN_MOVER_CHANGE),
    method: 'week_over_week',
    comparedWith: 'last week',
  });
}
