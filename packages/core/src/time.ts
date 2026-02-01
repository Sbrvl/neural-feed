/** A feed day, `YYYY-MM-DD`. It runs from 04:00 local time to 04:00 the next morning. */
export type DayKey = `${number}-${number}-${number}`;

/** Local hour at which one feed day ends and the next begins, so late-night scrolling counts with the evening before. */
export const DAY_ROLLOVER_HOUR = 4;

export const DAY_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const MS_PER_DAY = 86_400_000;

interface WallClock {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      hourCycle: 'h23',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

/** The wall-clock reading in `timeZone` at instant `ts`. Throws a RangeError for an unknown zone or a non-finite time. */
function wallClock(ts: number, timeZone: string): WallClock {
  const parts = formatterFor(timeZone).formatToParts(ts);
  const field = (type: Intl.DateTimeFormatPartTypes): number => {
    const value = Number(parts.find((part) => part.type === type)?.value);
    if (!Number.isInteger(value)) throw new RangeError(`No ${type} for ${ts} in ${timeZone}.`);
    return value;
  };
  return {
    year: field('year'),
    month: field('month'),
    day: field('day'),
    hour: field('hour'),
    minute: field('minute'),
  };
}

function formatDay(utcMidnight: number): DayKey {
  return new Date(utcMidnight).toISOString().slice(0, 10) as DayKey;
}

/**
 * The feed day an instant belongs to, in the user's time zone (an IANA name such as
 * `Europe/Paris`). Uses the local wall clock, so DST changes never move the 04:00 rollover.
 */
export function dayKey(ts: number, timeZone: string): DayKey {
  const { year, month, day, hour } = wallClock(ts, timeZone);
  const shift = hour < DAY_ROLLOVER_HOUR ? 1 : 0;
  return formatDay(Date.UTC(year, month - 1, day - shift));
}

/** Local hour of the day, 0 to 23, for the hour-of-day drill-down. */
export function hourOfDay(ts: number, timeZone: string): number {
  return wallClock(ts, timeZone).hour;
}

/** Local minutes since midnight, 0 to 1439, for comparing with a bedtime such as 23:30. */
export function minuteOfDay(ts: number, timeZone: string): number {
  const { hour, minute } = wallClock(ts, timeZone);
  return hour * 60 + minute;
}

/**
 * The first instant of a feed day: 04:00 local time on `day`, or the first instant after it
 * when a DST jump skips 04:00. Sessions and visits are split here so each belongs to one day.
 */
export function dayStart(day: DayKey, timeZone: string): number {
  if (!DAY_KEY_PATTERN.test(day)) throw new RangeError(`Not a day key: ${day}`);
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  // Local 04:00 lies within 14 hours of 04:00 UTC in every zone; dayKey only moves forward in time.
  let low = Date.UTC(year, month - 1, date, DAY_ROLLOVER_HOUR) - 15 * 3_600_000;
  let high = low + 30 * 3_600_000;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (dayKey(middle, timeZone) >= day) high = middle;
    else low = middle;
  }
  return high;
}

/** The day `days` after `day` (before it when negative). */
export function addDays(day: DayKey, days: number): DayKey {
  if (!DAY_KEY_PATTERN.test(day)) throw new RangeError(`Not a day key: ${day}`);
  if (!Number.isInteger(days)) throw new RangeError(`Not a whole number of days: ${days}`);
  // The pattern above guarantees three numeric fields.
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  return formatDay(Date.UTC(year, month - 1, date) + days * MS_PER_DAY);
}
