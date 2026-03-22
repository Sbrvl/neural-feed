import type { PlatformAdapter } from '../adapters/types';
import type { ContentEvent, ItemKey } from '../core/domain';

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
  /** Milliseconds since the epoch, monotonic within a page (performance.timeOrigin + performance.now()). */
  now(): number;
  /** A fresh id for each impression. */
  newId(): string;
}

/**
 * Content-side attention tracking on one page. Every attended tick goes to exactly one mode and,
 * on feed pages, one focal item, so neither sum exceeds attended wall-clock time (D21, D33).
 * Emits `activity` with mode time, keystroke counts and word counts on every site; on feed
 * pages also `item` when an item first comes into focus, `impression` when a focal visit of at
 * least MIN_IMPRESSION_MS ends, `expand` when its item opens, and `page` when the tab's state
 * changes.
 */
export interface AttentionTracker {
  /** Starts observing; calling it twice does nothing. */
  start(): void;
  /** Ends the current impression, emits it if long enough, and removes every observer and listener. */
  stop(): void;
  /** The item receiving attended time right now, if any. */
  readonly focal: ItemKey | null;
}

export type CreateAttentionTracker = (deps: AttentionTrackerDeps) => AttentionTracker;
