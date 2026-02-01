import type { Mode } from '@neuralfeed/core/domain';

// Copied, not imported: core/domain.ts builds its zod schemas on import, which would put zod
// (about 50 kB gzipped) on every route. modes.test.ts checks these against the core.
export const MODES = [
  'create',
  'deep_read',
  'learn',
  'scroll',
  'watch',
  'communicate',
  'other',
] as const satisfies readonly Mode[];
const ACTIVE_MODES: readonly Mode[] = ['create', 'deep_read', 'learn'];

/** How the UI names and defines each mode; order is MODES, and colour carries no verdict. */
export const MODE_INFO: Readonly<Record<Mode, { name: string; definition: string }>> = {
  create: {
    name: 'Create',
    definition:
      'Typing or editing in a page. Only the count of keystrokes is kept, never what you typed.',
  },
  deep_read: {
    name: 'Deep read',
    definition: 'A long text page on screen for 2 minutes or more, scrolled at a reading pace.',
  },
  learn: {
    name: 'Learn',
    definition: 'Courses, reference and documentation sites, on screen for 30 seconds or more.',
  },
  scroll: {
    name: 'Scroll',
    definition: 'Feeds: the 6 platforms, plus other infinite-scroll pages.',
  },
  watch: { name: 'Watch', definition: 'A video playing in the tab you were on.' },
  communicate: { name: 'Communicate', definition: 'Mail, chat and meetings.' },
  other: { name: 'Other', definition: 'Everything else, such as shopping or settings pages.' },
};

export const isActiveMode = (mode: Mode): boolean => ACTIVE_MODES.includes(mode);

/** The mode's colour token; tokens use kebab case (deep_read is --mode-deep-read). */
export const modeColor = (mode: Mode): string => `var(--mode-${mode.replace('_', '-')})`;

export type { Mode };

/** A stretch of a feed day in one mode. Times are minutes after the 04:00 rollover. */
export interface DaySpan {
  start: number;
  end: number;
  mode: Mode;
  /** Registrable domain or desktop app name. */
  site: string;
}

/** Time in each mode, in ms, from spans: what the day strip's scrubbed stretch recomputes. */
export function msByMode(spans: readonly DaySpan[]): Record<Mode, number> {
  const out = Object.fromEntries(MODES.map((m) => [m, 0])) as Record<Mode, number>;
  for (const s of spans) out[s.mode] += (s.end - s.start) * 60_000;
  return out;
}
