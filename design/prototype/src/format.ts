/** Formatting for figures. Every figure the UI shows goes through here. */

export function splitMinutes(total: number): { h: number; m: number } {
  return { h: Math.floor(total / 60), m: Math.round(total % 60) };
}

/** "6 h 52 min", "48 min", "0 min". */
export function minutes(total: number): string {
  const { h, m } = splitMinutes(total);
  if (h === 0) return m + '\u00a0min';
  // Non-breaking spaces: a duration never wraps across lines.
  return m === 0 ? h + '\u00a0h' : h + '\u00a0h\u00a0' + m + '\u00a0min';
}

/** Words for screen readers: "6 hours 52 minutes". */
export function minutesSpoken(total: number): string {
  const { h, m } = splitMinutes(total);
  const hs = h === 1 ? '1 hour' : h + ' hours';
  const ms = m === 1 ? '1 minute' : m + ' minutes';
  if (h === 0) return ms;
  return m === 0 ? hs : hs + ' ' + ms;
}

export const percent = (share: number): string => Math.round(share * 100) + '%';

export type Direction = 'up' | 'down' | 'flat';

export interface Delta {
  direction: Direction;
  /** Short form for the figure, e.g. "39 min" or "7 pts". */
  amount: string;
  /** Full sentence for assistive tech and tooltips. */
  spoken: string;
}

export function minutesDelta(now: number, before: number): Delta {
  const d = Math.round(now - before);
  if (d === 0) return { direction: 'flat', amount: 'same', spoken: 'Same as the week before' };
  const abs = Math.abs(d);
  return {
    direction: d > 0 ? 'up' : 'down',
    amount: minutes(abs),
    spoken: minutesSpoken(abs) + (d > 0 ? ' more' : ' less') + ' than the week before',
  };
}

export function shareDelta(now: number, before: number): Delta {
  const d = Math.round(now * 100) - Math.round(before * 100);
  if (d === 0) return { direction: 'flat', amount: 'same', spoken: 'Same share as the week before' };
  const abs = Math.abs(d);
  const unit = abs === 1 ? 'pt' : 'pts';
  return {
    direction: d > 0 ? 'up' : 'down',
    amount: abs + '\u00a0' + unit,
    spoken: abs + (abs === 1 ? ' percentage point' : ' percentage points') + (d > 0 ? ' higher' : ' lower') + ' than the week before',
  };
}
