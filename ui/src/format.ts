import { formatDuration, formatShare } from '@neuralfeed/core/labels';
import { DAY_ROLLOVER_HOUR } from '@neuralfeed/core/time';

/** Every figure the UI shows goes through here or through @neuralfeed/core/labels. */
export { formatDuration as duration, formatShare as share };

const MINUTE = 60_000;

/** Words for screen readers: "6 hours 52 minutes". */
export function durationSpoken(ms: number): string {
  const total = Math.round(ms / MINUTE);
  const h = Math.floor(total / 60);
  const m = total % 60;
  const hs = h === 1 ? '1 hour' : `${h} hours`;
  const mins = m === 1 ? '1 minute' : `${m} minutes`;
  if (h === 0) return mins;
  return m === 0 ? hs : `${hs} ${mins}`;
}

export type Direction = 'up' | 'down' | 'flat';

/** A change shown neutrally: direction is information, not a verdict (D31). */
export interface Delta {
  direction: Direction;
  /** Short form for the figure, such as "39 min" or "7 pts". */
  amount: string;
  /** Full sentence for assistive tech and tooltips. */
  spoken: string;
}

export function durationDelta(nowMs: number, beforeMs: number, versus = 'the week before'): Delta {
  const d = Math.round((nowMs - beforeMs) / MINUTE);
  if (d === 0) return { direction: 'flat', amount: 'same', spoken: `Same as ${versus}` };
  const abs = Math.abs(d) * MINUTE;
  return {
    direction: d > 0 ? 'up' : 'down',
    amount: formatDuration(abs),
    spoken: `${durationSpoken(abs)} ${d > 0 ? 'more' : 'less'} than ${versus}`,
  };
}

/** Shares from 0 to 1; the change is in whole percentage points. */
export function shareDelta(now: number, before: number, versus = 'the week before'): Delta {
  const d = Math.round(now * 100) - Math.round(before * 100);
  if (d === 0) return { direction: 'flat', amount: 'same', spoken: `Same share as ${versus}` };
  const abs = Math.abs(d);
  return {
    direction: d > 0 ? 'up' : 'down',
    amount: `${abs} ${abs === 1 ? 'pt' : 'pts'}`,
    spoken: `${abs} ${abs === 1 ? 'percentage point' : 'percentage points'} ${d > 0 ? 'higher' : 'lower'} than ${versus}`,
  };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "23:41" for a time in minutes after the 04:00 rollover. */
export function clock(minuteOfFeedDay: number): string {
  const m = Math.round(minuteOfFeedDay);
  return `${pad((Math.floor(m / 60) + DAY_ROLLOVER_HOUR) % 24)}:${pad(m % 60)}`;
}

/** "08:00" for the hour index counted from the 04:00 rollover. */
export function hourLabel(hourOfFeedDay: number): string {
  return `${pad((Math.floor(hourOfFeedDay) + DAY_ROLLOVER_HOUR) % 24)}:00`;
}
