import { z } from 'zod';
import { isSwitchId, SWITCHES } from '../focus/hide';
import { MAX_SITE_RULES } from '../focus/rules';
import type { Category, Mode } from '@neuralfeed/core/constants';
import type { DailyRollup, Scope } from '@neuralfeed/core/domain';
import type { FeedSession } from '@neuralfeed/ui';
import type { MetricValues } from '@neuralfeed/core/metrics/registry';
import type { DayKey } from '@neuralfeed/core/time';
import type { Nudge } from '../nudges/notifier';

/** The Mac app's native messaging host (docs/desktop.md). */
export const HOST_NAME = 'com.neuralfeed.desktop';
/** The protocol version this extension speaks; `hello` tells which ones the app speaks. */
export const PROTOCOL_VERSION = 1;
/** The host refuses a message over this many bytes of UTF-8 JSON, and chunks its own above it. */
export const MAX_MESSAGE_BYTES = 1024 * 1024;
/** Events per pull: the host's cap. */
export const MAX_PULL = 500;
/** The host splits a long answer into 256 kB chunks; 64 of them is far past any real config. */
const MAX_CHUNKS = 64;

const Count = z.number().int().nonnegative();
const Revision = z.number().int().nonnegative();
/** Random per app database: revisions from another store (a reset app) don't count. */
const StoreId = z.string().min(1).max(64);

/** The config on the wire: the app keeps `settings` and `siteRules` as given. */
export const WireConfigSchema = z.object({
  settings: z.record(z.string(), z.unknown()),
  siteRules: z.array(z.unknown()).max(MAX_SITE_RULES),
  // Only the switches this extension knows; a newer app's extra ones are dropped, not refused.
  featureBlocks: z
    .record(z.string(), z.boolean())
    .refine((blocks) => Object.keys(blocks).length <= 4 * SWITCHES.length, {
      error: 'Too many feature blocks',
    })
    .transform((blocks) =>
      Object.fromEntries(Object.entries(blocks).filter(([id]) => isSwitchId(id))),
    ),
});
export type WireConfig = z.infer<typeof WireConfigSchema>;

/** Everything the host sends, validated before use: the app is another program. */
export const HostMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('hello'),
    appVersion: z.string(),
    minVersion: Count,
    maxVersion: Count,
    // The user deleted everything in the app; older apps leave it out.
    wipeRequested: z.boolean().optional(),
    // The optional requests the app takes, such as `activity`; older apps leave it out.
    features: z.array(z.string()).max(32).optional(),
  }),
  // Each event is checked on its own (DesktopAppEventSchema), so one bad event drops alone.
  z.object({ type: z.literal('events'), events: z.array(z.unknown()).max(MAX_PULL) }),
  z.object({ type: z.literal('acked'), count: Count }),
  z.object({ type: z.literal('stored'), stored: Count, frozen: Count }),
  WireConfigSchema.extend({ type: z.literal('config'), revision: Revision, storeId: StoreId }),
  z.object({ type: z.literal('unchanged'), revision: Revision, storeId: StoreId }),
  z.object({ type: z.literal('notified'), shown: z.boolean() }),
  z.object({ type: z.literal('wiped') }),
  z.object({ type: z.literal('error'), code: z.string(), message: z.string() }),
  z.object({
    type: z.literal('chunk'),
    index: Count,
    count: z.number().int().min(1).max(MAX_CHUNKS),
    data: z.string(),
  }),
]);
export type HostMessage = z.infer<typeof HostMessageSchema>;
export type ConfigMessage = Extract<HostMessage, { type: 'config' | 'unchanged' }>;

/** One day's rollup for one scope; the app freezes a closed day. */
export interface WireRollup {
  day: DayKey;
  scope: Scope;
  closed: boolean;
  data: DailyRollup;
}

/** Attended time on one registrable domain in a day, by mode. Never an address or a title. */
export interface WireSite {
  domain: string;
  category: Category;
  msByMode: Partial<Record<Mode, number>>;
}

/** A feed session as the app keeps it: the shared screens' FeedSession without its day. */
export type WireSession = Omit<FeedSession, 'day'>;

/** One day's sites and feed sessions, which the app replaces whole. */
export interface WireActivity {
  day: DayKey;
  sites: WireSite[];
  sessions: WireSession[];
}

/** What the extension sends. */
export type Request =
  | { type: 'hello'; extensionVersion: string; browserId: string }
  | { type: 'pull'; max: number }
  | { type: 'ack'; ids: string[] }
  | { type: 'rollups'; rollups: WireRollup[] }
  | { type: 'summary'; day: DayKey; data: MetricValues }
  /** Only to an app whose hello lists the `activity` feature. */
  | { type: 'activity'; days: WireActivity[] }
  | { type: 'config'; sinceRevision?: number; storeId?: string }
  | ({ type: 'putConfig'; revision: number } & WireConfig)
  | ({ type: 'notify' } & Nudge)
  /** Everything this browser sent, and the shared config, deleted in the app. */
  | { type: 'wipe' };

/** The answer types each request gets; `error` can answer any of them. */
export const ANSWERS = {
  hello: ['hello'],
  pull: ['events'],
  ack: ['acked'],
  rollups: ['stored'],
  summary: ['stored'],
  activity: ['stored'],
  config: ['config', 'unchanged'],
  putConfig: ['config'],
  notify: ['notified'],
  wipe: ['wiped'],
} as const satisfies Record<Request['type'], readonly HostMessage['type'][]>;
export type Answer<T extends Request['type']> = Extract<
  HostMessage,
  { type: (typeof ANSWERS)[T][number] }
>;

/** The size the host measures: UTF-8 bytes of the JSON. */
export const byteLength = (message: unknown): number =>
  new TextEncoder().encode(JSON.stringify(message)).length;

/** Room left in each message for the envelope around the rollups. */
const ENVELOPE_BYTES = 1_024;

/**
 * A day is closed, and frozen in the app, this long after its 04:00 end, so late batches and app
 * spans that ran past 04:00 still reach it.
 */
export const CLOSE_GRACE_MS = 2 * 3_600_000;

/** Packs items into as few batches as fit one message each; one too large alone is skipped. */
function pack<T>(items: readonly T[]): { batches: T[][]; skipped: number } {
  const batches: T[][] = [];
  const limit = MAX_MESSAGE_BYTES - ENVELOPE_BYTES;
  let current: T[] = [];
  let size = 0;
  let skipped = 0;
  for (const item of items) {
    // One more byte for the comma between items.
    const bytes = byteLength(item) + 1;
    if (bytes > limit) {
      skipped++;
      continue;
    }
    if (size + bytes > limit) {
      batches.push(current);
      current = [];
      size = 0;
    }
    current.push(item);
    size += bytes;
  }
  if (current.length > 0) batches.push(current);
  return { batches, skipped };
}

/**
 * Packs rollups into as few `rollups` messages as stay under MAX_MESSAGE_BYTES. Days before
 * `openFrom` (the day CLOSE_GRACE_MS ago) go as closed. A rollup too large to send alone is left
 * out and counted in `skipped`.
 */
export function rollupMessages(
  rollups: readonly DailyRollup[],
  openFrom: DayKey,
): { messages: Extract<Request, { type: 'rollups' }>[]; skipped: number } {
  const { batches, skipped } = pack(
    rollups.map((rollup): WireRollup => ({
      day: rollup.day,
      scope: rollup.scope,
      closed: rollup.day < openFrom,
      data: rollup,
    })),
  );
  return { messages: batches.map((batch) => ({ type: 'rollups', rollups: batch })), skipped };
}

/** Packs days of activity into `activity` messages the same way. */
export function activityMessages(days: readonly WireActivity[]): {
  messages: Extract<Request, { type: 'activity' }>[];
  skipped: number;
} {
  const { batches, skipped } = pack(days);
  return { messages: batches.map((batch) => ({ type: 'activity', days: batch })), skipped };
}
