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
 * Additive building blocks for one platform on one day, kept for good (D29). Two rollups for the
 * same key merge by adding every field (concatenating `sessionMs`), so no medians or finished
 * metrics live here. All times are attended milliseconds.
 */
export const DailyRollupSchema = z.object({
  day: DayKeySchema,
  platform: PlatformSchema,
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

export const ContentEventSchema = z.discriminatedUnion('type', [
  ItemSeenSchema,
  ImpressionEventSchema,
  ExpandEventSchema,
  PageEventSchema,
]);
export type ContentEvent = z.infer<typeof ContentEventSchema>;

/** Events from one tab on one platform, sent with the `ingest` message. */
export const BatchSchema = z
  .object({
    platform: PlatformSchema,
    sentAt: EpochMs,
    events: z.array(ContentEventSchema).min(1).max(BATCH_MAX_EVENTS),
  })
  .superRefine((batch, ctx) => {
    batch.events.forEach((event, index) => {
      const key =
        event.type === 'item' ? event.key : event.type === 'impression' ? event.itemKey : null;
      if (key !== null && !keyMatchesPlatform(key, batch.platform))
        ctx.addIssue({
          code: 'custom',
          message: "An event's item belongs to another platform",
          path: ['events', index],
        });
    });
  });
export type Batch = z.infer<typeof BatchSchema>;

// ---- Helpers ------------------------------------------------------------------------------------

/** Index of the DWELL_BUCKET_EDGES_MS bucket that holds a dwell time. */
export function dwellBucket(dwellMs: number): number {
  if (!(dwellMs >= 0)) throw new RangeError(`Not a dwell time: ${dwellMs}`);
  return DWELL_BUCKET_EDGES_MS.findLastIndex((edge) => edge <= dwellMs);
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
