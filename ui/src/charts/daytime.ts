import { addDays, dayStart, hourOfDay, minuteOfDay, type DayKey } from '@neuralfeed/core/time';

const HOUR = 3_600_000;

/**
 * One feed day in absolute time: from 04:00 local to the next 04:00, so a daylight-saving day is
 * 23 or 25 hours long and every span on it keeps its true length.
 */
export interface FeedDay {
  start: number;
  end: number;
  timeZone: string;
}

export function feedDay(day: DayKey, timeZone: string): FeedDay {
  return { start: dayStart(day, timeZone), end: dayStart(addDays(day, 1), timeZone), timeZone };
}

/**
 * The first instant in the day at a local wall-clock minute (23:00 is 1380), or undefined when a
 * daylight-saving jump skips it.
 */
export function localInstant(day: FeedDay, localMinute: number): number | undefined {
  const hour = Math.floor(localMinute / 60);
  for (let t = day.start; t < day.end; t += HOUR) {
    if (hourOfDay(t, day.timeZone) === hour) return t + (localMinute % 60) * 60_000;
  }
  return undefined;
}

/** Whole local hours from `from` to `to` whose distance from the 04:00 rollover is a multiple of `step` hours. */
export function hourTicks(day: FeedDay, from: number, to: number, step: number): number[] {
  const ticks: number[] = [];
  for (let t = day.start; t <= day.end; t += HOUR) {
    if (t < from || t > to) continue;
    if ((hourOfDay(t, day.timeZone) - 4 + 24) % step === 0) ticks.push(t);
  }
  return ticks;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "14:20" for an instant, in the day's time zone. */
export function clockAt(ts: number, timeZone: string): string {
  const m = minuteOfDay(ts, timeZone);
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}
