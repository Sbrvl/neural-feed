import { z } from 'zod';
import { TOPIC_IDS, UNCLASSIFIED } from './taxonomy';
import { DAY_KEY_PATTERN, type DayKey } from './time';

/** Stamped on every daily rollup. Bump it when a metric definition or rollup field changes. */
export const SCORING_VERSION = '3.0.0';

/** A visit to a focal item shorter than this is not an impression. */
export const MIN_IMPRESSION_MS = 1_000;
/** An impression shorter than this is a quick skip. */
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
/** Text longer than this is cut by the adapter before it leaves the page. */
export const MAX_TEXT_CHARS = 500;
/** Daily rollups keep milliseconds for this many creators, the ones with the most time. */
export const CREATOR_LIMIT = 50;
/**
 * Lower edges of the dwell histogram's buckets, in milliseconds. Bucket i counts impressions
 * with `edge[i] <= dwell < edge[i + 1]`; the last bucket is open. QUICK_SKIP_MS is an edge.
 */
export const DWELL_BUCKET_EDGES_MS = [
  0, 1_000, 2_000, 3_000, 5_000, 10_000, 20_000, 30_000, 60_000, 120_000, 300_000,
] as const;

export const PLATFORMS = ['youtube', 'tiktok', 'instagram', 'linkedin', 'x', 'reddit'] as const;
export const PlatformSchema = z.enum(PLATFORMS);
export type Platform = z.infer<typeof PlatformSchema>;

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
export const FormatSchema = z.enum(FORMATS);
export type Format = z.infer<typeof FormatSchema>;

/** Who put an item in front of the user. `unknown` is left out of the chosen-for-you denominator. */
export const SOURCES = ['followed', 'suggested', 'sponsored', 'searched', 'unknown'] as const;
export const SourceSchema = z.enum(SOURCES);
export type Source = z.infer<typeof SourceSchema>;

export const INTENTIONS = ['check', 'catch_up', 'pass_time', 'learn'] as const;
export const IntentionSchema = z.enum(INTENTIONS);
export type Intention = z.infer<typeof IntentionSchema>;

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
export const ModeSchema = z.enum(MODES);
export type Mode = z.infer<typeof ModeSchema>;

/** Modes counted in the active share. */
export const ACTIVE_MODES: readonly Mode[] = ['create', 'deep_read', 'learn'];

/** What kind of site or desktop app something is, from the bundled lists or page signals. */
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
  'other',
] as const;
export const CategorySchema = z.enum(CATEGORIES);
export type Category = z.infer<typeof CategorySchema>;

/**
 * Where a rollup's time happened: one of the six feed platforms, any other site (`web`), or a
 * desktop app reported by the companion (`desktop`). A day's totals are the sum over scopes.
 */
export const SCOPES = [...PLATFORMS, 'web', 'desktop'] as const;
export const ScopeSchema = z.enum(SCOPES);
export type Scope = z.infer<typeof ScopeSchema>;

/** Scopes a content script can send a batch for. */
export const BatchScopeSchema = z.enum([...PLATFORMS, 'web']);
export type BatchScope = z.infer<typeof BatchScopeSchema>;

/**
 * A registrable domain such as `example.co.uk`, lowercase, punycode for non-ASCII. Never a
 * subdomain path, URL or port (D34); the content script reduces the host before sending it.
 */
export const DomainSchema = z
  .string()
  .max(253)
  .regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/, {
    error: 'Expected a lowercase registrable domain',
  });

/**
 * Lower edges of the word-count buckets for a page's main content. A visit keeps only the
 * bucket index, never the count or the text. 600 words is the deep-read threshold.
 */
export const WORD_BUCKET_EDGES = [0, 200, 600, 1_500, 3_000, 6_000] as const;

export const TopicIdSchema = z.enum([...TOPIC_IDS, UNCLASSIFIED]);
export type TopicId = z.infer<typeof TopicIdSchema>;

/** `<platform>:<the platform's own id for the item>`, unique across platforms. */
export const ItemKeySchema = z.templateLiteral([PlatformSchema, ':', z.string().min(1).max(200)]);
export type ItemKey = z.infer<typeof ItemKeySchema>;

export const DayKeySchema = z.custom<DayKey>(
  (value) => typeof value === 'string' && DAY_KEY_PATTERN.test(value),
  { error: 'Expected a day key, YYYY-MM-DD' },
);

/** Milliseconds since the epoch. */
const EpochMs = z.number().int().nonnegative();
const DurationMs = z.number().int().nonnegative();
const Count = z.number().int().nonnegative();
const Id = z.string().min(1).max(64);
/** A creator's handle as the platform shows it. Raw handles live only in 30-day raw events. */
const Handle = z.string().min(1).max(100);

/** True when an item key starts with its own platform. */
export function keyMatchesPlatform(key: ItemKey, platform: Platform): boolean {
  return key.startsWith(`${platform}:`);
}

const keyMatches = (value: { key: ItemKey; platform: Platform }) =>
  keyMatchesPlatform(value.key, value.platform);
const KEY_MISMATCH = { error: "The item key's platform differs from the item's", path: ['key'] };

/** Time spent on screen can't exceed the time between start and end (D21). */
const withinInterval = (value: { startedAt: number; endedAt: number; attendedMs: number }) =>
  value.endedAt >= value.startedAt && value.attendedMs <= value.endedAt - value.startedAt;
const OUTSIDE_INTERVAL = { error: 'Attended time exceeds the interval', path: ['attendedMs'] };

// ---- Stored records -------------------------------------------------------------------------

/** One post, video or ad, as first seen. Its text is never stored (D22). */
export const FeedItemSchema = z
  .object({
    key: ItemKeySchema,
    platform: PlatformSchema,
    format: FormatSchema,
    source: SourceSchema,
    mediaMs: DurationMs.optional(),
    author: Handle.optional(),
    topic: TopicIdSchema,
    /** Which classifier build picked the topic, so items can be reclassified after an upgrade. */
    topicModel: z.string().min(1).max(64).optional(),
    firstSeenAt: EpochMs,
  })
  .refine(keyMatches, KEY_MISMATCH);
export type FeedItem = z.infer<typeof FeedItemSchema>;

/** A visit of at least MIN_IMPRESSION_MS to a focal item, with its dwell. */
export const ImpressionSchema = z
  .object({
    id: Id,
    itemKey: ItemKeySchema,
    sessionId: Id,
    platform: PlatformSchema,
    day: DayKeySchema,
    startedAt: EpochMs,
    endedAt: EpochMs,
    attendedMs: DurationMs,
    expanded: z.boolean(),
  })
  .refine(withinInterval, OUTSIDE_INTERVAL);
export type Impression = z.infer<typeof ImpressionSchema>;

/** Attended time can't exceed the visit, and each second has one mode. */
const modesWithinInterval = (value: {
  startedAt: number;
  endedAt: number;
  msByMode: Partial<Record<Mode, number>>;
}) =>
  value.endedAt >= value.startedAt &&
  Object.values(value.msByMode).reduce((sum, ms) => sum + ms, 0) <= value.endedAt - value.startedAt;
const MODES_OUTSIDE_INTERVAL = { error: 'Mode time exceeds the interval', path: ['msByMode'] };

/**
 * Time on one site or desktop app category (D33, D34). Holds counts and categories only:
 * never a URL, path, title, text or keystroke.
 */
export const VisitSchema = z
  .object({
    id: Id,
    /** The registrable domain for `browser` visits; desktop visits have none. */
    domain: DomainSchema.optional(),
    category: CategorySchema,
    day: DayKeySchema,
    startedAt: EpochMs,
    endedAt: EpochMs,
    msByMode: z.record(ModeSchema, DurationMs),
    /** Index into WORD_BUCKET_EDGES for the page's main content, when it has some. */
    wordBucket: z
      .number()
      .int()
      .min(0)
      .max(WORD_BUCKET_EDGES.length - 1)
      .optional(),
    topic: TopicIdSchema.optional(),
    source: z.enum(['browser', 'desktop']),
  })
  .refine(modesWithinInterval, MODES_OUTSIDE_INTERVAL)
  .refine((visit) => (visit.source === 'browser') === (visit.domain !== undefined), {
    error: 'Browser visits have a domain and desktop visits do not',
    path: ['domain'],
  });
export type Visit = z.infer<typeof VisitSchema>;

/** Contiguous attended activity on one platform, with gaps under SESSION_GAP_MS. */
export const SessionSchema = z
  .object({
    id: Id,
    platform: PlatformSchema,
    /** The day the session started; a session never splits across days. */
    day: DayKeySchema,
    startedAt: EpochMs,
    endedAt: EpochMs,
    attendedMs: DurationMs,
    impressions: Count,
    intention: IntentionSchema.optional(),
  })
  .refine(withinInterval, OUTSIDE_INTERVAL);
export type Session = z.infer<typeof SessionSchema>;

/**
 * Additive building blocks for one scope on one day, kept for good (D29). Two rollups for the
 * same key merge by adding every field (concatenating the arrays), so no medians or finished
 * metrics live here. All times are attended milliseconds. Feed fields (dwell, source, creators,
 * quick skips, sessions) stay empty for the `web` and `desktop` scopes.
 */
export const DailyRollupSchema = z.object({
  day: DayKeySchema,
  scope: ScopeSchema,
  scoringVersion: z.string().min(1),
  attendedMs: DurationMs,
  impressions: Count,
  /** Impressions per dwell bucket; see DWELL_BUCKET_EDGES_MS. */
  dwellHistogram: z.array(Count).length(DWELL_BUCKET_EDGES_MS.length),
  msBySource: z.record(SourceSchema, DurationMs),
  msByTopic: z.partialRecord(TopicIdSchema, DurationMs),
  msByFormat: z.partialRecord(FormatSchema, DurationMs),
  /** Local hour of day, 0 to 23. */
  msByHour: z.array(DurationMs).length(24),
  /** Keyed by hashHandle(author); at most CREATOR_LIMIT entries. */
  creatorMs: z
    .record(z.string().regex(/^[0-9a-f]{14}$/), DurationMs)
    .refine((creators) => Object.keys(creators).length <= CREATOR_LIMIT, {
      error: `At most ${CREATOR_LIMIT} creators`,
    }),
  /** Attended length of every session that started this day. */
  sessionMs: z.array(DurationMs),
  quickSkips: Count,
  afterBedtimeMs: DurationMs,
  msByMode: z.record(ModeSchema, DurationMs),
  msByCategory: z.partialRecord(CategorySchema, DurationMs),
  /** Changes of tab, site or mode, counted in the scope switched to. */
  switches: Count,
  /** Length of each focus block (FOCUS_BLOCK_MS or more in one mode), in the scope where it started. */
  focusBlocks: z.array(DurationMs.min(FOCUS_BLOCK_MS)),
});
export type DailyRollup = z.infer<typeof DailyRollupSchema>;

// ---- Content script to background --------------------------------------------------------

/** An item came on screen. `text` is classified in the background, then dropped. */
export const ItemSeenSchema = z
  .object({
    type: z.literal('item'),
    key: ItemKeySchema,
    platform: PlatformSchema,
    format: FormatSchema,
    source: SourceSchema,
    mediaMs: DurationMs.optional(),
    author: Handle.optional(),
    text: z.string().max(MAX_TEXT_CHARS).optional(),
    at: EpochMs,
  })
  .refine(keyMatches, KEY_MISMATCH);
export type ItemSeen = z.infer<typeof ItemSeenSchema>;

/**
 * A finished visit to a focal item. The content script picks the id so a retried batch can't
 * double count; the background assigns the session and the day.
 */
export const ImpressionEventSchema = z
  .object({
    type: z.literal('impression'),
    id: Id,
    itemKey: ItemKeySchema,
    startedAt: EpochMs,
    endedAt: EpochMs,
    attendedMs: DurationMs,
  })
  .refine(withinInterval, OUTSIDE_INTERVAL);
export type ImpressionEvent = z.infer<typeof ImpressionEventSchema>;

/** The user opened "see more" on the item of an impression. */
export const ExpandEventSchema = z.object({
  type: z.literal('expand'),
  impressionId: Id,
  at: EpochMs,
});
export type ExpandEvent = z.infer<typeof ExpandEventSchema>;

/**
 * The tab changed state: on a feed page (with the source its surface implies), on a page that
 * is not a feed, or hidden. URLs never leave the page.
 */
export const PageEventSchema = z.object({
  type: z.literal('page'),
  state: z.enum(['feed', 'not_feed', 'hidden']),
  surfaceSource: SourceSchema,
  at: EpochMs,
});
export type PageEvent = z.infer<typeof PageEventSchema>;

/**
 * Attended time on the page since the last activity event, split by mode. Keystrokes are a count
 * only, and password fields are never counted (D34). `wordCount` is the main content's length,
 * measured in the page and never sent as text.
 */
export const PageActivityEventSchema = z
  .object({
    type: z.literal('activity'),
    domain: DomainSchema,
    /** The page's own signals (og:type, <article>); the background's domain list wins. */
    categoryHint: CategorySchema.optional(),
    startedAt: EpochMs,
    endedAt: EpochMs,
    msByMode: z.partialRecord(ModeSchema, DurationMs),
    keystrokeCount: Count,
    wordCount: Count.optional(),
  })
  .refine(modesWithinInterval, MODES_OUTSIDE_INTERVAL);
export type PageActivityEvent = z.infer<typeof PageActivityEventSchema>;

export const ContentEventSchema = z.discriminatedUnion('type', [
  ItemSeenSchema,
  ImpressionEventSchema,
  ExpandEventSchema,
  PageEventSchema,
  PageActivityEventSchema,
]);
export type ContentEvent = z.infer<typeof ContentEventSchema>;

/** Events from one tab, sent with the `ingest` message. `web` batches carry no feed items. */
export const BatchSchema = z
  .object({
    scope: BatchScopeSchema,
    sentAt: EpochMs,
    events: z.array(ContentEventSchema).min(1).max(BATCH_MAX_EVENTS),
  })
  .superRefine((batch, ctx) => {
    batch.events.forEach((event, index) => {
      const key =
        event.type === 'item' ? event.key : event.type === 'impression' ? event.itemKey : null;
      if (key !== null && !key.startsWith(`${batch.scope}:`))
        ctx.addIssue({
          code: 'custom',
          message: "An event's item belongs to another platform",
          path: ['events', index],
        });
    });
  });
export type Batch = z.infer<typeof BatchSchema>;

// ---- Desktop companion to background (native messaging, D36) -----------------------------

/** The frontmost desktop app's category over an interval. Never a title or screen content. */
export const DesktopAppEventSchema = z
  .object({
    type: z.literal('app'),
    appCategory: CategorySchema,
    startedAt: EpochMs,
    endedAt: EpochMs,
  })
  .refine((value) => value.endedAt >= value.startedAt, {
    error: 'An app interval ends before it starts',
    path: ['endedAt'],
  });
export type DesktopAppEvent = z.infer<typeof DesktopAppEventSchema>;

// ---- Helpers ------------------------------------------------------------------------------------

/** Index of the DWELL_BUCKET_EDGES_MS bucket that holds a dwell time. */
export function dwellBucket(dwellMs: number): number {
  if (!(dwellMs >= 0)) throw new RangeError(`Not a dwell time: ${dwellMs}`);
  return DWELL_BUCKET_EDGES_MS.findLastIndex((edge) => edge <= dwellMs);
}

/** Index of the WORD_BUCKET_EDGES bucket that holds a word count. */
export function wordBucket(words: number): number {
  if (!(words >= 0)) throw new RangeError(`Not a word count: ${words}`);
  return WORD_BUCKET_EDGES.findLastIndex((edge) => edge <= words);
}

/**
 * A short key for a creator, so rollups kept for good hold no handles (D22). Handles compare
 * case-insensitively. Pseudonymous, not anonymous: a known handle can be hashed and matched.
 * cyrb53, a 53-bit non-cryptographic hash, as 14 hex digits.
 */
export function hashHandle(platform: Platform, handle: string): string {
  const input = `${platform}:${handle.trim().toLowerCase()}`;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hash = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return hash.toString(16).padStart(14, '0');
}
