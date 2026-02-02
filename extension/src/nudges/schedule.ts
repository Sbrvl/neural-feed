import { addDays, minuteOfDay } from '@neuralfeed/core/time';
import { calendarDay, localInstant } from '../focus/rules';
import type { QuietHours } from './schema';

const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

/**
 * The first instant after `now` whose local wall clock reads `time` on one of `days` (0 is
 * Sunday). DST-safe: in a spring-forward gap it is the first instant after the jump, and in a
 * repeated autumn hour the first reading only, so it fires once.
 */
export function nextOccurrence(
  days: readonly number[],
  time: string,
  now: number,
  timeZone: string,
): number | null {
  const today = calendarDay(now, timeZone);
  // Eight days: today's time may have passed, and the same weekday comes round a week later.
  for (let offset = 0; offset <= 7; offset++) {
    const day = addDays(today, offset);
    if (!days.includes(weekday(day))) continue;
    const at = localInstant(day, time, timeZone);
    if (at > now) return at;
  }
  return null;
}

/** True when `now` falls inside quiet hours, which may cross midnight. */
export function inQuietHours(quiet: QuietHours | null, now: number, timeZone: string): boolean {
  if (quiet === null) return false;
  const minute = minuteOfDay(now, timeZone);
  const [start, end] = [toMinutes(quiet.start), toMinutes(quiet.end)];
  return start < end ? start <= minute && minute < end : minute >= start || minute < end;
}
