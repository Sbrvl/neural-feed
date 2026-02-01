import { storage } from '@wxt-dev/storage';
import {
  BatchSchema,
  ContentEventSchema,
  eventSpan,
  MAX_CLOCK_SKEW_MS,
  RAW_RETENTION_MS,
  SENSITIVE_CATEGORIES,
  type Batch,
  type Category,
  type FeedItem,
  type ImpressionEvent,
  type TopicId,
} from '@neuralfeed/core/domain';
import { platformForHost, registrableDomain } from '@neuralfeed/core/hosts';
import { UNCLASSIFIED } from '@neuralfeed/core/taxonomy';
import type { Database } from '../storage/db';
import type { AttendedTimeSink } from '../focus/usage';
import { splitByDay, writeBatch, type PreparedActivity } from '../storage/repo';
import type { CategoryLookup } from '../tracking/domains';
import { sensitiveFromHost, type SensitiveCategory } from '../tracking/sensitive';
import { scopeAllowed } from './platforms';
import type { RollupScheduler } from './rollups';
import { ModelUnavailable } from './topics';
import { isExcluded, isPaused, loadTrackingSettings } from './scopes';

/** A batch that parsed but doesn't fit the tab that sent it or the background's clock. */
export class IngestRejected extends Error {
  override name = 'IngestRejected';
}

/**
 * One serialised event longer than this is dropped. The largest valid event, an activity event at
 * its 100-segment cap, is under 8,000; an item with 500 characters of text is under 1,500.
 */
export const MAX_EVENT_CHARS = 16_000;

/**
 * Drops oversize events and those that fail ContentEventSchema one by one, with a warning, so one
 * bad event can't make the whole batch fail. The content script doesn't validate: zod would blow
 * its size budget. Data without an events array is returned as it is, for validateBatch to refuse.
 */
export function wellFormedEvents(data: unknown): { data: unknown; kept: number; dropped: number } {
  if (typeof data !== 'object' || data === null || !('events' in data))
    return { data, kept: 0, dropped: 0 };
  const { events } = data;
  if (!Array.isArray(events)) return { data, kept: 0, dropped: 0 };
  const kept = events.filter(
    (event: unknown) =>
      JSON.stringify(event).length <= MAX_EVENT_CHARS &&
      ContentEventSchema.safeParse(event).success,
  );
  const dropped = events.length - kept.length;
  if (dropped > 0) console.warn(`NeuralFeed dropped ${dropped} malformed or oversize events`);
  return { data: { ...data, events: kept }, kept: kept.length, dropped };
}

/**
 * Validates a batch from a content script, which is untrusted input, once wellFormedEvents has
 * dropped its bad events: its shape (BatchSchema), that its scope matches the sending page and
 * every activity host is within the page's registrable domain, and that its times are neither in
 * the future nor older than raw-event retention. Returns the parsed batch with each activity host
 * reduced to that registrable domain (D34); callers store only this parsed output, never `data`
 * itself, so unknown fields are dropped.
 */
export function validateBatch(data: unknown, senderUrl: string | undefined, now: number): Batch {
  const batch = BatchSchema.parse(data);
  const host = senderUrl === undefined ? undefined : URL.parse(senderUrl)?.hostname;
  if (host === undefined) throw new IngestRejected('The batch came from no page.');
  const pageDomain = registrableDomain(host);
  if (pageDomain === null) throw new IngestRejected(`The page ${host} has no registrable domain.`);

  if (batch.scope !== 'web' && platformForHost(host) !== batch.scope)
    throw new IngestRejected(`A ${batch.scope} batch came from ${host}.`);

  if (batch.sentAt > now + MAX_CLOCK_SKEW_MS)
    throw new IngestRejected('The batch was sent in the future.');
  for (const event of batch.events) {
    const { from, to } = eventSpan(event);
    if (to > now + MAX_CLOCK_SKEW_MS) throw new IngestRejected('An event is in the future.');
    if (from < now - RAW_RETENTION_MS)
      throw new IngestRejected('An event is older than retention.');
    if (event.type === 'activity' && registrableDomain(event.domain) !== pageDomain)
      throw new IngestRejected(`Activity for ${event.domain} came from ${host}.`);
  }
  return {
    ...batch,
    events: batch.events.map((event) =>
      event.type === 'activity' ? { ...event, domain: pageDomain } : event,
    ),
  };
}

/** A serialised batch longer than this is refused before parsing: 50 events with 500-char texts fit well within it. */
export const MAX_BATCH_CHARS = 128_000;

/** Picks a topic for text, in memory; the text is dropped afterwards (D22, D26). */
export interface TopicClassifier {
  classify(text: string): Promise<{ topic: TopicId; model: string }>;
}

export interface IngestDeps {
  db: Promise<Database>;
  classifier: TopicClassifier;
  /** The bundled domain list, which names sensitive sites (banking, health, adult) for exclusion. */
  categories: CategoryLookup;
  /** Marks the days a stored batch changed, so their rollups get rebuilt. */
  rollups: Pick<RollupScheduler, 'touched'>;
  /** Hears attended time per domain and day as batches are stored, for daily limits (#27). */
  attended: AttendedTimeSink;
  newId(): string;
  now(): number;
  /** The system zone, used until the settings record one (see syncTimeZone). */
  timeZone(): string;
}

type Sender = Browser.runtime.MessageSender;

// The service worker keeps no ingest state in memory (D28): seen batch ids live in IndexedDB,
// and whether each tab's page is a feed, from its last page event, in session storage.
const tabFeeds = storage.defineItem<Record<string, boolean>>('session:ingestTabFeeds', {
  fallback: {},
});

/** The top frame of a normal (not incognito) tab, in this extension's content script. */
function checkSender(sender: Sender): number {
  const tabId = sender.tab?.id;
  if (sender.id !== browser.runtime.id || tabId === undefined || sender.frameId !== 0)
    throw new IngestRejected('Batches come only from a top-frame content script.');
  if (sender.tab?.incognito === true) throw new IngestRejected('Incognito tabs are never tracked.');
  return tabId;
}

async function classify(classifier: TopicClassifier, text: string | undefined) {
  if (text === undefined || text.trim() === '') return undefined;
  try {
    return await classifier.classify(text);
  } catch (error) {
    // The gate already reported why the model is unavailable; don't repeat it for each text.
    if (!(error instanceof ModelUnavailable))
      console.warn('NeuralFeed could not classify a text; it stays unclassified', error);
    return undefined;
  }
}

/**
 * The ingest message handler: checks the sender and the batch, drops what the user's scopes
 * and exclusions don't allow, classifies item and page text in memory, and writes the rest in
 * one transaction. Nothing it stores holds a URL, path, title or text (D22, D34).
 */
export function createIngest(deps: IngestDeps) {
  // One batch at a time, so the tab state's read-modify-write and the batch-id check never interleave.
  let queue: Promise<unknown> = Promise.resolve();
  return (data: unknown, sender: Sender): Promise<{ accepted: number }> => {
    const run = queue.then(() => ingestOne(deps, data, sender));
    // The caller gets run's outcome; the queue only needs to know it settled.
    queue = run.catch(() => undefined);
    return run;
  };
}

async function ingestOne(
  deps: IngestDeps,
  raw: unknown,
  sender: Sender,
): Promise<{ accepted: number }> {
  const tabId = checkSender(sender);
  const { data, kept, dropped } = wellFormedEvents(raw);
  // Acknowledged, not refused: a refused batch is sent again, and it would fail the same way.
  if (dropped > 0 && kept === 0) return { accepted: 0 };
  if (JSON.stringify(data).length > MAX_BATCH_CHARS)
    throw new IngestRejected('The batch is too large.');
  const now = deps.now();
  const batch = validateBatch(data, sender.url, now);
  // validateBatch proved the sender's URL has a registrable domain.
  const host = new URL(sender.url ?? '').hostname;
  const pageDomain = registrableDomain(host) ?? '';
  if (!(await scopeAllowed(batch.scope, host)))
    throw new IngestRejected(`${host} is not in the tracking scopes the user granted.`);

  const settings = await loadTrackingSettings();
  if (isPaused(settings, now)) return { accepted: 0 };
  const timeZone = settings.timeZone ?? deps.timeZone();
  // The full host, so the lists' private-suffix entries (`x.blogspot.com`) match.
  const listed = deps.categories.category(host);
  const hints = batch.events.flatMap((event) =>
    event.type === 'activity' && event.categoryHint !== undefined ? [event.categoryHint] : [],
  );
  // Any sensitive signal, from the host or the page, excludes the visit as the list would.
  const sensitive =
    sensitiveFromHost(host) ??
    hints.find((hint): hint is SensitiveCategory =>
      (SENSITIVE_CATEGORIES as readonly Category[]).includes(hint),
    );
  const pageCategory: Category | null = sensitive ?? listed;
  if (isExcluded(settings, pageDomain, pageCategory ?? hints[0] ?? 'other')) return { accepted: 0 };

  const db = await deps.db;
  const items: FeedItem[] = [];
  const impressions: ImpressionEvent[] = [];
  const activity: PreparedActivity[] = [];
  const itemEvents: Extract<Batch['events'][number], { type: 'item' }>[] = [];
  const feeds = await tabFeeds.getValue();
  let feed = feeds[tabId] ?? false;
  for (const event of batch.events) {
    if (event.type === 'page') feed = event.state === 'feed';
    else if (event.type === 'impression') impressions.push(event);
    else if (event.type === 'item') itemEvents.push(event);
    else {
      // A site on no list could be anything, sensitive included: its text is never classified.
      const topic = listed === null ? undefined : await classify(deps.classifier, event.textSample);
      activity.push({
        domain: event.domain,
        category: pageCategory ?? event.categoryHint ?? 'other',
        segments: event.segments,
        ...(event.wordCount !== undefined && { wordCount: event.wordCount }),
        ...(topic !== undefined && { topic: topic.topic }),
        feed,
      });
    }
  }

  // Items are looked up and classified together, so a batch waits for the slowest, not the sum.
  const known = await Promise.all(itemEvents.map((event) => db.getKey('items', event.key)));
  const fresh = itemEvents.filter((_, i) => known[i] === undefined);
  const topics = await Promise.all(fresh.map((event) => classify(deps.classifier, event.text)));
  fresh.forEach((event, i) => {
    const topic = topics[i];
    items.push({
      key: event.key,
      platform: event.platform,
      format: event.format,
      source: event.source,
      ...(event.mediaMs !== undefined && { mediaMs: event.mediaMs }),
      ...(event.author !== undefined && { author: event.author }),
      topic: topic?.topic ?? UNCLASSIFIED,
      ...(topic !== undefined && { topicModel: topic.model }),
      firstSeenAt: event.at,
    });
  });

  const { stored, days } = await writeBatch(
    db,
    { id: batch.id, scope: batch.scope, items, impressions, activity },
    {
      now,
      timeZone,
      newId: () => deps.newId(),
    },
  );
  await tabFeeds.setValue({ ...feeds, [tabId]: feed });
  // shortcut: a worker killed between the batch's commit and this mark leaves the day's rollups
  // stale until its next batch or rebuild; move the mark into the batch transaction if that shows.
  await deps.rollups.touched(days, batch.final === true);
  // Reported even for a batch already stored: if the report failed the first time, the resend
  // adds the time; if it succeeded, the sink counts the batch id once.
  await deps.attended.addAttended(
    batch.id,
    activity.flatMap(({ domain, segments }) =>
      splitByDay(segments, timeZone).flatMap((part) =>
        part.segments.map(({ mode, startedAt, endedAt }) => ({
          domain,
          day: part.day,
          startedAt,
          endedAt,
          mode,
        })),
      ),
    ),
    {
      tabId,
      ...(sender.documentId !== undefined && { documentId: sender.documentId }),
    },
  );
  return { accepted: stored ? batch.events.length : 0 };
}
