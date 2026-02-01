/**
 * The core's plain constants and their union types, with no zod: importing this module costs a
 * page only these values. domain.ts re-exports all of it with the schemas.
 */
/** Stamped on every daily rollup. Bump it when a metric definition or rollup field changes. */
export const SCORING_VERSION = '3.0.0';

/**
 * A focal visit shorter than this is a fast pass, not an impression: it counts as an item seen
 * (and a quick skip) on its session, but gets no impression record.
 */
export const MIN_IMPRESSION_MS = 1_000;
/**
 * An item seen for less than this is a quick skip, fast passes included. Quick-skip share is
 * `quickSkips / itemsSeen`.
 */
export const QUICK_SKIP_MS = 3_000;
/** Attended feed activity on one platform with gaps shorter than this is one session. */
export const SESSION_GAP_MS = 5 * 60_000;
/** Content scripts flush a batch every this many milliseconds, on hide and on pagehide. */
export const BATCH_FLUSH_MS = 5_000;
/** ...or as soon as this many events are waiting. */
export const BATCH_MAX_EVENTS = 50;
/** One mode held this long, with no switch longer than FOCUS_GAP_MS, is a focus block. */
export const FOCUS_BLOCK_MS = 25 * 60_000;
/** A switch away shorter than this doesn't end a focus block. */
export const FOCUS_GAP_MS = 60_000;
/** Bedtime when the user has not set one: 23:00, as a local minute of the day. */
export const DEFAULT_BEDTIME_MINUTE = 23 * 60;
/** Raw events (items, impressions, sessions, visits) are kept this long; older events are refused. */
export const RAW_RETENTION_MS = 30 * 86_400_000;
/** How far an event or batch time may run ahead of the background's clock. */
export const MAX_CLOCK_SKEW_MS = 5 * 60_000;
/** Main content at least this long is long-form: it can be deep read and may send a text sample. */
export const LONGFORM_MIN_WORDS = 600;
/** A visit keeps at most this many mode segments; the background starts a new visit past it. */
export const MAX_VISIT_SEGMENTS = 500;
/** An activity event carries at most this many mode segments. */
export const MAX_EVENT_SEGMENTS = 100;
/** Text longer than this is cut by the adapter before it leaves the page. */
export const MAX_TEXT_CHARS = 500;
/** Daily rollups keep milliseconds for this many creators, the ones with the most time. */
export const CREATOR_LIMIT = 50;
/**
 * Lower edges of the dwell histogram's buckets, in milliseconds. Bucket i counts items seen
 * with `edge[i] <= dwell < edge[i + 1]`; the last bucket is open. Bucket 0 holds the fast
 * passes, and MIN_IMPRESSION_MS and QUICK_SKIP_MS are edges.
 */
export const DWELL_BUCKET_EDGES_MS = [
  0, 1_000, 2_000, 3_000, 5_000, 10_000, 20_000, 30_000, 60_000, 120_000, 300_000,
] as const;

/** A lowercase domain name, ASCII or punycode; DomainSchema in domain.ts is built on it. */
export const DOMAIN_PATTERN =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;
export const isDomain = (value: string): boolean =>
  value.length <= 253 && DOMAIN_PATTERN.test(value);

export const PLATFORMS = ['youtube', 'tiktok', 'instagram', 'linkedin', 'x', 'reddit'] as const;
export type Platform = (typeof PLATFORMS)[number];

/** Where each platform's feeds live: its optional host permissions and content-script matches. */
export const PLATFORM_ORIGINS: Readonly<Record<Platform, readonly string[]>> = {
  youtube: ['https://www.youtube.com/*', 'https://m.youtube.com/*'],
  tiktok: ['https://www.tiktok.com/*'],
  instagram: ['https://www.instagram.com/*'],
  linkedin: ['https://www.linkedin.com/*'],
  x: ['https://x.com/*'],
  reddit: ['https://www.reddit.com/*', 'https://old.reddit.com/*'],
};

/**
 * The registrable domain each platform's visits are recorded under: excluding it leaves out the
 * platform's feed sessions too.
 */
export const PLATFORM_DOMAINS: Readonly<Record<Platform, string>> = {
  youtube: 'youtube.com',
  tiktok: 'tiktok.com',
  instagram: 'instagram.com',
  linkedin: 'linkedin.com',
  x: 'x.com',
  reddit: 'reddit.com',
};

export const FORMATS = [
  'short_video',
  'long_video',
  'text',
  'image',
  'carousel',
  'document',
  'link',
  'live',
] as const;
export type Format = (typeof FORMATS)[number];

/** Who put an item in front of the user. `unknown` is left out of the chosen-for-you denominator. */
export const SOURCES = ['followed', 'suggested', 'sponsored', 'searched', 'unknown'] as const;
export type Source = (typeof SOURCES)[number];

export const INTENTIONS = ['check', 'catch_up', 'pass_time', 'learn'] as const;
export type Intention = (typeof INTENTIONS)[number];

/**
 * What the user was doing with an attended second (D33). Exactly one mode per second.
 * Create, deep_read and learn make up the active share.
 */
export const MODES = [
  'create',
  'deep_read',
  'learn',
  'scroll',
  'watch',
  'communicate',
  'other',
] as const;
export type Mode = (typeof MODES)[number];

/** Modes counted in the active share. */
export const ACTIVE_MODES: readonly Mode[] = ['create', 'deep_read', 'learn'];

/**
 * What kind of site or desktop app something is, from the bundled lists or page signals. The
 * SENSITIVE_CATEGORIES are excluded by default (D34).
 */
export const CATEGORIES = [
  'social',
  'news',
  'longform',
  'reference',
  'learning',
  'video',
  'work',
  'communication',
  'ai',
  'shopping',
  'entertainment',
  'banking',
  'health',
  'adult',
  'other',
] as const;
export type Category = (typeof CATEGORIES)[number];

/**
 * Categories nothing is recorded for unless the user opts in: ingest drops activity on them
 * before anything is stored.
 */
export const SENSITIVE_CATEGORIES = [
  'banking',
  'health',
  'adult',
] as const satisfies readonly Category[];
export type SensitiveCategory = (typeof SENSITIVE_CATEGORIES)[number];

export function isSensitiveCategory(category: Category): category is SensitiveCategory {
  return (SENSITIVE_CATEGORIES as readonly Category[]).includes(category);
}

/**
 * Where a rollup's time happened: one of the six feed platforms, any other site (`web`), or a
 * desktop app reported by the companion (`desktop`). A day's totals are the sum over scopes.
 */
export const SCOPES = [...PLATFORMS, 'web', 'desktop'] as const;
export type Scope = (typeof SCOPES)[number];

/**
 * Lower edges of the word-count buckets for a page's main content. A visit keeps only the
 * bucket index, never the count or the text. 600 words is the deep-read threshold.
 */
export const WORD_BUCKET_EDGES = [0, 200, LONGFORM_MIN_WORDS, 1_500, 3_000, 6_000] as const;
