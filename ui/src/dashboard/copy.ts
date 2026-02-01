import { FOCUS_BLOCK_MS } from '@neuralfeed/core/constants';

/** One-sentence definitions, one tap away from every number (D31). */
export const DEFINITIONS = {
  active: 'Share of time on screen spent creating, deep reading or learning.',
  focus: `Stretches of ${FOCUS_BLOCK_MS / 60_000} minutes or more creating, deep reading or learning, with gaps under 60 seconds.`,
  switches: 'Changes between modes that last at least 30 seconds, per hour on screen.',
  chosen:
    'Share of feed time spent on posts you didn’t follow or search for (suggested or sponsored).',
  bedtime: 'Time on screen after the bedtime you set.',
  feedTime: 'Time a feed was on screen while you were active.',
  quickSkips: 'Share of feed posts you moved past within 3 seconds.',
  longest: 'Your longest continuous time in one feed.',
  onScreen: 'Time a page was visible and you were active, from mouse, keys or a playing video.',
} as const;

/** Where the figures come from: the extension counts Chrome; the Mac app counts every app (D44). */
export type Coverage = 'browser' | 'mac';
export const COVERAGE_LABEL: Readonly<Record<Coverage, string>> = {
  browser: 'in Chrome',
  mac: 'whole Mac',
};

/** Week one sets expectations instead of streaks: what arrives on which day. */
export const FIRST_WEEK_ARC = [
  { day: 1, title: 'Live count', body: 'The toolbar icon counts your first 10 minutes.' },
  { day: 2, title: 'First Today readout', body: 'A full day, sorted into modes.' },
  { day: 3, title: 'First focus blocks', body: 'Which stretches ran 25 minutes or more.' },
  { day: 5, title: 'First feed insight', body: 'How much of each feed was chosen for you.' },
  { day: 7, title: 'First week readout', body: 'Seven days side by side.' },
] as const;

/** The first-week day the feed insight arrives; its tiles wait until then. */
export const FEED_INSIGHT_DAY = 5;
