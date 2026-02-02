import { ACTIVE_MODES, MODES, type Mode } from './api';

/** Days roll over at 04:00, as in the extension, so a late night counts towards its day. */
export const DAY_ROLLOVER_HOUR = 4;

/** The start of the day `now` belongs to, in local time. */
export function dayStart(now: Date): number {
  const start = new Date(now);
  start.setHours(DAY_ROLLOVER_HOUR, 0, 0, 0);
  if (now < start) start.setDate(start.getDate() - 1);
  return start.getTime();
}

export const MODE_LABELS: Record<Mode, string> = {
  create: 'Create',
  deep_read: 'Deep read',
  learn: 'Learn',
  scroll: 'Scroll',
  watch: 'Watch',
  communicate: 'Communicate',
  other: 'Other',
};

/** A duration as figure and unit pairs: 3 h 12 min, 12 min, or 0 min. */
export function durationParts(ms: number): [value: string, unit: string][] {
  if (ms > 0 && ms < 60_000) return [['<1', 'min']];
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return [[String(minutes), 'min']];
  return [
    [String(hours), 'h'],
    [String(minutes % 60), 'min'],
  ];
}

export function durationText(ms: number): string {
  return durationParts(ms)
    .map(([value, unit]) => `${value} ${unit}`)
    .join(' ');
}

/** Rows in mode order with their time, leaving out modes with none. */
export function modeRows(byMode: Partial<Record<Mode, number>>): { mode: Mode; ms: number }[] {
  return MODES.map((mode) => ({ mode, ms: byMode[mode] ?? 0 })).filter((row) => row.ms > 0);
}

export function totalMs(byMode: Partial<Record<Mode, number>>): number {
  return MODES.reduce((sum, mode) => sum + (byMode[mode] ?? 0), 0);
}

/** Share of time spent creating, deep reading or learning, 0 to 100, or null with no time. */
export function activeShare(byMode: Partial<Record<Mode, number>>): number | null {
  const total = totalMs(byMode);
  // Under a minute the share swings too much to mean anything.
  if (total < 60_000) return null;
  const active = ACTIVE_MODES.reduce((sum, mode) => sum + (byMode[mode] ?? 0), 0);
  return Math.round((active / total) * 100);
}

export function clockTime(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function dateLabel(now: Date): string {
  return now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

/** Chrome extension ids are 32 letters from a to p. */
export function isExtensionId(value: string): boolean {
  return /^[a-p]{32}$/.test(value.trim());
}

/** "Chrome", "Chrome and Brave", "Chrome, Brave and Edge". */
export function listJoin(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1) ?? ''}`;
}
