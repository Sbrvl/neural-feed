// Demo data for the prototype: one believable week, Mon 7 to Sun 13 December 2026,
// compared with the week before. Every derived figure is computed here, so the screens agree.

export type PlatformId = 'youtube' | 'tiktok' | 'instagram' | 'linkedin' | 'x' | 'reddit';
export type PermissionState = 'on' | 'off' | 'needs-permission';
export type Intention = 'check' | 'catch-up' | 'pass-time' | 'learn';
export type Format = 'Short video' | 'Long video' | 'Text' | 'Image' | 'Carousel' | 'Document' | 'Link' | 'Live';

export interface Platform {
  id: PlatformId;
  name: string;
  host: string;
  minutes: number;
  lastWeekMinutes: number;
  /** Share of labelled time on suggested or sponsored posts, 0-1. */
  chosen: number;
  sponsored: number;
  quickSkips: number;
  posts: number;
  sessions: number;
  insight: { headline: string; detail: string };
  /** The platform page's sentence: what the headline number doesn't already say. */
  detailSentence: string;
  formats: [Format, number][];
  topCreators: [string, number][];
  permission: PermissionState;
  termsNote: string;
}

/** What every feed integration does, said once where feeds are listed; a platform's termsNote differs only when it is an exception. */
export const FEED_NOTE = 'Reads the page you have open. Nudges appear as a small card you can dismiss.';

export const PLATFORMS: Platform[] = [
  {
    id: 'youtube', name: 'YouTube', host: 'youtube.com', minutes: 128, lastWeekMinutes: 141,
    chosen: 0.62, sponsored: 0.04, quickSkips: 0.33, posts: 214, sessions: 11,
    insight: { headline: 'Shorts were 64% of what you saw', detail: 'but 31% of your YouTube time. Long videos you searched for took the rest.' },
    detailSentence: 'Shorts were most of what you saw but under a third of the time. Long videos you searched for took the rest.',
    formats: [['Long video', 0.63], ['Short video', 0.31], ['Live', 0.06]],
    topCreators: [['@lena.builds', 22], ['@tacticsboard', 17], ['@slowroads', 9], ['@pantrylab', 7]],
    permission: 'on',
    termsNote: 'Reads the page you have open. Nudges appear as a small card you can dismiss.',
  },
  {
    id: 'tiktok', name: 'TikTok', host: 'tiktok.com', minutes: 96, lastWeekMinutes: 83,
    chosen: 0.94, sponsored: 0.07, quickSkips: 0.58, posts: 611, sessions: 9,
    insight: { headline: '94% came from For You', detail: 'Thursday’s 47-minute session started at 23:41 and is your longest this week.' },
    detailSentence: 'Almost all of it came from For You, and Thursday’s session ran from 23:41 to 00:28.',
    formats: [['Short video', 0.97], ['Live', 0.03]],
    topCreators: [['@fridgeraid', 13], ['@deskcomedy', 11], ['@kit.and.kettle', 6]],
    permission: 'on',
    termsNote: 'Reads the page you have open. Nudges appear as a small card you can dismiss.',
  },
  {
    id: 'instagram', name: 'Instagram', host: 'instagram.com', minutes: 71, lastWeekMinutes: 88,
    chosen: 0.71, sponsored: 0.11, quickSkips: 0.47, posts: 398, sessions: 14,
    insight: { headline: 'Reels were 72% of your Instagram time', detail: '58% of it from accounts you don’t follow.' },
    detailSentence: 'Reels took most of the time, and more than half came from accounts you don’t follow.',
    formats: [['Short video', 0.72], ['Carousel', 0.16], ['Image', 0.12]],
    topCreators: [['@deskcomedy', 6], ['@marta.draws', 5], ['@fieldnotes.cook', 4]],
    permission: 'on',
    termsNote: 'Reads the page you have open. Nudges appear as a small card you can dismiss.',
  },
  {
    id: 'linkedin', name: 'LinkedIn', host: 'linkedin.com', minutes: 58, lastWeekMinutes: 61,
    chosen: 0.61, sponsored: 0.12, quickSkips: 0.52, posts: 287, sessions: 13,
    insight: { headline: '61% was chosen for you', detail: '4 creators made half of it.' },
    detailSentence: 'You moved past 52% of posts within 3 seconds, mostly text posts.',
    formats: [['Text', 0.48], ['Image', 0.21], ['Document', 0.17], ['Short video', 0.14]],
    topCreators: [['@priya.writes', 12], ['@ops.daniel', 7], ['@hiringwithjo', 6], ['@growthnotes', 4]],
    permission: 'on',
    termsNote: 'Read-only. NeuralFeed never changes how LinkedIn looks; nudges arrive as system notifications.',
  },
  {
    id: 'x', name: 'X', host: 'x.com', minutes: 37, lastWeekMinutes: 49,
    chosen: 0.81, sponsored: 0.09, quickSkips: 0.55, posts: 342, sessions: 10,
    insight: { headline: 'The For You tab took 81% of your X time', detail: 'You moved past 55% of posts within 3 seconds.' },
    detailSentence: 'Most of the time was on the For You tab, where you moved past more than half the posts quickly.',
    formats: [['Text', 0.58], ['Image', 0.24], ['Short video', 0.12], ['Link', 0.06]],
    topCreators: [['@kernelpanic', 5], ['@ruthmakes', 3]],
    permission: 'on',
    termsNote: 'Reads the page you have open. Nudges appear as a small card you can dismiss.',
  },
  {
    id: 'reddit', name: 'Reddit', host: 'reddit.com', minutes: 22, lastWeekMinutes: 29,
    chosen: 0.29, sponsored: 0.05, quickSkips: 0.24, posts: 96, sessions: 6,
    insight: { headline: '71% came from subreddits you joined', detail: 'The most chosen-by-you feed this week.' },
    detailSentence: 'Most of it came from subreddits you joined. Tracking has been paused since Chrome access was removed on Dec 11.',
    formats: [['Text', 0.52], ['Link', 0.22], ['Image', 0.18], ['Long video', 0.08]],
    topCreators: [['r/espresso', 6], ['r/learnprogramming', 4]],
    permission: 'needs-permission',
    termsNote: 'Reads the page you have open. Nudges appear as a small card you can dismiss.',
  },
];

export const platformById = (id: string): Platform | undefined => PLATFORMS.find((p) => p.id === id);

export const WEEK = {
  number: 50,
  start: '2026-12-07',
  label: 'Dec 7 – 13',
  longLabel: 'Monday 7 to Sunday 13 December',
  previousLabel: 'Nov 30 – Dec 6',
  feedMinutes: 397,
  lastWeekFeedMinutes: 451,
  chosen: 0.71,
  lastWeekChosen: 0.64,
  quickSkips: 0.46,
  lastWeekQuickSkips: 0.43,
  longestSession: 47,
  lastWeekLongestSession: 33,
  longestSessionNote: 'TikTok, Thursday from 23:41',
  afterBedtime: 93,
  lastWeekAfterBedtime: 61,
  bedtime: '23:00',
  sentence: '54 minutes less than last week, but more of it was chosen for you, mostly short video.',
  posts: 1948,
  sessions: 63,
  unknownSourceShare: 0.06,
};

export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

/** Daily values for the week, Monday first. */
export const DAILY = {
  feedMinutes: [52, 48, 61, 73, 71, 54, 38],
  chosen: [0.66, 0.64, 0.7, 0.81, 0.74, 0.69, 0.61],
  quickSkips: [0.41, 0.42, 0.45, 0.53, 0.48, 0.46, 0.39],
  longestSession: [18, 14, 22, 47, 31, 26, 12],
  afterBedtime: [9, 0, 0, 47, 11, 26, 0],
};

export interface Topic { name: string; share: number; token: string }
/** Shares of classified time. Unclassified time is reported separately. */
export const TOPICS: Topic[] = [
  { name: 'Tech and AI', share: 0.22, token: '--topic-1' },
  { name: 'Comedy', share: 0.17, token: '--topic-2' },
  { name: 'Careers', share: 0.14, token: '--topic-3' },
  { name: 'Football', share: 0.12, token: '--topic-4' },
  { name: 'Cooking', share: 0.09, token: '--topic-5' },
  { name: 'Other', share: 0.26, token: '--topic-other' },
];
export const LAST_WEEK_TOPICS: Record<string, number> = { 'Tech and AI': 0.2, Comedy: 0.13, Careers: 0.15, Football: 0.16, Cooking: 0.08, Other: 0.28 };
export const UNCLASSIFIED_SHARE = 0.14;
export const OTHER_TOPICS = ['Music', 'Gaming', 'Fitness', 'Personal finance', 'Travel', 'Design', 'News and politics', 'Science'];

export const CREATORS: { handle: string; platform: PlatformId; minutes: number }[] = [
  { handle: '@lena.builds', platform: 'youtube', minutes: 22 },
  { handle: '@tacticsboard', platform: 'youtube', minutes: 17 },
  { handle: '@deskcomedy', platform: 'tiktok', minutes: 17 },
  { handle: '@fridgeraid', platform: 'tiktok', minutes: 13 },
  { handle: '@priya.writes', platform: 'linkedin', minutes: 12 },
];
export const OTHER_CREATOR_COUNT = 1187;

export const FORMATS: [Format, number, number][] = [
  // format, this week share, last week share
  ['Short video', 0.34, 0.29],
  ['Long video', 0.22, 0.27],
  ['Text', 0.15, 0.15],
  ['Image', 0.1, 0.11],
  ['Carousel', 0.08, 0.07],
  ['Document', 0.04, 0.04],
  ['Link', 0.04, 0.05],
  ['Live', 0.03, 0.02],
];

/** Minutes by hour of day for the week. Index 0 is 04:00, when days roll over. */
export const HOURS: number[] = [0, 0, 2, 14, 22, 9, 6, 8, 35, 19, 7, 9, 11, 18, 24, 27, 26, 42, 40, 65, 28, 0, 0, 0];

/** Index of the hour the bedtime falls in (23:00). */
export const BEDTIME_INDEX = 19;

/** Minutes after bedtime by day and hour, from the sessions that ran late. */
const NIGHT: Record<number, number[]> = { 0: [9, 0, 0], 3: [19, 28, 0], 4: [11, 0, 0], 5: [26, 0, 0] };

/** Minutes by day (Monday first) and hour (from 04:00). Rows add up to the daily totals. */
export const DAY_HOURS: number[][] = DAILY.feedMinutes.map((dayTotal, d) => {
  const night = NIGHT[d] ?? [0, 0, 0];
  const dayPart = dayTotal - night.reduce((a, b) => a + b, 0);
  const daySum = HOURS.reduce((a, m, h) => (h >= 19 && h <= 21 ? a : a + m), 0);
  return HOURS.map((m, h) => (h >= 19 && h <= 21 ? (night[h - 19] ?? 0) : Math.round((m * dayPart) / daySum)));
});
export const hourLabel = (i: number): string => String((i + 4) % 24).padStart(2, '0') + ':00';

export interface Session {
  day: (typeof DAYS)[number];
  date: string;
  platform: PlatformId;
  start: string;
  end: string;
  minutes: number;
  posts: number;
  chosen: number;
  intention?: Intention;
}

export const SESSIONS: Session[] = [
  { day: 'Sun', date: 'Dec 13', platform: 'youtube', start: '21:12', end: '21:39', minutes: 27, posts: 31, chosen: 0.48, intention: 'learn' },
  { day: 'Sun', date: 'Dec 13', platform: 'reddit', start: '10:04', end: '10:16', minutes: 12, posts: 22, chosen: 0.21 },
  { day: 'Sat', date: 'Dec 12', platform: 'tiktok', start: '23:18', end: '23:44', minutes: 26, posts: 168, chosen: 0.96, intention: 'pass-time' },
  { day: 'Sat', date: 'Dec 12', platform: 'instagram', start: '13:02', end: '13:15', minutes: 13, posts: 74, chosen: 0.69 },
  { day: 'Fri', date: 'Dec 11', platform: 'youtube', start: '22:40', end: '23:11', minutes: 31, posts: 18, chosen: 0.71 },
  { day: 'Fri', date: 'Dec 11', platform: 'x', start: '08:12', end: '08:21', minutes: 9, posts: 84, chosen: 0.83, intention: 'catch-up' },
  { day: 'Thu', date: 'Dec 10', platform: 'tiktok', start: '23:41', end: '00:28', minutes: 47, posts: 293, chosen: 0.97, intention: 'pass-time' },
  { day: 'Thu', date: 'Dec 10', platform: 'linkedin', start: '12:31', end: '12:50', minutes: 19, posts: 140, chosen: 0.72, intention: 'check' },
  { day: 'Thu', date: 'Dec 10', platform: 'instagram', start: '18:05', end: '18:17', minutes: 12, posts: 66, chosen: 0.74 },
  { day: 'Wed', date: 'Dec 9', platform: 'youtube', start: '20:30', end: '20:52', minutes: 22, posts: 12, chosen: 0.41, intention: 'learn' },
  { day: 'Wed', date: 'Dec 9', platform: 'linkedin', start: '08:47', end: '08:58', minutes: 11, posts: 58, chosen: 0.55, intention: 'check' },
  { day: 'Tue', date: 'Dec 8', platform: 'instagram', start: '21:50', end: '22:04', minutes: 14, posts: 81, chosen: 0.7 },
  { day: 'Tue', date: 'Dec 8', platform: 'x', start: '12:20', end: '12:28', minutes: 8, posts: 71, chosen: 0.79 },
  { day: 'Mon', date: 'Dec 7', platform: 'tiktok', start: '22:51', end: '23:09', minutes: 18, posts: 117, chosen: 0.92 },
  { day: 'Mon', date: 'Dec 7', platform: 'linkedin', start: '09:02', end: '09:10', minutes: 8, posts: 39, chosen: 0.5, intention: 'check' },
];

export const INTENTIONS: { id: Intention; label: string }[] = [
  { id: 'check', label: 'Check something' },
  { id: 'catch-up', label: 'Catch up' },
  { id: 'pass-time', label: 'Pass time' },
  { id: 'learn', label: 'Learn' },
];
export const intentionLabel = (id: Intention): string => INTENTIONS.find((i) => i.id === id)?.label ?? id;

export interface Goal {
  id: string;
  label: string;
  scope: string;
  target: number;
  current: number;
  unit: 'min' | '%' | 'blocks';
  /** "over": aim to reach the target; "under": aim to stay below it. */
  direction: 'over' | 'under';
  period: 'today' | 'this week';
}

export const GOALS: Goal[] = [
  { id: 'active', label: 'Active share', scope: 'at least 40% a week', target: 40, current: 47, unit: '%', direction: 'over', period: 'this week' },
  // Today's values match TODAY_SPANS: 5 focus blocks, 21 min on tiktok.com.
  { id: 'focus', label: 'Focus blocks', scope: 'two a day', target: 2, current: 5, unit: 'blocks', direction: 'over', period: 'today' },
  { id: 'tiktok-daily', label: 'TikTok', scope: 'up to 30 min a day', target: 30, current: 21, unit: 'min', direction: 'under', period: 'today' },
  { id: 'bedtime', label: 'After bedtime', scope: 'up to 60 min a week', target: 60, current: 93, unit: 'min', direction: 'under', period: 'this week' },
];

export const SUGGESTED_GOAL = {
  title: 'Keep feed time after 23:00 under an hour next week',
  why: 'It was 93 minutes this week. 47 of them were one TikTok session on Thursday.',
};

/** Today, Saturday 19 December, as the popup shows it at 14:32. */
export const TODAY = {
  label: 'Saturday, Dec 19',
  time: '18:40',
  feedMinutes: 117,
  chosen: 0.73,
  // Same visits as TODAY_SPANS: youtube.com 14:02, instagram.com 08:55, tiktok.com 12:30, linkedin.com 18:22, x.com 16:35.
  byPlatform: [['youtube', 38], ['instagram', 25], ['tiktok', 21], ['linkedin', 18], ['x', 15]] as [PlatformId, number][],
  /** Mode changes lasting at least 30 s, per hour on screen (the core's rule). */
  switchesPerHour: 8,
  calmest: '15:20 to 16:35',
  activeTab: 'instagram' as PlatformId,
  currentSessionMinutes: 6,
};

/** First-week state: day three, four feeds on. */
export const FIRST_WEEK = {
  day: 3,
  feedMinutes: 134,
  chosen: 0.74,
  quickSkips: 0.44,
  longestSession: 29,
  afterBedtime: 12,
  switchesPerHour: 10,
  platforms: 4,
  sentence: 'Three days in: 2 h 14 min across four feeds, and 74% of it was chosen for you.',
};

/* ====================================================================================
 * Whole-browser scope (spec section 14): modes, the day as a timeline, sites.
 * ==================================================================================== */

export type Mode = 'create' | 'deep-read' | 'learn' | 'scroll' | 'watch' | 'communicate' | 'other';

export const MODES: { id: Mode; label: string; active: boolean; def: string }[] = [
  { id: 'create', label: 'Create', active: true, def: 'Typing or editing in a page. Only the count of keystrokes is kept, never what you typed.' },
  { id: 'deep-read', label: 'Deep read', active: true, def: 'A long text page on screen for 2 minutes or more, scrolled at a reading pace.' },
  { id: 'learn', label: 'Learn', active: true, def: 'Courses, reference and documentation sites, on screen for 30 seconds or more.' },
  { id: 'scroll', label: 'Scroll', active: false, def: 'Feeds: the six platforms, plus other infinite-scroll pages.' },
  { id: 'watch', label: 'Watch', active: false, def: 'A video playing in the tab you were on.' },
  { id: 'communicate', label: 'Communicate', active: false, def: 'Mail, chat and meetings.' },
  { id: 'other', label: 'Other', active: false, def: 'Everything else, such as shopping or settings pages.' },
];
export const modeLabel = (m: Mode): string => MODES.find((x) => x.id === m)?.label ?? m;
/** The mode as an activity, for sentences: "creating on github.com". */
export const modeVerb: Record<Mode, string> = {
  create: 'creating',
  'deep-read': 'deep reading',
  learn: 'learning',
  scroll: 'scrolling',
  watch: 'watching',
  communicate: 'in mail and chat',
  other: 'on other pages',
};
export const modeColor = (m: Mode): string => `var(--mode-${m})`;


/** A stretch of the day in one mode. Times are minutes after 04:00, when days roll over. */
export interface Span {
  start: number;
  end: number;
  mode: Mode;
  site: string;
  /** What the user said the visit was for, when the popup asked (feeds only). */
  intention?: Intention;
}

const t = (hhmm: string): number => {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  return ((h - 4 + 24) % 24) * 60 + m;
};
const span = (a: string, b: string, mode: Mode, site: string, intention?: Intention): Span => ({ start: t(a), end: t(b) === 0 ? 1440 : t(b), mode, site, intention });

/** Seven days, Monday first. Short gaps between spans are idle time. */
export const WEEK_DAYS: Span[][] = [
  // Mon
  [
    span('08:20', '08:46', 'communicate', 'mail.google.com'), span('08:46', '09:10', 'scroll', 'linkedin.com'), span('09:12', '10:40', 'create', 'github.com'),
    span('10:40', '11:05', 'communicate', 'app.slack.com'), span('11:05', '12:10', 'learn', 'developer.mozilla.org'), span('12:40', '13:05', 'scroll', 'x.com'),
    span('13:30', '15:02', 'create', 'docs.google.com'), span('15:02', '15:40', 'communicate', 'meet.google.com'), span('15:45', '16:30', 'other', 'amazon.co.uk'),
    span('16:30', '17:25', 'create', 'figma.com'), span('20:10', '21:05', 'watch', 'youtube.com'), span('22:51', '23:09', 'scroll', 'tiktok.com'),
  ],
  // Tue
  [
    span('07:58', '08:30', 'communicate', 'mail.google.com'), span('08:30', '08:52', 'deep-read', 'theatlantic.com'), span('09:48', '11:40', 'create', 'github.com'),
    span('11:40', '12:20', 'communicate', 'app.slack.com'), span('12:20', '12:28', 'scroll', 'x.com'), span('13:15', '14:20', 'learn', 'coursera.org'),
    span('14:20', '15:30', 'create', 'notion.so'), span('15:30', '16:10', 'other', 'calendar.google.com'), span('16:10', '17:00', 'communicate', 'meet.google.com'),
    span('19:30', '20:05', 'deep-read', 'aeon.co'), span('21:50', '22:04', 'scroll', 'instagram.com'), span('22:04', '22:45', 'watch', 'youtube.com'),
  ],
  // Wed
  [
    span('08:47', '08:58', 'scroll', 'linkedin.com'), span('09:00', '09:35', 'communicate', 'mail.google.com'), span('09:35', '10:20', 'learn', 'docs.python.org'),
    span('10:20', '10:45', 'other', 'chat.openai.com'), span('10:45', '12:05', 'create', 'github.com'), span('12:30', '13:10', 'scroll', 'instagram.com'),
    span('13:40', '14:55', 'communicate', 'meet.google.com'), span('14:55', '16:05', 'create', 'docs.google.com'), span('16:05', '16:40', 'deep-read', 'stratechery.com'),
    span('17:30', '18:00', 'other', 'bbc.co.uk'), span('20:30', '20:52', 'watch', 'youtube.com'), span('21:10', '21:55', 'learn', 'khanacademy.org'),
  ],
  // Thu
  [
    span('08:10', '08:40', 'communicate', 'mail.google.com'), span('08:40', '09:15', 'scroll', 'x.com'), span('09:20', '10:15', 'create', 'figma.com'),
    span('10:15', '10:40', 'communicate', 'app.slack.com'), span('10:40', '11:20', 'other', 'chat.openai.com'), span('12:31', '12:50', 'scroll', 'linkedin.com'),
    span('13:20', '14:10', 'communicate', 'meet.google.com'), span('14:10', '15:00', 'learn', 'developer.mozilla.org'), span('15:00', '15:45', 'create', 'github.com'),
    span('18:05', '18:17', 'scroll', 'instagram.com'), span('20:00', '21:30', 'watch', 'youtube.com'), span('23:41', '00:28', 'scroll', 'tiktok.com'),
  ],
  // Fri
  [
    span('08:12', '08:21', 'scroll', 'x.com'), span('09:05', '10:50', 'create', 'github.com'), span('10:50', '11:30', 'communicate', 'app.slack.com'),
    span('11:30', '12:15', 'deep-read', 'paulgraham.com'), span('12:15', '12:45', 'scroll', 'instagram.com'), span('13:30', '14:15', 'communicate', 'meet.google.com'),
    span('14:15', '15:10', 'learn', 'docs.rs'), span('15:10', '16:00', 'other', 'amazon.co.uk'), span('16:00', '16:30', 'scroll', 'reddit.com'),
    span('19:40', '20:30', 'watch', 'netflix.com'), span('21:00', '21:40', 'scroll', 'tiktok.com'), span('22:40', '23:11', 'watch', 'youtube.com'),
  ],
  // Sat
  [
    span('09:40', '10:10', 'scroll', 'instagram.com'), span('10:15', '11:05', 'deep-read', 'newyorker.com'), span('11:30', '12:00', 'other', 'airbnb.co.uk'),
    span('13:02', '13:15', 'scroll', 'instagram.com'), span('15:00', '16:20', 'create', 'github.com'), span('17:00', '17:40', 'watch', 'youtube.com'),
    span('21:30', '22:10', 'communicate', 'web.whatsapp.com'), span('23:18', '23:44', 'scroll', 'tiktok.com'),
  ],
  // Sun
  [
    span('10:04', '10:16', 'scroll', 'reddit.com'), span('10:30', '11:20', 'deep-read', 'longreads.com'), span('12:00', '12:40', 'learn', 'duolingo.com'),
    span('14:00', '14:30', 'other', 'ocado.com'), span('16:00', '16:45', 'create', 'notion.so'), span('19:00', '19:30', 'communicate', 'web.whatsapp.com'),
    span('21:12', '21:39', 'watch', 'youtube.com'),
  ],
];

/** Today, Saturday 19 December, at 18:40. */
export const TODAY_NOW = t('18:40');
export const TODAY_SPANS: Span[] = [
  span('08:42', '08:55', 'communicate', 'web.whatsapp.com'), span('08:55', '09:20', 'scroll', 'instagram.com', 'catch-up'), span('09:34', '10:02', 'deep-read', 'aeon.co'),
  span('10:05', '11:48', 'create', 'github.com'), span('11:48', '12:05', 'communicate', 'mail.google.com'), span('12:30', '12:51', 'scroll', 'tiktok.com', 'pass-time'),
  span('13:10', '13:58', 'learn', 'developer.mozilla.org'), span('14:02', '14:40', 'watch', 'youtube.com'), span('15:20', '16:35', 'create', 'figma.com'),
  span('16:35', '16:50', 'scroll', 'x.com'), span('17:05', '17:40', 'deep-read', 'stratechery.com'), span('17:45', '18:20', 'other', 'amazon.co.uk'),
  span('18:22', '18:40', 'scroll', 'linkedin.com', 'check'),
];

/** A typical Saturday: the median of the last four, drawn faintly behind today. */
export const TYPICAL_DAY: Span[] = [
  span('09:30', '10:20', 'scroll', 'instagram.com'), span('10:30', '11:40', 'deep-read', 'newyorker.com'), span('12:10', '12:40', 'other', 'amazon.co.uk'),
  span('13:00', '13:30', 'scroll', 'tiktok.com'), span('14:30', '16:00', 'create', 'github.com'), span('16:30', '17:30', 'watch', 'youtube.com'),
  span('19:00', '19:40', 'communicate', 'web.whatsapp.com'), span('21:00', '22:10', 'watch', 'netflix.com'), span('22:40', '23:30', 'scroll', 'tiktok.com'),
];

export function modeMinutes(spans: Span[]): Record<Mode, number> {
  const out = Object.fromEntries(MODES.map((m) => [m.id, 0])) as Record<Mode, number>;
  for (const s of spans) out[s.mode] += s.end - s.start;
  return out;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/**
 * Focus block: 25 minutes or more in one mode without a switch (spec section 14).
 * The prototype counts only active modes, so a long scroll is not called focus; see docs/design/system.md.
 */
export function summarise(spans: Span[]) {
  const mm = modeMinutes(spans);
  const total = sum(Object.values(mm));
  const active = sum(MODES.filter((m) => m.active).map((m) => mm[m.id]));
  const focus = spans.filter((s) => s.end - s.start >= 25 && MODES.find((m) => m.id === s.mode)?.active);
  const lengths = focus.map((s) => s.end - s.start);
  return {
    mm, total, active: total ? active / total : 0, activeMinutes: active,
    focusBlocks: focus.length, focusMinutes: sum(lengths), longestFocus: Math.max(0, ...lengths), focus,
  };
}

/** Minutes per mode last week, for comparisons. */
export const LAST_WEEK_MODES: Record<Mode, number> = {
  create: 781, 'deep-read': 176, learn: 341, scroll: 498, watch: 402, communicate: 612, other: 318,
};

const weekSummary = summarise(WEEK_DAYS.flat());
const lastTotal = sum(Object.values(LAST_WEEK_MODES));
const lastActive = (LAST_WEEK_MODES.create + LAST_WEEK_MODES['deep-read'] + LAST_WEEK_MODES.learn) / lastTotal;

export const DAYWEEK = {
  modes: weekSummary.mm,
  attended: weekSummary.total,
  lastAttended: lastTotal,
  active: weekSummary.active,
  lastActive,
  focusBlocks: weekSummary.focusBlocks,
  lastFocusBlocks: 19,
  focusMinutes: weekSummary.focusMinutes,
  longestFocus: weekSummary.longestFocus,
  longestFocusNote: 'Create on github.com, Tuesday from 09:48',
  switchesPerHour: 9,
  lastSwitchesPerHour: 11,
  switchesByDay: [10, 9, 11, 12, 9, 6, 5],
  /** Says what the figure can't: the rank and where the change came from. */
  sentence: 'Your most active week in eight, mostly 2 h more on github.com.',
};

export type SiteCategory =
  | 'Work tools' | 'Reference and docs' | 'Learning' | 'Long-form' | 'Social' | 'Video' | 'Communication'
  | 'AI assistants' | 'Shopping' | 'News' | 'Entertainment';

export interface Site {
  domain: string;
  category: SiteCategory;
  minutes: number;
  modes: Partial<Record<Mode, number>>;
  visits: number;
}

export const SITES: Site[] = [
  { domain: 'github.com', category: 'Work tools', minutes: 412, modes: { create: 0.78, learn: 0.14, other: 0.08 }, visits: 61 },
  { domain: 'mail.google.com', category: 'Communication', minutes: 176, modes: { communicate: 0.86, create: 0.14 }, visits: 94 },
  { domain: 'youtube.com', category: 'Video', minutes: 128, modes: { watch: 0.69, scroll: 0.31 }, visits: 23 },
  { domain: 'meet.google.com', category: 'Communication', minutes: 124, modes: { communicate: 1 }, visits: 9 },
  { domain: 'docs.google.com', category: 'Work tools', minutes: 121, modes: { create: 0.82, 'deep-read': 0.11, other: 0.07 }, visits: 18 },
  { domain: 'developer.mozilla.org', category: 'Reference and docs', minutes: 109, modes: { learn: 0.91, 'deep-read': 0.09 }, visits: 37 },
  { domain: 'tiktok.com', category: 'Social', minutes: 96, modes: { scroll: 1 }, visits: 12 },
  { domain: 'app.slack.com', category: 'Communication', minutes: 102, modes: { communicate: 0.74, create: 0.26 }, visits: 140 },
  { domain: 'figma.com', category: 'Work tools', minutes: 109, modes: { create: 0.88, other: 0.12 }, visits: 14 },
  { domain: 'instagram.com', category: 'Social', minutes: 71, modes: { scroll: 0.92, communicate: 0.08 }, visits: 19 },
  { domain: 'chat.openai.com', category: 'AI assistants', minutes: 65, modes: { create: 0.41, other: 0.59 }, visits: 22 },
  { domain: 'linkedin.com', category: 'Social', minutes: 58, modes: { scroll: 0.83, communicate: 0.17 }, visits: 17 },
  { domain: 'coursera.org', category: 'Learning', minutes: 65, modes: { learn: 0.84, watch: 0.16 }, visits: 3 },
  { domain: 'amazon.co.uk', category: 'Shopping', minutes: 95, modes: { other: 1 }, visits: 11 },
  { domain: 'theatlantic.com', category: 'Long-form', minutes: 22, modes: { 'deep-read': 0.86, other: 0.14 }, visits: 4 },
  { domain: 'x.com', category: 'Social', minutes: 37, modes: { scroll: 0.9, watch: 0.1 }, visits: 26 },
];

export const EXCLUDED: { label: string; kind: 'category' | 'domain'; note: string }[] = [
  { label: 'Banking and payments', kind: 'category', note: 'Excluded by default' },
  { label: 'Health', kind: 'category', note: 'Excluded by default' },
  { label: 'Adult', kind: 'category', note: 'Excluded by default' },
  { label: 'workday.com', kind: 'domain', note: 'Excluded by you on Dec 2' },
];

export const DESKTOP_COMPANION = { installed: false };

/* ====================================================================================
 * Focus tools (spec section 15, D40): site rules, hidden recommendations, focus sessions.
 * ==================================================================================== */

export type RuleKind = 'block' | 'limit' | 'schedule';
export interface SiteRule {
  id: string;
  domain: string;
  kind: RuleKind;
  /** Limit: minutes a day. */
  minutes?: number;
  /** Schedule: when the site is blocked. */
  days?: string;
  from?: string;
  to?: string;
  /** Times "Open for 5 minutes" was used this week. */
  overrides: number;
  inFocusSessions: boolean;
  usedToday?: number;
}

export const SITE_RULES: SiteRule[] = [
  { id: 'r1', domain: 'tiktok.com', kind: 'limit', minutes: 30, overrides: 1, inFocusSessions: true, usedToday: 21 },
  { id: 'r2', domain: 'x.com', kind: 'schedule', days: 'Weekdays', from: '09:00', to: '12:00', overrides: 2, inFocusSessions: true },
  { id: 'r3', domain: 'linkedin.com', kind: 'schedule', days: 'Weekdays', from: '09:00', to: '17:00', overrides: 0, inFocusSessions: true },
  { id: 'r4', domain: 'reddit.com', kind: 'block', overrides: 0, inFocusSessions: true },
];

export const ruleSummary = (r: SiteRule): string =>
  r.kind === 'block' ? 'Always blocked' : r.kind === 'limit' ? `${r.minutes} min a day` : `${r.days}, ${r.from}–${r.to}`;

export interface PlatformControl { id: string; label: string; note?: string; on: boolean }
/**
 * Per platform: features that can be turned off (D41: their URLs redirect to the block page and their
 * entry points are hidden) and suggestion surfaces that can be hidden (spec section 15: CSS only).
 * LinkedIn gets URL-level feature blocks only, never in-page changes (D25).
 */
export const PLATFORM_CONTROLS: Record<PlatformId, { features: PlatformControl[]; hide: PlatformControl[]; note?: string }> = {
  instagram: {
    features: [
      { id: 'reels', label: 'Reels', note: 'Messages, Stories and posts still work.', on: true },
      { id: 'explore', label: 'Explore', on: false },
    ],
    hide: [],
  },
  youtube: {
    features: [
      { id: 'shorts', label: 'Shorts', on: true },
      { id: 'home', label: 'Home feed', note: 'Opens Subscriptions instead.', on: false },
      { id: 'comments', label: 'Comments', on: false },
    ],
    hide: [
      { id: 'related', label: 'Related videos beside the player', on: false },
      { id: 'endscreen', label: 'End-screen suggestions', on: true },
    ],
  },
  tiktok: { features: [{ id: 'foryou', label: 'For You', note: 'Opens Following instead.', on: false }], hide: [] },
  x: {
    features: [
      { id: 'foryou', label: 'For you', note: 'Following opens by default.', on: true },
      { id: 'explore', label: 'Explore', on: false },
    ],
    hide: [
      { id: 'trends', label: 'Trends', on: true },
      { id: 'whotofollow', label: 'Who to follow', on: false },
    ],
  },
  reddit: {
    features: [
      { id: 'popular', label: 'Popular', on: false },
      { id: 'all', label: 'All', on: false },
    ],
    hide: [{ id: 'home', label: 'Home recommendations', on: false }],
  },
  linkedin: {
    features: [{ id: 'feed', label: 'Feed', note: 'linkedin.com/feed goes to the block page. Messages and jobs still work.', on: false }],
    hide: [],
    note: 'URL-level only. NeuralFeed never changes how LinkedIn pages look.',
  },
};

/* Reminders (D42): user-defined, one line, at most one every 10 minutes. */
export type ReminderKind = 'time' | 'interval' | 'behaviour';
export interface Reminder { id: string; kind: ReminderKind; when: string; text: string; on: boolean; via: string }
export const REMINDERS: Reminder[] = [
  { id: 'm1', kind: 'time', when: '14:00 weekdays', text: 'What is the plan for the afternoon?', on: true, via: 'Notification' },
  { id: 'm2', kind: 'interval', when: '60 min on screen', text: 'Time for a break?', on: true, via: 'Notification' },
  { id: 'm3', kind: 'behaviour', when: 'After 20 min scrolling', text: 'Is this still what you wanted?', on: true, via: 'Card on the page' },
  { id: 'm4', kind: 'behaviour', when: 'On opening linkedin.com', text: 'Still on the task you opened this for?', on: false, via: 'Notification' },
];

/** Two weeks after a change, compared with the two weeks before (spec section 15). */
export const FOCUS_EFFECTS = [
  { id: 'shorts', sentence: 'Since hiding Shorts, scrolling on YouTube fell 40%.', before: 168, after: 101, since: 'Nov 23' },
  { id: 'x-schedule', sentence: 'Since the weekday morning schedule on x.com, morning switches fell from 12 to 8 an hour.', before: 12, after: 8, since: 'Nov 30' },
];

export const FOCUS_WEEK = { overrides: 3, blockedVisits: 41, sessions: 6, sessionMinutes: 290 };

export const FOCUS_SESSION_LENGTHS = [25, 50, 90] as const;

/* ====================================================================================
 * Retention without pressure: the first week, notifications, the month mark.
 * ==================================================================================== */

/** What unlocks on each day of the first week. Expectations set in onboarding, shown on Today. */
export const FIRST_WEEK_ARC = [
  { day: 1, title: 'Live count', body: 'The toolbar icon counts your first 10 minutes.' },
  { day: 2, title: 'First Today readout', body: 'A full day, sorted into modes.' },
  { day: 3, title: 'First focus blocks', body: 'Which stretches ran 25 minutes or more.' },
  { day: 5, title: 'First feed insight', body: 'How much of each feed was chosen for you.' },
  { day: 7, title: 'First week readout', body: 'Seven days side by side, with one goal you could try.' },
];

export const NOTIFICATIONS = {
  evening: { time: '21:00', title: 'Today', body: 'Today: 61% active, 5 focus blocks, longest 1 h 43 min on github.com.' },
  weekly: { title: 'Week 50', body: 'Week 50: 47% active, 24 focus blocks. Your readout is ready.' },
  goal: { title: 'Goal met', body: 'Active share reached 40% this week.' },
  focusEnd: { title: 'Focus timer ended', body: '50 min: 42 creating on figma.com, 8 in mail.' },
};

/** Four weeks in: the first week against the latest. */
export const THEN_VS_NOW = {
  then: { label: 'Week 47 · Nov 16 – 22', active: 0.39, focusBlocks: 14, switches: 27, chosen: 0.74 },
  now: { label: 'Week 50 · Dec 7 – 13', active: 0.47, focusBlocks: 24, switches: 21, chosen: 0.71 },
};

/* ---------- Mac app (D44): desktop apps ---------- */

export type AppRule = 'hide' | 'allow';
export type DesktopApp = { id: string; name: string; minutes: number; mode: Mode; rule: AppRule; note?: string };

/** Apps in front this week, outside Chrome. Only the app name and minutes are kept, never window titles. */
export const DESKTOP_APPS: DesktopApp[] = [
  { id: 'xcode', name: 'Xcode', minutes: 388, mode: 'create', rule: 'allow' },
  { id: 'figma', name: 'Figma', minutes: 236, mode: 'create', rule: 'allow' },
  { id: 'slack', name: 'Slack', minutes: 198, mode: 'communicate', rule: 'hide', note: 'Badges paused too' },
  { id: 'imessage', name: 'Messages', minutes: 142, mode: 'communicate', rule: 'hide' },
  { id: 'notion', name: 'Notion', minutes: 121, mode: 'deep-read', rule: 'allow' },
  { id: 'discord', name: 'Discord', minutes: 97, mode: 'communicate', rule: 'hide' },
  { id: 'spotify', name: 'Spotify', minutes: 64, mode: 'other', rule: 'allow', note: 'Keeps playing' },
  { id: 'steam', name: 'Steam', minutes: 58, mode: 'watch', rule: 'hide' },
  { id: 'whatsapp', name: 'WhatsApp', minutes: 41, mode: 'communicate', rule: 'hide' },
  { id: 'applenews', name: 'News', minutes: 26, mode: 'scroll', rule: 'hide' },
];

/**
 * Today on the Mac (spec §17): the browser day plus the apps in front between browser visits.
 * Chrome is never counted twice, so app spans only fill the gaps.
 */
export const MAC_APP_SPANS: Span[] = [
  span('07:56', '08:42', 'create', 'Xcode'), span('09:20', '09:34', 'communicate', 'Slack'), span('12:05', '12:30', 'communicate', 'Messages'),
  span('12:51', '13:10', 'other', 'Spotify'), span('14:40', '15:20', 'create', 'Xcode'), span('16:50', '17:05', 'communicate', 'Slack'),
  span('17:40', '17:45', 'deep-read', 'Notion'),
];
export const MAC_TODAY_SPANS: Span[] = [...MAC_APP_SPANS, ...TODAY_SPANS].sort((a, b) => a.start - b.start);
const macSum = summarise(MAC_TODAY_SPANS);
export const MAC_TODAY = { browser: summarise(TODAY_SPANS).total, apps: macSum.total - summarise(TODAY_SPANS).total, total: macSum.total, active: macSum.active };

const APP_CYCLE: [Mode, string][] = [['create', 'Xcode'], ['communicate', 'Slack'], ['create', 'Figma'], ['communicate', 'Messages'], ['deep-read', 'Notion'], ['other', 'Spotify']];
/** Fills gaps of 10 min or more between 08:00 and 23:00 with app time, up to 40 min each. Deterministic, so every screen agrees. */
function withApps(day: Span[], offset: number): Span[] {
  const out = [...day];
  const sorted = [...day].sort((a, b) => a.start - b.start);
  let k = offset;
  for (let i = 0; i < sorted.length - 1; i++) {
    const from = sorted[i]!.end + 1;
    const gap = sorted[i + 1]!.start - from - 1;
    if (from < 240 || from > 1140 || gap < 10) continue;
    const [mode, site] = APP_CYCLE[k++ % APP_CYCLE.length]!;
    out.push({ start: from, end: from + Math.min(40, gap), mode, site });
  }
  return out.sort((a, b) => a.start - b.start);
}
export const MAC_WEEK_DAYS: Span[][] = WEEK_DAYS.map((d, i) => withApps(d, i));
const macWeek = summarise(MAC_WEEK_DAYS.flat());
export const MAC_DAYWEEK = {
  ...DAYWEEK,
  modes: macWeek.mm,
  attended: macWeek.total,
  lastAttended: Math.round(macWeek.total * 0.98),
  active: macWeek.active,
  lastActive: macWeek.active - (DAYWEEK.active - DAYWEEK.lastActive),
  focusBlocks: macWeek.focusBlocks,
  focusMinutes: macWeek.focusMinutes,
  longestFocus: macWeek.longestFocus,
};
