// Demo data for the prototype. One event log drives every screen: the stretches of each day in
// WEEK_DAYS (Mon 7 to Sun 13 December 2026), TODAY_SPANS (Saturday 19 December) and the app stretches
// the Mac adds. Every figure a screen shows is worked out from that log here, so the screens agree;
// scripts/check-data.ts fails the build when two of them don't.

import { minutes } from './format.ts';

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
export const FEED_NOTE = 'Reads the page you have open, in memory. Nudges stay off unless you turn them on in Settings.';


export type Mode = 'create' | 'deep-read' | 'learn' | 'scroll' | 'watch' | 'communicate' | 'other';

export const MODES: { id: Mode; label: string; active: boolean; def: string }[] = [
  { id: 'create', label: 'Create', active: true, def: 'Typing or editing in a page. Only the count of keystrokes is kept, never what you typed.' },
  { id: 'deep-read', label: 'Deep read', active: true, def: 'A long text page on screen for 2 minutes or more, scrolled at a reading pace.' },
  { id: 'learn', label: 'Learn', active: true, def: 'Courses, reference and documentation sites, on screen for 30 seconds or more.' },
  { id: 'scroll', label: 'Scroll', active: false, def: 'Feeds: the 6 platforms, plus other infinite-scroll pages.' },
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
  /** Feeds only: posts that were the focal item, and the share of time on posts chosen for you. */
  posts?: number;
  chosen?: number;
}


/** "23:41" for a time in minutes after 04:00. */
export const clockOf = (m: number): string => {
  const h = (Math.floor(m / 60) + 4) % 24;
  return String(h).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
};

const t = (hhmm: string): number => {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  return ((h - 4 + 24) % 24) * 60 + m;
};
const span = (a: string, b: string, mode: Mode, site: string, intention?: Intention): Span => ({ start: t(a), end: t(b) === 0 ? 1440 : t(b), mode, site, intention });
/** A feed stretch, with what the extension read from the feed. */
const feed = (a: string, b: string, mode: Mode, site: string, posts: number, chosen: number, intention?: Intention): Span => ({ ...span(a, b, mode, site, intention), posts, chosen });

/** Seven days, Monday first. Short gaps between spans are idle time. */
export const WEEK_DAYS: Span[][] = [
  // Mon
  [
    span('08:20', '08:46', 'communicate', 'mail.google.com'), feed('08:46', '08:59', 'scroll', 'linkedin.com', 39, 0.5, 'check'), span('09:12', '10:40', 'create', 'github.com'),
    span('10:40', '11:05', 'communicate', 'app.slack.com'), span('11:05', '12:10', 'learn', 'developer.mozilla.org'), feed('12:40', '13:05', 'scroll', 'x.com', 168, 0.31),
    span('13:30', '13:55', 'deep-read', 'docs.google.com'), span('13:55', '15:02', 'create', 'docs.google.com'), span('15:02', '15:40', 'communicate', 'meet.google.com'), span('15:45', '16:30', 'other', 'amazon.co.uk'),
    span('16:30', '17:25', 'create', 'figma.com'), feed('20:10', '21:05', 'watch', 'youtube.com', 9, 0.58), feed('22:51', '23:09', 'scroll', 'tiktok.com', 117, 0.92),
  ],
  // Tue
  [
    span('07:58', '08:30', 'communicate', 'mail.google.com'), span('08:30', '08:52', 'deep-read', 'theatlantic.com'), span('09:48', '10:20', 'deep-read', 'github.com'), span('10:20', '11:40', 'create', 'github.com'),
    span('11:40', '12:20', 'communicate', 'app.slack.com'), feed('12:20', '12:28', 'scroll', 'x.com', 71, 0.27), span('13:15', '14:20', 'learn', 'coursera.org'),
    span('14:20', '14:45', 'deep-read', 'notion.so'), span('14:45', '15:30', 'create', 'notion.so'), span('15:30', '16:10', 'other', 'calendar.google.com'), span('16:10', '17:00', 'communicate', 'meet.google.com'),
    feed('19:05', '19:22', 'scroll', 'reddit.com', 68, 0.29), span('19:30', '20:05', 'deep-read', 'aeon.co'), feed('21:50', '22:04', 'scroll', 'instagram.com', 81, 0.39),
    feed('22:04', '22:45', 'watch', 'youtube.com', 7, 0.66),
  ],
  // Wed
  [
    feed('08:47', '08:58', 'scroll', 'linkedin.com', 58, 0.55, 'check'), span('09:00', '09:35', 'communicate', 'mail.google.com'), span('09:35', '10:20', 'learn', 'docs.python.org'),
    span('10:20', '10:45', 'learn', 'chat.openai.com'), span('10:45', '12:05', 'create', 'github.com'), feed('12:30', '13:10', 'scroll', 'instagram.com', 214, 0.42),
    span('13:40', '14:55', 'communicate', 'meet.google.com'), span('14:55', '16:05', 'create', 'docs.google.com'), span('16:05', '16:40', 'deep-read', 'stratechery.com'),
    span('17:30', '18:00', 'other', 'bbc.co.uk'), feed('20:30', '20:52', 'learn', 'youtube.com', 12, 0.41, 'learn'), span('21:10', '21:55', 'learn', 'khanacademy.org'),
  ],
  // Thu
  [
    span('08:10', '08:40', 'communicate', 'mail.google.com'), feed('08:40', '08:58', 'scroll', 'x.com', 139, 0.33), span('09:20', '10:15', 'create', 'figma.com'),
    span('10:15', '10:40', 'communicate', 'app.slack.com'), span('10:40', '11:20', 'other', 'chat.openai.com'), span('13:20', '14:10', 'communicate', 'meet.google.com'),
    span('14:10', '15:00', 'learn', 'developer.mozilla.org'), span('15:00', '15:45', 'create', 'github.com'), feed('17:20', '17:39', 'scroll', 'linkedin.com', 140, 0.72, 'check'),
    feed('18:05', '18:17', 'scroll', 'instagram.com', 66, 0.36), feed('20:00', '21:30', 'watch', 'youtube.com', 14, 0.71), feed('23:41', '00:28', 'scroll', 'tiktok.com', 293, 0.97, 'pass-time'),
  ],
  // Fri
  [
    feed('08:12', '08:21', 'scroll', 'x.com', 84, 0.24, 'catch-up'), span('09:05', '10:50', 'create', 'github.com'), span('10:50', '11:30', 'communicate', 'app.slack.com'),
    span('11:30', '12:15', 'deep-read', 'paulgraham.com'), feed('12:15', '12:45', 'scroll', 'instagram.com', 161, 0.4), span('13:30', '14:15', 'communicate', 'meet.google.com'),
    span('14:15', '15:10', 'learn', 'docs.rs'), span('15:10', '16:00', 'other', 'amazon.co.uk'), span('16:00', '16:30', 'deep-read', 'theguardian.com'),
    span('19:40', '20:30', 'watch', 'netflix.com'), feed('21:00', '21:40', 'scroll', 'tiktok.com', 236, 0.95), feed('22:40', '23:11', 'watch', 'youtube.com', 18, 0.71),
  ],
  // Sat
  [
    feed('09:40', '10:10', 'scroll', 'instagram.com', 152, 0.38), span('10:15', '11:05', 'deep-read', 'newyorker.com'), span('11:30', '12:00', 'other', 'airbnb.co.uk'),
    feed('13:02', '13:15', 'scroll', 'instagram.com', 74, 0.41), span('15:00', '16:20', 'create', 'github.com'), feed('17:00', '17:40', 'watch', 'youtube.com', 11, 0.62),
    span('21:30', '22:10', 'communicate', 'web.whatsapp.com'), feed('23:18', '23:44', 'scroll', 'tiktok.com', 168, 0.96, 'pass-time'),
  ],
  // Sun
  [
    span('10:04', '10:16', 'other', 'bbc.co.uk'), span('10:30', '11:20', 'deep-read', 'longreads.com'), span('12:00', '12:40', 'learn', 'duolingo.com'),
    span('14:00', '14:30', 'other', 'ocado.com'), span('16:00', '16:45', 'create', 'notion.so'), span('19:00', '19:30', 'communicate', 'web.whatsapp.com'),
    feed('21:12', '21:39', 'learn', 'youtube.com', 31, 0.48, 'learn'),
  ],
];

/** Today, Saturday 19 December, at 18:40. */
export const TODAY_NOW = t('18:40');
export const TODAY_SPANS: Span[] = [
  span('08:42', '08:55', 'communicate', 'web.whatsapp.com'), feed('08:55', '09:20', 'scroll', 'instagram.com', 131, 0.4, 'catch-up'), span('09:34', '10:02', 'deep-read', 'aeon.co'),
  span('10:05', '11:48', 'create', 'github.com'), span('11:48', '12:05', 'communicate', 'mail.google.com'), feed('12:30', '12:51', 'scroll', 'tiktok.com', 131, 0.95, 'pass-time'),
  span('13:10', '13:58', 'learn', 'developer.mozilla.org'), feed('14:02', '14:40', 'watch', 'youtube.com', 9, 0.6), span('15:20', '16:35', 'create', 'figma.com'),
  feed('16:35', '16:50', 'scroll', 'x.com', 118, 0.28), span('17:05', '17:40', 'deep-read', 'stratechery.com'), span('17:45', '18:20', 'other', 'amazon.co.uk'),
  feed('18:20', '18:40', 'scroll', 'linkedin.com', 116, 0.61, 'check'),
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

/** A run of one mode on the merged timeline: one or more spans, across sites and apps. */
export interface Stretch extends Span {
  /** Every site or app in the stretch, in order; `site` is the one with the most time. */
  sites: string[];
}

/**
 * The merged timeline, as the core builds it before detectFocusBlocks: neighbouring spans in the same
 * mode join when less than 60 s separates them, whichever site or app they are on. Times are whole
 * minutes, so "under 60 s" is a gap of 0.
 */
export function stretches(spans: Span[]): Stretch[] {
  const out: (Stretch & { by: Map<string, number> })[] = [];
  for (const s of [...spans].sort((a, b) => a.start - b.start)) {
    const last = out.at(-1);
    if (last && last.mode === s.mode && s.start - last.end < 1) {
      last.end = Math.max(last.end, s.end);
      if (!last.sites.includes(s.site)) last.sites.push(s.site);
    } else out.push({ start: s.start, end: s.end, mode: s.mode, site: s.site, sites: [s.site], by: new Map() });
    const cur = out.at(-1)!;
    cur.by.set(s.site, (cur.by.get(s.site) ?? 0) + s.end - s.start);
  }
  return out.map(({ by, ...st }) => ({ ...st, site: [...by].sort((a, b) => b[1] - a[1])[0]![0] }));
}

const isApp = (site: string) => !site.includes('.');
/** "on github.com", "in Xcode and on figma.com". */
export const placeOf = (st: Pick<Stretch, 'sites'>): string => st.sites.map((s) => (isApp(s) ? 'in ' : 'on ') + s).join(' and ');

/**
 * Focus block: 25 minutes or more in an active mode on the merged timeline (spec section 14, D39).
 * Only active modes count, so a long scroll is not called focus; see docs/design/system.md.
 */
export function summarise(spans: Span[]) {
  const mm = modeMinutes(spans);
  const total = sum(Object.values(mm));
  const active = sum(MODES.filter((m) => m.active).map((m) => mm[m.id]));
  const merged = stretches(spans);
  const focus = merged.filter((s) => s.end - s.start >= 25 && MODES.find((m) => m.id === s.mode)?.active);
  const lengths = focus.map((s) => s.end - s.start);
  const longest = [...merged].sort((a, b) => b.end - b.start - (a.end - a.start))[0];
  return {
    mm, total, active: total ? active / total : 0, activeMinutes: active,
    focusBlocks: focus.length, focusMinutes: sum(lengths), longestFocus: Math.max(0, ...lengths), focus, longest,
  };
}


export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
/** The week's dates, Monday first. */
const DATES = ['7 Dec', '8 Dec', '9 Dec', '10 Dec', '11 Dec', '12 Dec', '13 Dec'] as const;
/** 23:00, the bedtime, in minutes after 04:00. */
const BEDTIME = t('23:00');
const len = (s: Span) => s.end - s.start;
const round2 = (x: number) => Math.round(x * 100) / 100;

/** What the log can't hold: per-platform rates, last week's totals and the words for each feed. */
type PlatformFacts = Omit<Platform, 'minutes' | 'posts' | 'sessions' | 'chosen' | 'insight'> & { insight: { detail: string } };
const PLATFORM_FACTS: PlatformFacts[] = [
  {
    id: 'youtube', name: 'YouTube', host: 'youtube.com', lastWeekMinutes: 318,
    sponsored: 0.04, quickSkips: 0.33,
    insight: { detail: 'Mostly suggested beside the video before. Thursday’s 1 h 30 min evening was the longest session.' },
    detailSentence: 'With Shorts hidden it was long videos, and most were suggested beside the one before.',
    formats: [['Long video', 0.91], ['Live', 0.09]],
    topCreators: [['@lena.builds', 22], ['@tacticsboard', 17], ['@slowroads', 9], ['@pantrylab', 7]],
    permission: 'on',
    termsNote: FEED_NOTE,
  },
  {
    id: 'tiktok', name: 'TikTok', host: 'tiktok.com', lastWeekMinutes: 104,
    sponsored: 0.07, quickSkips: 0.58,
    insight: { detail: 'Nearly all of it from For You. Thursday’s 47-minute session started at 23:41, after bedtime.' },
    detailSentence: 'Almost all of it came from For You, and Thursday’s session ran from 23:41 to 00:28.',
    formats: [['Short video', 0.97], ['Live', 0.03]],
    topCreators: [['@fridgeraid', 13], ['@deskcomedy', 11], ['@kit.and.kettle', 6]],
    permission: 'on',
    termsNote: FEED_NOTE,
  },
  {
    id: 'instagram', name: 'Instagram', host: 'instagram.com', lastWeekMinutes: 151,
    sponsored: 0.11, quickSkips: 0.47,
    insight: { detail: 'Reels are hidden, so this was posts and carousels, most from accounts you follow.' },
    detailSentence: 'With Reels hidden it was posts and carousels, and most came from accounts you follow.',
    formats: [['Carousel', 0.52], ['Image', 0.48]],
    topCreators: [['@marta.draws', 9], ['@fieldnotes.cook', 7], ['@deskcomedy', 5]],
    permission: 'on',
    termsNote: FEED_NOTE,
  },
  {
    id: 'linkedin', name: 'LinkedIn', host: 'linkedin.com', lastWeekMinutes: 49,
    sponsored: 0.12, quickSkips: 0.52,
    insight: { detail: '4 creators made two thirds of it.' },
    detailSentence: 'You moved past 52% of posts within 3 seconds, mostly text posts.',
    formats: [['Text', 0.48], ['Image', 0.21], ['Document', 0.17], ['Short video', 0.14]],
    topCreators: [['@priya.writes', 12], ['@ops.daniel', 7], ['@hiringwithjo', 6], ['@growthnotes', 4]],
    permission: 'on',
    termsNote: 'Read-only. NeuralFeed never changes how LinkedIn looks; nudges arrive as system notifications.',
  },
  {
    id: 'x', name: 'X', host: 'x.com', lastWeekMinutes: 77,
    sponsored: 0.09, quickSkips: 0.55,
    insight: { detail: 'For you is hidden, so Following opens first and most came from accounts you follow.' },
    detailSentence: 'Following opens first since For you was hidden, and you moved past more than half the posts quickly.',
    formats: [['Text', 0.58], ['Image', 0.24], ['Short video', 0.12], ['Link', 0.06]],
    topCreators: [['@kernelpanic', 5], ['@ruthmakes', 3]],
    permission: 'on',
    termsNote: FEED_NOTE,
  },
  {
    id: 'reddit', name: 'Reddit', host: 'reddit.com', lastWeekMinutes: 31,
    sponsored: 0.05, quickSkips: 0.24,
    insight: { detail: 'Most came from subreddits you joined. One session, on Tuesday, before Chrome access was removed.' },
    detailSentence: 'Most of it came from subreddits you joined. Tracking has been paused since Chrome access was removed on 11 Dec.',
    formats: [['Text', 0.52], ['Link', 0.22], ['Image', 0.18], ['Long video', 0.08]],
    topCreators: [['r/espresso', 6], ['r/learnprogramming', 4]],
    permission: 'needs-permission',
    termsNote: FEED_NOTE,
  },
];

/** A feed's stretches in a list of spans. */
const onFeed = (spans: Span[], host: string) => spans.filter((s) => s.site === host && s.posts !== undefined);
/** Share of time chosen for you, weighted by minutes. */
const chosenShare = (spans: Span[]) => {
  const total = sum(spans.map(len));
  return total ? sum(spans.map((s) => len(s) * (s.chosen ?? 0))) / total : 0;
};

export const PLATFORMS: Platform[] = PLATFORM_FACTS.map((f) => {
  const spans = WEEK_DAYS.flatMap((d) => onFeed(d, f.host));
  const chosen = round2(chosenShare(spans));
  // Every card leads the same way: the share chosen for you, then one thing about this feed.
  return { ...f, minutes: sum(spans.map(len)), posts: sum(spans.map((s) => s.posts ?? 0)), sessions: spans.length, chosen, insight: { headline: `${Math.round(chosen * 100)}% chosen for you`, detail: f.insight.detail } };
});

export const platformById = (id: string): Platform | undefined => PLATFORMS.find((p) => p.id === id);
const FEED_HOSTS = new Set(PLATFORMS.map((p) => p.host));
const feedSpans = (spans: Span[]) => spans.filter((s) => FEED_HOSTS.has(s.site) && s.posts !== undefined);
const platformOf = (s: Span) => PLATFORMS.find((p) => p.host === s.site)!;
/** Quick skips, weighted by posts: each platform's rate applied to the posts of each stretch. */
const quickSkipShare = (spans: Span[]) => {
  const posts = sum(spans.map((s) => s.posts ?? 0));
  return posts ? sum(spans.map((s) => (s.posts ?? 0) * platformOf(s).quickSkips)) / posts : 0;
};
/** After bedtime: feed time after the bedtime you set (spec §14). Give it feed spans only. */
const afterBedtime = (spans: Span[]) => sum(spans.map((s) => Math.max(0, s.end - Math.max(s.start, BEDTIME))));

const WEEK_FEEDS = WEEK_DAYS.map(feedSpans);
const ALL_FEEDS = WEEK_FEEDS.flat();
const longestFeed = WEEK_FEEDS.flatMap((d, day) => d.map((s) => ({ s, day }))).sort((a, b) => len(b.s) - len(a.s))[0]!;

/** Daily values for the week, Monday first. */
export const DAILY = {
  feedMinutes: WEEK_FEEDS.map((d) => sum(d.map(len))),
  chosen: WEEK_FEEDS.map((d) => round2(chosenShare(d))),
  quickSkips: WEEK_FEEDS.map((d) => round2(quickSkipShare(d))),
  longestSession: WEEK_FEEDS.map((d) => Math.max(0, ...d.map(len))),
  afterBedtime: WEEK_FEEDS.map(afterBedtime),
};

const feedMinutes = sum(DAILY.feedMinutes);
const lastWeekFeedMinutes = sum(PLATFORMS.map((p) => p.lastWeekMinutes));
const feedChange = feedMinutes - lastWeekFeedMinutes;
const weekChosen = round2(chosenShare(ALL_FEEDS));
const LAST_WEEK_CHOSEN = 0.64;
const biggestRise = [...PLATFORMS].sort((a, b) => b.minutes - b.lastWeekMinutes - (a.minutes - a.lastWeekMinutes))[0]!;

export const WEEK = {
  number: 50,
  start: '2026-12-07',
  label: '7 – 13 Dec',
  longLabel: 'Monday 7 to Sunday 13 December',
  previousLabel: '30 Nov – 6 Dec',
  feedMinutes,
  lastWeekFeedMinutes,
  chosen: weekChosen,
  lastWeekChosen: LAST_WEEK_CHOSEN,
  quickSkips: round2(quickSkipShare(ALL_FEEDS)),
  lastWeekQuickSkips: 0.43,
  longestSession: len(longestFeed.s),
  lastWeekLongestSession: 52,
  longestSessionDay: longestFeed.day,
  longestSessionNote: `${platformOf(longestFeed.s).name}, ${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][longestFeed.day]} from ${clockOf(longestFeed.s.start)}`,
  afterBedtime: sum(DAILY.afterBedtime),
  lastWeekAfterBedtime: 61,
  bedtime: '23:00',
  /** The feeds hero: the change in time, and where it came from. */
  sentence: `${minutes(Math.abs(feedChange))} ${feedChange < 0 ? 'less' : 'more'} in feeds than the week before. ${biggestRise.name} was the one that grew, by ${minutes(biggestRise.minutes - biggestRise.lastWeekMinutes)}.`,
  posts: sum(PLATFORMS.map((p) => p.posts)),
  sessions: ALL_FEEDS.length,
  unknownSourceShare: 0.06,
  sponsored: round2(sum(PLATFORMS.map((p) => p.sponsored * p.minutes)) / feedMinutes),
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

/** The week's top creators across feeds: each handle's minutes on every platform it appeared on. */
export const CREATORS: { handle: string; platform: PlatformId; minutes: number }[] = (() => {
  const by = new Map<string, { handle: string; platform: PlatformId; minutes: number; best: number }>();
  for (const p of PLATFORMS)
    for (const [handle, m] of p.topCreators) {
      const c = by.get(handle) ?? { handle, platform: p.id, minutes: 0, best: 0 };
      if (m > c.best) Object.assign(c, { platform: p.id, best: m });
      c.minutes += m;
      by.set(handle, c);
    }
  return [...by.values()].sort((a, b) => b.minutes - a.minutes).slice(0, 5).map(({ handle, platform, minutes }) => ({ handle, platform, minutes }));
})();
export const OTHER_CREATOR_COUNT = 1187;


/**
 * Shares rounded to whole percents by largest remainder, so a list of them always totals
 * 100% (plain rounding can give 99 or 101). Returned as fractions: 0.34 for 34%.
 */
export function wholePercents(shares: number[], whole = 100): number[] {
  const total = shares.reduce((a, b) => a + b, 0) || 1;
  const exact = shares.map((s) => (s / total) * whole);
  const out = exact.map(Math.floor);
  const order = exact.map((e, i) => [e - Math.floor(e), i] as const).sort((a, b) => b[0] - a[0]);
  const missing = whole - out.reduce((a, b) => a + b, 0);
  for (let k = 0; k < missing; k++) out[order[k]![1]]! += 1;
  return out.map((p) => p / 100);
}

/**
 * Mode shares as whole percents that add up twice over: the active modes to the active
 * share shown in the hero, the rest to everything else. So the Modes deltas of the active
 * modes sum to the hero's change in points.
 */
export function modePercents(mm: Record<Mode, number>): Record<Mode, number> {
  const groups = [MODES.filter((m) => m.active), MODES.filter((m) => !m.active)].map((g) => g.map((m) => m.id));
  const totals = wholePercents(groups.map((g) => g.reduce((a, id) => a + mm[id], 0))).map((v) => Math.round(v * 100));
  const out = {} as Record<Mode, number>;
  groups.forEach((g, gi) => wholePercents(g.map((id) => mm[id]), totals[gi]).forEach((v, i) => (out[g[i]!] = v)));
  return out;
}

/** Feed time by format: each platform's format mix applied to its minutes, this week and last. */
export const FORMATS: [Format, number, number][] = (() => {
  const byFormat = new Map<Format, [number, number]>();
  for (const p of PLATFORMS)
    for (const [f, share] of p.formats) {
      const [now, before] = byFormat.get(f) ?? [0, 0];
      byFormat.set(f, [now + share * p.minutes, before + share * p.lastWeekMinutes]);
    }
  const rows = [...byFormat.entries()];
  const now = wholePercents(rows.map(([, [n]]) => n / feedMinutes));
  const before = wholePercents(rows.map(([, [, b]]) => b / lastWeekFeedMinutes));
  return rows.map(([f], i): [Format, number, number] => [f, now[i]!, before[i]!]).sort((a, b) => b[1] - a[1]);
})();

/** What moved in the format mix, in words: the feed that grew, and why the short video didn't come from the hidden features. */
export const FORMATS_NOTE = `Short video rose with TikTok, up ${minutes(biggestRise.minutes - biggestRise.lastWeekMinutes)}. Shorts and Reels are hidden, so none of it came from YouTube or Instagram.`;

/** Feed minutes by hour for a list of spans. Index 0 is 04:00, when days roll over. */
const byHour = (spans: Span[]) =>
  Array.from({ length: 24 }, (_, h) => sum(spans.map((s) => Math.max(0, Math.min(s.end, (h + 1) * 60) - Math.max(s.start, h * 60)))));
/** Minutes by day (Monday first) and hour (from 04:00). Rows add up to the daily totals. */
export const DAY_HOURS: number[][] = WEEK_FEEDS.map(byHour);
/** Minutes by hour of day for the whole week. */
export const HOURS: number[] = byHour(ALL_FEEDS);
/** Index of the hour the bedtime falls in (23:00). */
export const BEDTIME_INDEX = BEDTIME / 60;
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

/** Every feed session of the week, newest first. */
export const SESSIONS: Session[] = WEEK_FEEDS.flatMap((d, day) =>
  d.map((s) => ({
    day: DAYS[day]!,
    date: DATES[day]!,
    platform: platformOf(s).id,
    start: clockOf(s.start),
    end: clockOf(s.end),
    minutes: len(s),
    posts: s.posts ?? 0,
    chosen: s.chosen ?? 0,
    intention: s.intention,
  })),
).reverse();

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
  period: 'today' | 'last week';
}

const todayFeeds = feedSpans(TODAY_SPANS);
const todayOn = (id: PlatformId) => sum(todayFeeds.filter((s) => platformOf(s).id === id).map(len));

/** Today, Saturday 19 December, at 18:40. */
export const TODAY = {
  label: 'Saturday 19 Dec',
  time: '18:40',
  feedMinutes: sum(todayFeeds.map(len)),
  chosen: round2(chosenShare(todayFeeds)),
  byPlatform: PLATFORMS.map((p): [PlatformId, number] => [p.id, todayOn(p.id)])
    .filter(([, m]) => m > 0)
    .sort((a, b) => b[1] - a[1]),
  /** Mode changes lasting at least 30 s, per hour on screen (the core's rule). */
  switchesPerHour: 8,
  /** The tab in front at 18:40: the LinkedIn visit that started at 18:20. */
  activeTab: 'linkedin' as PlatformId,
  afterBedtime: afterBedtime(feedSpans(TODAY_SPANS)),
};

/* ---------- This week so far: Week 51, Monday 14 to today ---------- */

/** A small seeded generator (mulberry32), so every run and every screen gets the same week. */
const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
};
/**
 * A new day in the habits of an old one: every stretch and gap is stretched or shrunk (lengths 70–125%,
 * gaps 50–150%) and the day starts up to 20 min earlier or later. Back-to-back spans stay back to back.
 */
function varyDay(day: Span[], seed: number): Span[] {
  const rnd = seeded(seed);
  const sorted = [...day].sort((a, b) => a.start - b.start);
  let at = sorted[0]!.start + Math.round(rnd() * 40 - 20);
  return sorted.map((s, i) => {
    const gap = i ? s.start - sorted[i - 1]!.end : 0;
    const start = (at += Math.round(gap * (0.5 + rnd())));
    const end = Math.min(1440, (at = start + Math.max(4, Math.round(len(s) * (0.7 + rnd() * 0.55)))));
    at = end;
    return { ...s, start, end, posts: s.posts && Math.max(1, Math.round((s.posts * (end - start)) / len(s))) };
  }).filter((s) => s.end > s.start);
}

/** Cuts a site's spans so the day stays within a daily limit, scaling posts with the time kept. */
const withinLimit = (day: Span[], host: string, cap: number): Span[] => {
  let used = 0;
  return day.flatMap((s) => {
    if (s.site !== host) return [s];
    const end = Math.min(s.end, s.start + Math.max(0, cap - used));
    if (end <= s.start) return [];
    used += end - s.start;
    return [{ ...s, end, posts: s.posts && Math.round((s.posts * (end - s.start)) / len(s)) }];
  });
};
/** Keeps a site's spans out of a scheduled block: the part before it, or else the part after. */
const outsideHours = (day: Span[], host: string, from: number, to: number): Span[] =>
  day.flatMap((s) => {
    if (s.site !== host || s.end <= from || s.start >= to) return [s];
    const [a, b] = s.start < from ? [s.start, from] : [to, s.end];
    return b - a >= 4 ? [{ ...s, start: a, end: b, posts: s.posts && Math.max(1, Math.round((s.posts * (b - a)) / len(s))) }] : [];
  });

/**
 * Monday to Friday: new days in the habits of last week's (each one weekday on), under the rules that held
 * this week: TikTok limited to 30 min a day from 14 Dec, Reddit paused since 11 Dec, x.com and LinkedIn
 * scheduled on weekdays. Saturday is today; Sunday hasn't happened.
 */
export const CURRENT_WEEK_DAYS: Span[][] = [
  ...[1, 2, 3, 4, 0].map((i, n) => {
    let day = varyDay(WEEK_DAYS[i]!.filter((s) => s.site !== 'reddit.com'), 51 * 7 + n);
    day = outsideHours(day, 'x.com', t('09:00'), t('12:00'));
    day = outsideHours(day, 'linkedin.com', t('09:00'), t('17:00'));
    return withinLimit(day, 'tiktok.com', 30);
  }),
  TODAY_SPANS,
];

/**
 * First-week state: installed on Thursday 17 December, so today is day 3. The three days are this week's
 * Thursday, Friday and today: the same dates, so the same log.
 */
export const FIRST_WEEK_DAYS: Span[][] = CURRENT_WEEK_DAYS.slice(3);

/** Days of the calendar week (Mon 14 to Sun 20) before the install: nothing was recorded. */
export const FIRST_WEEK_OFFSET = 3;
const firstFeeds = FIRST_WEEK_DAYS.flatMap(feedSpans);
const FIRST_WEEK_SWITCHES = [9, 11, TODAY.switchesPerHour];
export const FIRST_WEEK = {
  day: FIRST_WEEK_DAYS.length,
  feedMinutes: sum(firstFeeds.map(len)),
  afterBedtime: afterBedtime(firstFeeds),
  switchesPerHour: Math.round(sum(FIRST_WEEK_SWITCHES) / FIRST_WEEK_SWITCHES.length),
  platforms: new Set(firstFeeds.map((s) => s.site)).size,
};

/** Minutes per mode last week, for comparisons. */
export const LAST_WEEK_MODES: Record<Mode, number> = {
  create: 781, 'deep-read': 176, learn: 341, scroll: 498, watch: 402, communicate: 612, other: 318,
};
const activeOf = (mm: Record<Mode, number>) => {
  const total = sum(Object.values(mm));
  return total ? sum(MODES.filter((m) => m.active).map((m) => mm[m.id])) / total : 0;
};

/** The first full week, Week 47 (16 Nov to 22), and the two after it: the start of the trend. */
const EARLIER_WEEKS = { active: [0.39, 0.4], focusBlocks: 14, switchesPerHour: 12, chosen: 0.74 };
export const TREND_LABELS = ['16 Nov', '23 Nov', '30 Nov', '7 Dec'];
const WEEKDAYS_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** The day the focus-blocks columns peak: most blocks, then most time in them. The sentence names the same day. */
export const busiestDay = (daily: { focusBlocks: number; focusMinutes: number }[]) =>
  daily.reduce((b, d, i) => (d.focusBlocks > daily[b]!.focusBlocks || (d.focusBlocks === daily[b]!.focusBlocks && d.focusMinutes > daily[b]!.focusMinutes) ? i : b), 0);

/** Everything the Week readout says about modes and focus, for one scope's days. */
/** Last week and the weeks before it, as Chrome recorded them. The Mac scope derives its own (MAC_PAST). */
const BROWSER_PAST = { lastFocusBlocks: 19, lastSwitchesPerHour: 11, earlier: EARLIER_WEEKS };
type Past = typeof BROWSER_PAST;

function weekReadout(days: Span[][], switchesByDay: number[], lastActive: number, past: Past = BROWSER_PAST) {
  const s = summarise(days.flat());
  const daily = days.map(summarise);
  const best = busiestDay(daily);
  const trend = [...past.earlier.active, lastActive, s.active];
  const most = s.active >= Math.max(...trend.slice(0, -1));
  const longest = days.flatMap((d, day) => summarise(d).focus.map((f) => ({ f, day }))).sort((a, b) => len(b.f) - len(a.f))[0]!;
  return {
    modes: s.mm,
    attended: s.total,
    active: s.active,
    lastActive,
    // Blocks are found day by day: the merged timeline never joins across 04:00.
    focusBlocks: sum(daily.map((x) => x.focusBlocks)),
    lastFocusBlocks: past.lastFocusBlocks,
    focusMinutes: sum(daily.map((x) => x.focusMinutes)),
    longestFocus: Math.max(...daily.map((x) => x.longestFocus)),
    longestFocusNote: `${modeLabel(longest.f.mode)} ${placeOf(longest.f)}, ${WEEKDAYS_LONG[longest.day]} from ${clockOf(longest.f.start)}`,
    bestDay: best,
    switchesByDay,
    switchesPerHour: Math.round(sum(switchesByDay) / switchesByDay.length),
    lastSwitchesPerHour: past.lastSwitchesPerHour,
    trend,
    /** Says what the figure can't: the rank among the weeks there are, and the day that carried it. */
    sentence: `${most ? 'Your most active week of the 4 so far.' : 'Not your most active week of the 4.'} ${WEEKDAYS_LONG[best]} had the most focus: ${daily[best]!.focusBlocks} blocks, ${minutes(daily[best]!.focusMinutes)}.`,
    firstWeek: { active: past.earlier.active[0]!, focusBlocks: past.earlier.focusBlocks, switchesPerHour: past.earlier.switchesPerHour, chosen: past.earlier.chosen },
  };
}

const BROWSER_SWITCHES = [10, 9, 11, 12, 9, 6, 5];
const lastTotal = sum(Object.values(LAST_WEEK_MODES));
export const DAYWEEK = { ...weekReadout(WEEK_DAYS, BROWSER_SWITCHES, activeOf(LAST_WEEK_MODES)), lastAttended: lastTotal };

export const GOALS: Goal[] = [
  { id: 'active', label: 'Active share', scope: 'at least 40% a week', target: 40, current: Math.round(DAYWEEK.active * 100), unit: '%', direction: 'over', period: 'last week' },
  { id: 'focus', label: 'Focus blocks', scope: '2 a day', target: 2, current: summarise(TODAY_SPANS).focusBlocks, unit: 'blocks', direction: 'over', period: 'today' },
  { id: 'bedtime', label: 'After bedtime', scope: 'feed time, up to 60 min a week', target: 60, current: WEEK.afterBedtime, unit: 'min', direction: 'under', period: 'last week' },
];

/**
 * The goal-crossed nudge sample: the after-bedtime goal, which no limit covers, crossed during Week 50.
 * Found by walking the week's feed time after 23:00 until it passes the goal.
 */
export const GOAL_NUDGE = (() => {
  const goal = GOALS.find((g) => g.id === 'bedtime')!;
  let used = 0;
  for (const [day, spans] of WEEK_FEEDS.entries())
    for (const s of spans) {
      const late = afterBedtime([s]);
      if (used + late >= goal.target) {
        const at = Math.max(s.start, BEDTIME) + (goal.target - used);
        return {
          title: `That’s ${goal.target === 60 ? 'an hour' : minutes(goal.target)} of feed time after bedtime this week. Keep going?`,
          body: `Your goal is up to ${goal.target} minutes of feed time after bedtime a week.`,
          when: `${WEEKDAYS_LONG[day]} ${DATES[day]}, ${clockOf(at)}, on ${s.site}`,
          site: s.site,
          day,
          at,
        };
      }
      used += late;
    }
  throw new Error('The after-bedtime goal was never crossed in Week 50');
})();

/** The scroll nudge comes 20 min into one feed visit (Settings: "after 20 minutes"). Both samples are visits from today. */
export const SCROLL_NUDGE_AFTER = 20;
const nudgeOn = (host: string) => {
  const s = TODAY_SPANS.find((x) => x.site === host && len(x) >= SCROLL_NUDGE_AFTER)!;
  return { site: host, at: s.start + SCROLL_NUDGE_AFTER, time: clockOf(s.start + SCROLL_NUDGE_AFTER), chosen: s.chosen! };
};
export const SCROLL_NUDGES = { tiktok: nudgeOn('tiktok.com'), linkedin: nudgeOn('linkedin.com') };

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

const CATEGORY: Record<string, SiteCategory> = {
  'github.com': 'Work tools', 'docs.google.com': 'Work tools', 'notion.so': 'Work tools', 'figma.com': 'Work tools', 'calendar.google.com': 'Work tools',
  'mail.google.com': 'Communication', 'app.slack.com': 'Communication', 'meet.google.com': 'Communication', 'web.whatsapp.com': 'Communication',
  'developer.mozilla.org': 'Reference and docs', 'docs.python.org': 'Reference and docs', 'docs.rs': 'Reference and docs',
  'coursera.org': 'Learning', 'khanacademy.org': 'Learning', 'duolingo.com': 'Learning',
  'theatlantic.com': 'Long-form', 'aeon.co': 'Long-form', 'stratechery.com': 'Long-form', 'paulgraham.com': 'Long-form', 'newyorker.com': 'Long-form', 'longreads.com': 'Long-form',
  'theguardian.com': 'News', 'bbc.co.uk': 'News', 'chat.openai.com': 'AI assistants',
  'amazon.co.uk': 'Shopping', 'ocado.com': 'Shopping', 'airbnb.co.uk': 'Shopping',
  'youtube.com': 'Video', 'netflix.com': 'Entertainment',
  'tiktok.com': 'Social', 'instagram.com': 'Social', 'linkedin.com': 'Social', 'x.com': 'Social', 'reddit.com': 'Social',
};

/** A domain's category; unknown sites are judged from the page's shape, so the prototype calls them entertainment. */
export const categoryOf = (domain: string): SiteCategory => CATEGORY[domain] ?? (domain === 'news.ycombinator.com' ? 'News' : 'Entertainment');

/** Every site in the week's log, longest first. */
const ALL_SITES: Site[] = (() => {
  const by = new Map<string, Span[]>();
  for (const s of WEEK_DAYS.flat()) by.set(s.site, [...(by.get(s.site) ?? []), s]);
  return [...by.entries()]
    .map(([domain, spans]) => {
      const total = sum(spans.map(len));
      const mm = modeMinutes(spans);
      const modes = Object.fromEntries(MODES.filter((m) => mm[m.id] > 0).map((m) => [m.id, round2(mm[m.id] / total)]));
      return { domain, category: categoryOf(domain), minutes: total, modes, visits: spans.length };
    })
    .sort((a, b) => b.minutes - a.minutes);
})();
/** The sites shown: the top 16 of the week. */
export const SITES: Site[] = ALL_SITES.slice(0, 16);
export const SITE_TOTALS = { count: ALL_SITES.length, restMinutes: DAYWEEK.attended - sum(SITES.map((s) => s.minutes)) };

export const EXCLUDED: { label: string; kind: 'category' | 'domain'; note: string }[] = [
  { label: 'Banking and payments', kind: 'category', note: 'Excluded by default' },
  { label: 'Health', kind: 'category', note: 'Excluded by default' },
  { label: 'Adult', kind: 'category', note: 'Excluded by default' },
  { label: 'workday.com', kind: 'domain', note: 'Excluded by you on 2 Dec' },
];



export const DESKTOP_COMPANION = { installed: false };

/* ====================================================================================
 * Limits (spec section 15, D40): site rules, hidden features, the focus timer.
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
  /** Times "Open for 5 minutes" was used this week. */
  overrides: number;
  inFocusSessions: boolean;
  usedToday?: number;
  /** Limit: a nudge comes first, at this many minutes. It takes the place of a goal on the same site, so one thing never brings both a nudge and a block. */
  warnAt?: number;
  /** When the rule was made; the week shown obeys every rule made before it. */
  since: string;
}


export const SITE_RULES: SiteRule[] = [
  { id: 'r1', domain: 'tiktok.com', kind: 'limit', minutes: 30, overrides: 1, inFocusSessions: true, usedToday: todayOn('tiktok'), warnAt: 20, since: '14 Dec' },
  { id: 'r2', domain: 'x.com', kind: 'schedule', days: 'Weekdays', from: '09:00', to: '12:00', overrides: 2, inFocusSessions: true, since: '30 Nov' },
  { id: 'r3', domain: 'linkedin.com', kind: 'schedule', days: 'Weekdays', from: '09:00', to: '17:00', overrides: 0, inFocusSessions: true, since: '30 Nov' },
  { id: 'r4', domain: 'news.ycombinator.com', kind: 'block', overrides: 0, inFocusSessions: true, since: '18 Nov' },
];

export const ruleSummary = (r: SiteRule): string =>
  r.kind === 'block' ? 'Always blocked' : r.kind === 'limit' ? `${r.minutes} min a day${r.warnAt ? `, a nudge at ${r.warnAt}` : ''}` : `${r.days}, ${r.from}–${r.to}`;

/**
 * One goal you could try: the feed with the most time last week that no goal or limit covers yet, capped
 * at the 10 minutes a day below its average. Never one you already have.
 */
export const SUGGESTED_GOAL = (() => {
  const covered = (p: Platform) => GOALS.some((g) => g.label === p.name) || SITE_RULES.some((r) => r.domain === p.host);
  const p = [...PLATFORMS].filter((x) => x.permission !== 'needs-permission' && !covered(x)).sort((a, b) => b.minutes - a.minutes)[0]!;
  const perDay = Math.round(p.minutes / 7);
  const cap = Math.floor(perDay / 10) * 10;
  const top = WEEK_FEEDS.flatMap((d, day) => d.filter((s) => s.site === p.host).map((s) => ({ s, day }))).sort((a, b) => len(b.s) - len(a.s))[0]!;
  return {
    label: p.name,
    site: p.host,
    perDay,
    cap,
    title: `Keep ${p.name} under ${cap} min a day`,
    why: `It averaged ${perDay} min a day that week. The longest visit was ${minutes(len(top.s))}, ${WEEKDAYS_LONG[top.day]} from ${clockOf(top.s.start)}.`,
  };
})();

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

/* Reminders (D42): user-defined, one line, at most one every 10 minutes. */
/** What the focus timer does, said the same way in the popup, Limits and the menu bar: the sites it blocks and the features that stay hidden. */
export const TIMER_SCOPE = (() => {
  const sites = SITE_RULES.filter((r) => r.inFocusSessions).length;
  const features = (Object.entries(PLATFORM_CONTROLS) as [PlatformId, (typeof PLATFORM_CONTROLS)[PlatformId]][]).flatMap(([p, c]) =>
    c.features.filter((f) => f.on).map((f) => (f.label === 'For you' ? platformById(p)!.name + ' For you' : f.label)),
  );
  const list = features.length > 1 ? features.slice(0, -1).join(', ') + ' and ' + features.at(-1) : features[0] ?? '';
  return { sites, features, text: `Blocks ${sites} sites${list ? ', ' + list : ''}` };
})();

export type ReminderKind = 'time' | 'interval' | 'behaviour';
export interface Reminder { id: string; kind: ReminderKind; when: string; text: string; on: boolean; via: string }
export const REMINDERS: Reminder[] = [
  { id: 'm1', kind: 'time', when: '14:00 weekdays', text: 'What is the plan for the afternoon?', on: true, via: 'Notification' },
  { id: 'm2', kind: 'interval', when: '60 min on screen', text: 'Time for a break?', on: true, via: 'Notification' },
  { id: 'm3', kind: 'behaviour', when: 'After 20 min scrolling', text: 'Is this still what you wanted?', on: true, via: 'Card on the page' },
  { id: 'm4', kind: 'behaviour', when: 'On opening linkedin.com', text: 'Still on the task you opened this for?', on: false, via: 'Notification' },
];


const youtube = platformById('youtube')!;
/** YouTube before Shorts were hidden on 30 Nov: 16 to 29 Nov. After: the two weeks since, this one and the last. */
const YOUTUBE_BEFORE_SHORTS = 980;
const youtubeAfter = youtube.minutes + youtube.lastWeekMinutes;
/**
 * Two weeks after a change against the two weeks before (spec section 15). Said as a before and after,
 * never as a cause: other things changed in those weeks too.
 */
export const FOCUS_EFFECTS = [
  {
    id: 'shorts',
    platform: 'youtube' as PlatformId,
    sentence: `YouTube time was ${Math.round((1 - youtubeAfter / YOUTUBE_BEFORE_SHORTS) * 100)}% lower in the 2 weeks after you hid Shorts than in the 2 weeks before.`,
    before: YOUTUBE_BEFORE_SHORTS,
    after: youtubeAfter,
    since: '30 Nov',
  },
  {
    id: 'x-schedule',
    platform: 'x' as PlatformId,
    sentence: 'Weekday morning switches were 8 an hour in the 2 weeks after the x.com schedule, against 12 in the 2 weeks before.',
    before: 12,
    after: 8,
    since: '30 Nov',
  },
];
/** Said under every before-and-after figure. */
export const EFFECT_NOTE = 'Before and after, not proof.';

export const FOCUS_WEEK = { overrides: 3, blockedVisits: 41, sessions: 6, sessionMinutes: 290 };

export const FOCUS_SESSION_LENGTHS = [25, 50, 90] as const;


/* ====================================================================================
 * Retention without pressure: the first week, notifications, the month mark.
 * ==================================================================================== */

/** What unlocks on each day of the first week. Expectations set in onboarding, shown on Today. */
export const FIRST_WEEK_ARC = [
  { day: 1, title: 'Live count', body: 'The toolbar icon counts your first 10 minutes.' },
  { day: 2, title: 'First Today readout', body: 'A full day, sorted into modes.' },
  { day: 3, title: 'First focus blocks', body: 'Which stretches ran 25 minutes or more.' },
  { day: 5, title: 'First feed insight', body: 'How much of each feed was chosen for you.' },
  { day: 7, title: 'First week readout', body: 'Seven days side by side, with one goal you could try.' },
];


/* ---------- Mac app (D44): desktop apps ---------- */

export type AppRule = 'hide' | 'allow';
export type DesktopApp = { id: string; name: string; minutes: number; mode: Mode; rule: AppRule; note?: string };

/**
 * Today on the Mac (spec §17): the browser day plus the apps in front between browser visits.
 * Chrome is never counted twice, so app spans only fill the gaps.
 */
export const MAC_APP_SPANS: Span[] = [
  span('07:56', '08:42', 'create', 'Xcode'), span('09:20', '09:34', 'communicate', 'Slack'), span('12:05', '12:30', 'communicate', 'Messages'),
  span('12:51', '13:10', 'other', 'Spotify'), span('14:40', '15:20', 'create', 'Xcode'), span('16:50', '17:05', 'communicate', 'Slack'),
  span('17:41', '17:45', 'deep-read', 'Notion'),
];
export const MAC_TODAY_SPANS: Span[] = [...MAC_APP_SPANS, ...TODAY_SPANS].sort((a, b) => a.start - b.start);
const macSum = summarise(MAC_TODAY_SPANS);
const browserToday = summarise(TODAY_SPANS).total;
/** One more switch an hour for every two app stretches in a day: moving between apps is a change of activity too. */
const withAppSwitches = (browser: number, appStretches: number) => browser + Math.round(appStretches / 2);
export const MAC_TODAY = {
  browser: browserToday,
  apps: macSum.total - browserToday,
  total: macSum.total,
  active: macSum.active,
  switchesPerHour: withAppSwitches(TODAY.switchesPerHour, MAC_APP_SPANS.length),
};

const APP_CYCLE: [Mode, string][] = [
  ['create', 'Xcode'], ['communicate', 'Slack'], ['create', 'Figma'], ['communicate', 'Messages'],
  ['deep-read', 'Notion'], ['communicate', 'Discord'], ['other', 'Spotify'], ['communicate', 'WhatsApp'],
];
const APP_NAMES = new Set(APP_CYCLE.map(([, name]) => name));
/** Fills gaps of 10 min or more between 08:00 and 23:00 with app time, up to 40 min each. Deterministic, so every screen agrees. */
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
const macSwitches = MAC_WEEK_DAYS.map((d, i) => withAppSwitches(BROWSER_SWITCHES[i]!, d.filter((s) => APP_NAMES.has(s.site)).length));
const macActive = summarise(MAC_WEEK_DAYS.flat()).active;
/**
 * The Mac's own past weeks, never Chrome's figures copied: each Chrome figure is moved
 * by how far the Mac's week differs from Chrome's this week (a shift for shares,
 * a ratio for counts), so the two scopes keep the same story but not the same numbers.
 */
const macBlocks = sum(MAC_WEEK_DAYS.map((d) => summarise(d).focusBlocks));
const blockRatio = macBlocks / DAYWEEK.focusBlocks;
const switchRatio = sum(macSwitches) / sum(BROWSER_SWITCHES);
const activeShift = macActive - DAYWEEK.active;
const MAC_PAST: Past = {
  lastFocusBlocks: Math.round(BROWSER_PAST.lastFocusBlocks * blockRatio),
  lastSwitchesPerHour: Math.round(BROWSER_PAST.lastSwitchesPerHour * switchRatio),
  earlier: {
    active: EARLIER_WEEKS.active.map((a) => round2(a + activeShift)),
    focusBlocks: Math.round(EARLIER_WEEKS.focusBlocks * blockRatio),
    switchesPerHour: Math.round(EARLIER_WEEKS.switchesPerHour * switchRatio),
    chosen: EARLIER_WEEKS.chosen, // feed-only: the same in both scopes
  },
};
export const MAC_DAYWEEK = {
  ...weekReadout(MAC_WEEK_DAYS, macSwitches, macActive - (DAYWEEK.active - DAYWEEK.lastActive), MAC_PAST),
  lastAttended: Math.round(summarise(MAC_WEEK_DAYS.flat()).total * 0.98),
};

/* ---------- This week so far: Week 51, Monday 14 to today ---------- */

const CURRENT_SWITCHES = [9, 11, 12, 9, 10, TODAY.switchesPerHour];
export const MAC_CURRENT_WEEK_DAYS: Span[][] = [...CURRENT_WEEK_DAYS.slice(0, 5).map((d, i) => withApps(d, i + 1)), MAC_TODAY_SPANS];
const macCurrentSwitches = MAC_CURRENT_WEEK_DAYS.map((d, i) => withAppSwitches(CURRENT_SWITCHES[i]!, d.filter((s) => APP_NAMES.has(s.site)).length));

/** The week in progress against the same days of last week, Monday to Saturday. */
function weekSoFar(days: Span[][], switches: number[], lastDays: Span[][], lastSwitches: number[]) {
  const all = summarise(days.flat());
  const daily = days.map(summarise);
  const lastDaily = lastDays.map(summarise);
  const best = busiestDay(daily);
  const feeds = days.flatMap(feedSpans);
  const lastFeeds = lastDays.flatMap(feedSpans);
  return {
    number: 51,
    label: '14 – 20 Dec',
    days,
    daily,
    modes: all.mm,
    active: all.active,
    lastActive: summarise(lastDays.flat()).active,
    focusBlocks: sum(daily.map((d) => d.focusBlocks)),
    lastFocusBlocks: sum(lastDaily.map((d) => d.focusBlocks)),
    switchesPerHour: Math.round(sum(switches) / switches.length),
    lastSwitchesPerHour: Math.round(sum(lastSwitches) / lastSwitches.length),
    chosen: round2(chosenShare(feeds)),
    lastChosen: round2(chosenShare(lastFeeds)),
    feedMinutes: sum(feeds.map(len)),
    afterBedtime: afterBedtime(feeds),
    lastAfterBedtime: afterBedtime(lastFeeds),
    sentence: `${best === days.length - 1 ? 'Today' : WEEKDAYS_LONG[best]} had the most focus so far: ${daily[best]!.focusBlocks} blocks, ${minutes(daily[best]!.focusMinutes)}. The full readout comes on Sunday evening.`,
  };
}
export const THIS_WEEK = weekSoFar(CURRENT_WEEK_DAYS, CURRENT_SWITCHES, WEEK_DAYS.slice(0, 6), BROWSER_SWITCHES.slice(0, 6));
export const MAC_THIS_WEEK = weekSoFar(MAC_CURRENT_WEEK_DAYS, macCurrentSwitches, MAC_WEEK_DAYS.slice(0, 6), macSwitches.slice(0, 6));

const APP_FACTS: Record<string, { id: string; rule: AppRule; note?: string }> = {
  Xcode: { id: 'xcode', rule: 'allow' },
  Figma: { id: 'figma', rule: 'allow' },
  Slack: { id: 'slack', rule: 'hide', note: 'Badges paused too' },
  Messages: { id: 'imessage', rule: 'hide' },
  Notion: { id: 'notion', rule: 'allow' },
  Discord: { id: 'discord', rule: 'hide' },
  Spotify: { id: 'spotify', rule: 'allow', note: 'Keeps playing' },
  WhatsApp: { id: 'whatsapp', rule: 'hide' },
};
/** Apps in front this week, outside Chrome, from the Mac's log. Only the app name and minutes are kept, never window titles. */
export const DESKTOP_APPS: DesktopApp[] = APP_CYCLE.map(([mode, name]) => ({
  ...APP_FACTS[name]!,
  name,
  mode,
  minutes: sum(MAC_WEEK_DAYS.flat().filter((s) => s.site === name).map(len)),
})).sort((a, b) => b.minutes - a.minutes);

/* ---------- Scope: what a figure covers ---------- */

export type Scope = 'browser' | 'mac';
/** Said next to every figure that depends on scope: Active share, notifications, share cards. */
export const SCOPE_LABEL: Record<Scope, string> = { browser: 'in Chrome', mac: 'whole Mac' };

/**
 * The focus timer run today that the "Focus timer ended" notification reports, per scope. In Chrome it
 * ran over the figma.com stretch; on the Mac it started in Xcode, so it ran across the app and the site.
 */
export const TIMER_RUN: Record<Scope, { start: number; length: number }> = {
  browser: { start: t('15:20'), length: 50 },
  mac: { start: t('14:40'), length: 50 },
};

/** Minutes per site inside a window of the log, in the order they came. */
export function windowOf(spans: Span[], from: number, to: number) {
  const by = new Map<string, { minutes: number; mode: Mode }>();
  for (const s of [...spans].sort((a, b) => a.start - b.start)) {
    const m = Math.min(s.end, to) - Math.max(s.start, from);
    if (m > 0) by.set(s.site, { minutes: (by.get(s.site)?.minutes ?? 0) + m, mode: s.mode });
  }
  return [...by].map(([site, v]) => ({ site, ...v }));
}

/** "50 min: 40 in Xcode, 10 on figma.com, all creating." Read straight off the log. */
function timerSummary(spans: Span[], run: { start: number; length: number }) {
  const parts = windowOf(spans, run.start, run.start + run.length);
  const modes = new Set(parts.map((p) => p.mode));
  const where = parts.map((p) => `${p.minutes} ${isApp(p.site) ? 'in' : 'on'} ${p.site}`);
  const body =
    parts.length === 1
      ? `${run.length} min ${modeVerb[parts[0]!.mode]} ${isApp(parts[0]!.site) ? 'in' : 'on'} ${parts[0]!.site}.`
      : `${run.length} min: ${where.join(', ')}${modes.size === 1 ? `, all ${modeVerb[parts[0]!.mode]}` : ''}.`;
  return { time: clockOf(run.start + run.length), title: 'Focus timer ended', body };
}

/** Notifications quote the scope that sends them: the extension counts Chrome, the Mac app the whole Mac. */
export function notificationsFor(scope: Scope) {
  const day = summarise(scope === 'mac' ? MAC_TODAY_SPANS : TODAY_SPANS);
  const longest = [...day.focus].sort((a, b) => len(b) - len(a))[0]!;
  const week = scope === 'mac' ? MAC_DAYWEEK : DAYWEEK;
  const label = SCOPE_LABEL[scope];
  return {
    evening: { time: '21:00', title: 'Today', body: `Today, ${label}: ${Math.round(day.active * 100)}% active, ${day.focusBlocks} focus blocks, longest ${minutes(len(longest))} ${placeOf(longest)}.` },
    weekly: { title: `Week ${WEEK.number}`, body: `Week ${WEEK.number}, ${label}: ${Math.round(week.active * 100)}% active, ${week.focusBlocks} focus blocks. Your readout is ready.` },
    goal: { title: 'Goal met', body: `Active share ${scope === 'mac' ? 'on the whole Mac' : 'in Chrome'} reached 40% this week.` },
    focusEnd: timerSummary(scope === 'mac' ? MAC_TODAY_SPANS : TODAY_SPANS, TIMER_RUN[scope]),
  };
}
export const NOTIFICATIONS = notificationsFor('browser');
