import { weekReadout } from '@neuralfeed/core/readout';
import type { DailyRollup } from '@neuralfeed/core/domain';
import { addDays, type DayKey } from '@neuralfeed/core/time';
import type { DataSource } from '../data';
import { coverageOf, weekStart } from '../dashboard/model';

/** Weeks of history the readout and the trend look at. */
export const HISTORY_WEEKS = 4;

/** The week a route asks for (`?w=`), as its Monday; this week when absent or malformed. */
export function chosenWeek(param: string | null, today: DayKey): DayKey {
  const current = weekStart(today);
  if (!param || !/^\d{4}-\d{2}-\d{2}$/.test(param)) return current;
  const start = weekStart(param as DayKey);
  return start > current ? current : start;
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
  const coverage = coverageOf(week);
  return {
    live,
    settings: { ...settings, coverage },
    start,
    end,
    week,
    previousWeeks,
    spans,
    readout,
  };
}

export type WeekData = Awaited<ReturnType<typeof loadWeek>>;
