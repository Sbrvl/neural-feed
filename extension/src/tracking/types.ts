import type { PlatformAdapter } from '../adapters/types';
import type { ContentEvent, ItemKey } from '@neuralfeed/core/domain';
import type { CategoryLookup } from './domains';

/** The tracker samples attention this often; each tick goes to one focal item (D21). */
export const TICK_MS = 250;
/** Without input for this long, and with no media playing, the user is not attending. */
export const IDLE_AFTER_MS = 60_000;

export interface AttentionTrackerDeps {
  /** The platform's adapter, or null on any other site: then only page activity is reported. */
  adapter: PlatformAdapter | null;
  /** The page's document; the tracker owns every observer and listener on it. */
  document: Document;
  /** Receives events in order; the batcher sends them to the background (D28). */
  emit(event: ContentEvent): void;
  /** Wall-clock time for event timestamps: Date.now(). */
  now(): number;
  /** A monotonic clock for measuring durations: performance.now(). It pauses during sleep. */
  elapsed(): number;
  /** A fresh id for each event (crypto.randomUUID()). */
  newId(): string;
  /** Site categories, for the learn and communicate modes. */
  categories: CategoryLookup;
}

/**
 * Content-side attention tracking on one page. Every attended tick goes to exactly one mode and,
 * on feed pages, one focal item, so neither sum exceeds attended wall-clock time (D21, D33).
 * Emits `activity` with ordered mode segments, keystroke and word counts (and a text sample on
 * long-form pages) on every site. On feed pages it also emits `item` when an item first comes
 * into focus, `impression` (with source and expanded) when any focal visit ends, however short,
 * and `page` when the tab's state changes. Every event gets an id from newId().
 */
export interface AttentionTracker {
  /** Starts observing; calling it twice does nothing. */
  start(): void;
  /** Ends the current focal visit, emits it and pending activity, and removes every observer and listener. */
  stop(): void;
  /** The item receiving attended time right now, if any. */
  readonly focal: ItemKey | null;
}

export type CreateAttentionTracker = (deps: AttentionTrackerDeps) => AttentionTracker;
