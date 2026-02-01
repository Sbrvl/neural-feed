import { weekReadout } from '@neuralfeed/core/readout';
import type { DailyRollup } from '@neuralfeed/core/domain';
import { addDays, type DayKey } from '@neuralfeed/core/time';
import type { DataSource, DayRange } from '../data';
import type { DaySpan } from '../modes';
import type { Delta } from '../format';
import {
  coverageOf,
  feedRollups,
  metrics,
  siteTimes,
  sourceShares,
  totals,
  weekStart,
  type SiteTime,
} from '../dashboard/model';

/** Weeks of history the readout and the trend look at. */
export const HISTORY_WEEKS = 4;

/** The week a route asks for (`?w=`), as its Monday; this week when absent or malformed. */
export function chosenWeek(param: string | null, today: DayKey): DayKey {
  const current = weekStart(today);
  if (!param || !/^\d{4}-\d{2}-\d{2}$/.test(param)) return current;
  const start = weekStart(param as DayKey);
  return start > current ? current : start;
}

/** Time per site and app: the host's totals where it has them, otherwise summed from spans. */
export function siteTimesOf(
  source: DataSource,
  range: DayRange,
  spans: ReadonlyMap<DayKey, readonly DaySpan[]>,
): Promise<SiteTime[]> {
  return source.getSiteTimes?.(range) ?? Promise.resolve(siteTimes([...spans.values()].flat()));
}

/** Everything the Week screens read for one week: its rollups and spans, and four weeks before. */
export async function loadWeek(source: DataSource, param: string | null) {
  const [live, settings] = await Promise.all([source.getTodayLive(), source.getSettings()]);
  const start = chosenWeek(param, live.day);
  const end = addDays(start, 6);
  const historyFrom = addDays(start, -7 * HISTORY_WEEKS);
  const [week, history, spans] = await Promise.all([
    source.getRollups({ from: start, to: end }, 'all'),
    source.getRollups({ from: historyFrom, to: addDays(start, -1) }, 'all'),
    source.getSpans({ from: start, to: end }),
  ]);
  // Newest first: previousWeeks[0] is last week.
  const previousWeeks: DailyRollup[][] = Array.from({ length: HISTORY_WEEKS }, (_, i) => {
    const from = addDays(start, -7 * (i + 1));
    const to = addDays(from, 6);
    return history.filter((r) => r.day >= from && r.day <= to);
  });
  const readout = weekReadout({ week, previousWeeks, today: live.day });
  const sites = await siteTimesOf(source, { from: start, to: end }, spans);
  const coverage = coverageOf(week);
  return {
    live,
    settings: { ...settings, coverage },
    start,
    end,
    week,
    previousWeeks,
    spans,
    sites,
    readout,
  };
}

export type WeekData = Awaited<ReturnType<typeof loadWeek>>;

// Shared by the Week screen and its drill-downs, which load apart from it.

export type WeekDrill = 'modes' | 'focus' | 'topics' | 'weeks';
export const DRILLS: readonly { id: WeekDrill; label: string }[] = [
  { id: 'modes', label: 'Modes' },
  { id: 'focus', label: 'Focus blocks' },
  { id: 'topics', label: 'Topics' },
  { id: 'weeks', label: 'Four weeks' },
];

export const countDelta = (now: number, before: number, unit: string, units: string): Delta => {
  const d = Math.round(now) - Math.round(before);
  if (d === 0) return { direction: 'flat', amount: 'same', spoken: 'Same as the week before' };
  const abs = Math.abs(d);
  const word = abs === 1 ? unit : units;
  return {
    direction: d > 0 ? 'up' : 'down',
    amount: `${String(abs)} ${word}`,
    spoken: `${String(abs)} ${word} ${d > 0 ? 'more' : 'fewer'} than the week before`,
  };
};

/** A null metric reads as an en dash, never as 0. */
export const dash = <T>(v: T | null, format: (v: T) => string) => (v === null ? '–' : format(v));

/** A comparison only when both weeks have the number. */
export const both = <R>(
  now: number | null,
  before: number | null,
  f: (a: number, b: number) => R,
) => (now === null || before === null ? undefined : f(now, before));

/** The week's headline numbers from its rollups. */
export function figures(rollups: readonly DailyRollup[]) {
  const all = metrics(rollups);
  const feeds = feedRollups(rollups);
  const t = totals(rollups);
  return {
    active: all.active_share,
    focusBlocks: all.focus_blocks,
    switches: all.switches_per_hour === null ? null : Math.round(all.switches_per_hour),
    chosen: metrics(feeds).chosen_for_you,
    afterBedtime: all.after_bedtime,
    attended: t.attendedMs,
    byMode: t.msByMode,
    feedMs: totals(feeds).attendedMs,
    sources: sourceShares(totals(feeds).msBySource),
  };
}
