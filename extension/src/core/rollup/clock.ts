import { DAY_ROLLOVER_HOUR, minuteOfDay } from '../time';

const MINUTE_MS = 60_000;
const QUARTER_HOUR_MS = 15 * MINUTE_MS;
const MINUTES_PER_DAY = 1_440;
/** The feed day's rollover as a local minute of the day (04:00). */
export const ROLLOVER_MINUTE = DAY_ROLLOVER_HOUR * 60;
/** Bedtime when the user has not set one: 23:00. */
export const DEFAULT_BEDTIME_MINUTE = 23 * 60;

/** A piece of an interval that stays inside one local hour and on one side of every cut. */
export interface LocalSlice {
  startedAt: number;
  ms: number;
  /** Local hour of the day, 0 to 23. */
  hour: number;
  /** Local minute of the day at the slice's start, 0 to 1439. */
  minute: number;
}

const mod = (value: number, by: number) => ((value % by) + by) % by;

/**
 * Cuts [startedAt, endedAt) at every local hour and at each local minute of the day in `cuts`.
 * DST-safe: it also cuts at every UTC quarter hour, because every current UTC offset and every
 * DST change falls on one, so the local clock runs evenly inside a slice.
 */
export function localSlices(
  startedAt: number,
  endedAt: number,
  timeZone: string,
  cuts: readonly number[] = [],
): LocalSlice[] {
  const slices: LocalSlice[] = [];
  let at = startedAt;
  while (at < endedAt) {
    const minute = minuteOfDay(at, timeZone);
    let minutesToCut = 60 - (minute % 60);
    for (const cut of cuts) {
      const ahead = mod(cut - minute, MINUTES_PER_DAY);
      if (ahead > 0 && ahead < minutesToCut) minutesToCut = ahead;
    }
    const nextCut = at - mod(at, MINUTE_MS) + minutesToCut * MINUTE_MS;
    const nextQuarter = at - mod(at, QUARTER_HOUR_MS) + QUARTER_HOUR_MS;
    const end = Math.min(endedAt, nextCut, nextQuarter);
    slices.push({ startedAt: at, ms: end - at, hour: Math.floor(minute / 60), minute });
    at = end;
  }
  return slices;
}

/**
 * True when a local minute of the day falls between bedtime and the 04:00 rollover, so the
 * window belongs to the evening before. A bedtime after midnight (say 01:00) gives 01:00-04:00.
 */
export function isAfterBedtime(minute: number, bedtimeMinute: number): boolean {
  return bedtimeMinute >= ROLLOVER_MINUTE
    ? minute >= bedtimeMinute || minute < ROLLOVER_MINUTE
    : minute >= bedtimeMinute && minute < ROLLOVER_MINUTE;
}

/** Throws unless `minute` is a whole local minute of the day. */
export function assertMinuteOfDay(minute: number): void {
  if (!Number.isInteger(minute) || minute < 0 || minute >= MINUTES_PER_DAY)
    throw new RangeError(`Not a minute of the day: ${minute}`);
}
