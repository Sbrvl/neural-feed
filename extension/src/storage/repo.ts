import type { IDBPDatabase, IDBPTransaction } from 'idb';
import {
  MAX_VISIT_SEGMENTS,
  MIN_IMPRESSION_MS,
  SESSION_GAP_MS,
  wordBucket,
  type BatchScope,
  type Category,
  type FeedItem,
  type Impression,
  type ImpressionEvent,
  type ModeSegment,
  type Platform,
  type Session,
  type TopicId,
  type Visit,
} from '@neuralfeed/core/domain';
import { buildDailyRollups, type RollupSettings } from '@neuralfeed/core/rollup/build';
import { addDays, dayKey, dayStart, type DayKey } from '@neuralfeed/core/time';
import type { Database } from './db';

/** Every store one ingest transaction writes. */
export const INGEST_STORES = [
  'batches',
  'items',
  'impressions',
  'sessions',
  'visits',
  'daily',
] as const;
/** Batch ids are remembered this long; a content script resends a batch within seconds. */
export const SEEN_BATCH_TTL_MS = 86_400_000;

type Schema = Database extends IDBPDatabase<infer S> ? S : never;
export type IngestTransaction = IDBPTransaction<
  Schema,
  (typeof INGEST_STORES)[number][],
  'readwrite'
>;

/** The stores a day's rollup rebuild reads and writes. */
const ROLLUP_STORES = ['impressions', 'sessions', 'visits', 'items', 'daily'] as const;

/**
 * The items behind the last rebuilt day's impressions, kept for its next rebuild: the current day
 * is rebuilt every ROLLUP_THROTTLE_MS while the user scrolls, and reading its items was over a
 * third of a heavy day's rebuild in Chrome (docs/performance.md). It can't go stale: items are
 * only ever added, and retention deletes only items no impression refers to.
 */
let lastItems:
  | {
      db: Database;
      day: DayKey;
      items: Map<FeedItem['key'], FeedItem>;
      /** Keys looked up and not found. Their item may still arrive, so they are looked up again, one by one. */
      absent: Set<FeedItem['key']>;
    }
  | undefined;

/**
 * Rebuilds every rollup of one feed day from all that day's raw records, never patching (D29):
 * a day's switches and focus blocks span every scope, so its scopes are rebuilt together. Runs in
 * its own transaction, so ingest never waits on it.
 */
export async function rebuildDay(
  db: Database,
  day: DayKey,
  settings: RollupSettings,
): Promise<void> {
  const tx = db.transaction([...ROLLUP_STORES], 'readwrite');
  const [impressions, sessions, visits, stale] = await Promise.all([
    tx.objectStore('impressions').index('byDay').getAll(day),
    tx.objectStore('sessions').index('byDay').getAll(day),
    tx.objectStore('visits').index('byDay').getAll(day),
    tx.objectStore('daily').index('byDay').getAllKeys(day),
  ]);
  const cached = lastItems?.db === db && lastItems.day === day ? lastItems : undefined;
  const items = cached?.items ?? new Map<FeedItem['key'], FeedItem>();
  const missing = new Set<FeedItem['key']>();
  // The span of the impressions whose items were never looked up.
  let from = Infinity;
  let to = -Infinity;
  for (const { itemKey, startedAt } of impressions) {
    if (items.has(itemKey)) continue;
    missing.add(itemKey);
    if (cached?.absent.has(itemKey) === true) continue;
    from = Math.min(from, startedAt);
    to = Math.max(to, startedAt);
  }
  if (from <= to) {
    // Most items are first seen with their first impression: one ranged read instead of a
    // request per item, which dominated a heavy day's rebuild (docs/performance.md).
    const range = IDBKeyRange.bound(from, to);
    for (const item of await tx.objectStore('items').index('byFirstSeen').getAll(range)) {
      items.set(item.key, item);
      missing.delete(item.key);
    }
  }
  // The rest at once: the transaction queues them without a round trip each.
  const found = await Promise.all([...missing].map((key) => tx.objectStore('items').get(key)));
  for (const item of found) {
    if (item === undefined) continue;
    items.set(item.key, item);
    missing.delete(item.key);
  }
  lastItems = { db, day, items, absent: missing };
  const rollups = buildDailyRollups(day, { impressions, items, sessions, visits }, settings);
  await Promise.all([
    ...stale.map((key) => tx.objectStore('daily').delete(key)),
    ...rollups.map((rollup) => tx.objectStore('daily').put(rollup)),
  ]);
  await tx.done;
}

/** Page activity with the category and topic the background settled on; its text is gone. */
export interface PreparedActivity {
  domain: string;
  category: Category;
  segments: ModeSegment[];
  wordCount?: number;
  topic?: TopicId;
  /** True when the page was a feed, so the time extends the platform's session. */
  feed: boolean;
}

/** A validated batch with its text already classified and dropped (D22). */
export interface PreparedBatch {
  /** The page's batch id: a batch already written is skipped whole. */
  id: string;
  scope: BatchScope;
  items: FeedItem[];
  impressions: ImpressionEvent[];
  activity: PreparedActivity[];
}

export interface RepoDeps {
  now: number;
  timeZone: string;
  newId(): string;
}

const span = (segments: readonly ModeSegment[]) =>
  segments.reduce((sum, s) => sum + s.endedAt - s.startedAt, 0);

/** Splits ordered segments at each 04:00 rollover, so every part belongs to one day. */
export function splitByDay(
  segments: readonly ModeSegment[],
  timeZone: string,
): { day: DayKey; segments: ModeSegment[] }[] {
  const parts: { day: DayKey; segments: ModeSegment[] }[] = [];
  for (const segment of segments) {
    let { startedAt } = segment;
    while (startedAt < segment.endedAt) {
      const day = dayKey(startedAt, timeZone);
      const endedAt = Math.min(segment.endedAt, dayStart(addDays(day, 1), timeZone));
      const piece = { mode: segment.mode, startedAt, endedAt };
      const last = parts.at(-1);
      if (last?.day === day) last.segments.push(piece);
      else parts.push({ day, segments: [piece] });
      startedAt = endedAt;
    }
  }
  return parts;
}

/** Assigns feed time to platform sessions: one per platform until a gap of SESSION_GAP_MS or a new day. */
class SessionCursor {
  private current: Session | undefined;
  private loaded = false;
  /** Sessions this batch created or extended, by id. */
  readonly touched = new Map<string, Session>();

  constructor(
    private readonly tx: IngestTransaction,
    private readonly platform: Platform,
    private readonly deps: RepoDeps,
  ) {}

  /** The session holding an interval of one day, extending the current one or starting a new one. */
  async at(day: DayKey, startedAt: number, endedAt: number): Promise<Session> {
    if (!this.loaded) {
      this.loaded = true;
      this.current = await this.latest();
    }
    const current = this.current;
    if (current?.day === day && startedAt - current.endedAt < SESSION_GAP_MS) {
      current.startedAt = Math.min(current.startedAt, startedAt);
      current.endedAt = Math.max(current.endedAt, endedAt);
      this.touched.set(current.id, current);
      return current;
    }
    const session: Session = {
      id: this.deps.newId(),
      platform: this.platform,
      day,
      startedAt,
      endedAt,
      attendedMs: 0,
      impressions: 0,
      fastPasses: 0,
    };
    this.current = session;
    this.touched.set(session.id, session);
    return session;
  }

  private async latest(): Promise<Session | undefined> {
    const index = this.tx.objectStore('sessions').index('byStartedAt');
    let cursor = await index.openCursor(null, 'prev');
    while (cursor !== null && cursor.value.platform !== this.platform)
      cursor = await cursor.continue();
    return cursor?.value;
  }
}

/** Appends one day's segments to the site's open visit, or starts a visit. */
async function addVisit(
  tx: IngestTransaction,
  activity: PreparedActivity,
  day: DayKey,
  segments: ModeSegment[],
  newId: () => string,
): Promise<void> {
  const visits = tx.objectStore('visits');
  const first = segments[0];
  if (first === undefined) return;
  const previous = (await visits.index('byDomainDay').getAll([activity.domain, day]))
    .filter(
      (visit) =>
        visit.endedAt <= first.startedAt &&
        first.startedAt - visit.endedAt < SESSION_GAP_MS &&
        visit.segments.length + segments.length <= MAX_VISIT_SEGMENTS,
    )
    .sort((a, b) => b.endedAt - a.endedAt)[0];
  const merged = [...(previous?.segments ?? [])];
  for (const segment of segments) {
    const last = merged.at(-1);
    if (last?.mode === segment.mode && last.endedAt === segment.startedAt)
      merged[merged.length - 1] = { ...last, endedAt: segment.endedAt };
    else merged.push(segment);
  }
  const topic = activity.topic ?? previous?.topic;
  const bucket =
    activity.wordCount === undefined ? previous?.wordBucket : wordBucket(activity.wordCount);
  const visit: Visit = {
    id: previous?.id ?? newId(),
    domain: activity.domain,
    category: activity.category,
    day,
    startedAt: merged[0]?.startedAt ?? first.startedAt,
    endedAt: merged.at(-1)?.endedAt ?? first.endedAt,
    segments: merged,
    ...(bucket !== undefined && { wordBucket: bucket }),
    ...(topic !== undefined && { topic }),
    source: 'browser',
  };
  await visits.put(visit);
}

/**
 * Writes one batch in one transaction (D28): new items, impressions and fast passes with their
 * sessions and visits, and returns the feed days it touched, whose rollups are now stale. Impressions
 * already stored (a retried batch) are skipped by id.
 */
export async function writeBatch(
  db: Database,
  batch: PreparedBatch,
  deps: RepoDeps,
): Promise<{ stored: boolean; days: DayKey[] }> {
  const tx = db.transaction([...INGEST_STORES], 'readwrite');
  // Checked and recorded in the same transaction as the writes, so a batch is written exactly once.
  const seen = tx.objectStore('batches');
  if ((await seen.getKey(batch.id)) !== undefined) {
    await tx.done;
    return { stored: false, days: [] };
  }
  await seen.add({ id: batch.id, receivedAt: deps.now });
  const expired = IDBKeyRange.upperBound(deps.now - SEEN_BATCH_TTL_MS, true);
  for (
    let cursor = await seen.index('byReceivedAt').openCursor(expired);
    cursor !== null;
    cursor = await cursor.continue()
  )
    await cursor.delete();

  const days = new Set<DayKey>();
  const touch = (day: DayKey) => days.add(day);
  const sessions = batch.scope === 'web' ? null : new SessionCursor(tx, batch.scope, deps);
  const itemStore = tx.objectStore('items');
  const impressionStore = tx.objectStore('impressions');

  for (const item of batch.items)
    if ((await itemStore.getKey(item.key)) === undefined) await itemStore.add(item);

  // Sessions grow in time order, whatever order the events came in.
  type Timed = { at: number } & (
    | { impression: ImpressionEvent }
    | { activity: PreparedActivity; day: DayKey; segments: ModeSegment[] }
  );
  const timed: Timed[] = [
    ...batch.impressions.map((impression) => ({ at: impression.startedAt, impression })),
    ...batch.activity.flatMap((activity) =>
      splitByDay(activity.segments, deps.timeZone).map(({ day, segments }) => ({
        at: segments[0]?.startedAt ?? 0,
        activity,
        day,
        segments,
      })),
    ),
  ].sort((a, b) => a.at - b.at);

  for (const entry of timed) {
    if ('impression' in entry) {
      const event = entry.impression;
      if (sessions === null || (await impressionStore.getKey(event.id)) !== undefined) continue;
      const day = dayKey(event.startedAt, deps.timeZone);
      const dayEnd = dayStart(addDays(day, 1), deps.timeZone);
      const session = await sessions.at(day, event.startedAt, Math.min(event.endedAt, dayEnd));
      touch(day);
      if (event.attendedMs < MIN_IMPRESSION_MS) {
        session.fastPasses++;
        continue;
      }
      session.impressions++;
      await impressionStore.add({
        id: event.id,
        itemKey: event.itemKey,
        sessionId: session.id,
        platform: session.platform,
        source: event.source,
        day,
        startedAt: event.startedAt,
        endedAt: event.endedAt,
        attendedMs: event.attendedMs,
        expanded: event.expanded,
      } satisfies Impression);
      continue;
    }
    const { activity, day, segments } = entry;
    await addVisit(tx, activity, day, segments, () => deps.newId());
    touch(day);
    const first = segments[0];
    const last = segments.at(-1);
    if (activity.feed && sessions !== null && first !== undefined && last !== undefined) {
      const session = await sessions.at(day, first.startedAt, last.endedAt);
      // Windows from two tabs can overlap; attended time never exceeds the session's span.
      session.attendedMs = Math.min(
        session.attendedMs + span(segments),
        session.endedAt - session.startedAt,
      );
    }
  }

  for (const session of sessions?.touched.values() ?? []) {
    await tx.objectStore('sessions').put(session);
    touch(session.day);
  }
  await tx.done;
  return { stored: true, days: [...days] };
}
