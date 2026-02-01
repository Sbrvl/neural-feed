import type { PlatformAdapter } from '../adapters/types';
import type { ItemKey, PageEvent, Source } from '@neuralfeed/core/domain';
import {
  isDomainName,
  LONGFORM_MIN_WORDS,
  MAX_EVENT_SEGMENTS,
  MAX_TEXT_CHARS,
} from '@neuralfeed/core/constants';
import { createActivityMonitor, watchedVideoInView, type ActivityMonitor } from './activity';
import { createItemIndex, pickFocal, type ItemIndex } from './focal';
import { createModeLedger, decideMode } from './modes';
import { createScrollPace, measureReading, type ReadingMeasure } from './reading';
import { sensitiveFromPage, type SensitiveCategory } from './sensitive';
import {
  IDLE_AFTER_MS,
  TICK_MS,
  type AttentionTracker,
  type AttentionTrackerDeps,
  type CreateAttentionTracker,
} from './types';

/** Mode time is reported this often while the page stays visible. */
export const ACTIVITY_EVERY_MS = 5_000;
/** A tick never credits more than this, so a throttled or frozen timer can't invent time. */
export const MAX_TICK_CREDIT_MS = 1_000;
/** The main content is measured once the page has been attended this long. */
export const MEASURE_AFTER_MS = 3_000;
/** Generic pages whose height grows this many times while scrolled to the end are feeds. */
export const INFINITE_SCROLL_GROWTHS = 3;

interface FocalVisit {
  id: string;
  key: ItemKey;
  el: Element;
  source: Source;
  startedAt: number;
  endedAt: number;
  dwellMs: number;
  expanded: boolean;
}

interface PageState {
  href: string;
  attendedMs: number;
  reading: ReadingMeasure | null;
  measureScheduled: boolean;
  /** A sensitive category the page declared about itself, once seen. */
  sensitive: SensitiveCategory | null;
  sampleSent: boolean;
  scrollHeight: number;
  growths: number;
}

const newPage = (href: string, scrollHeight: number): PageState => ({
  href,
  attendedMs: 0,
  reading: null,
  measureScheduled: false,
  sensitive: null,
  sampleSent: false,
  scrollHeight,
  growths: 0,
});

/**
 * Samples the page every TICK_MS. An attended tick goes to one mode and, on feed pages, to the
 * focal item, so neither total can exceed attended wall-clock time (D21, D33). Durations come
 * from the monotonic clock; timestamps from the wall clock, never earlier than the last one used.
 */
export const createAttentionTracker: CreateAttentionTracker = (deps) => new Tracker(deps);

class Tracker implements AttentionTracker {
  private readonly doc: Document;
  private readonly view: Window;
  private readonly adapter: PlatformAdapter | null;
  private readonly domain: string | null;
  private readonly ledger = createModeLedger();
  private readonly pace = createScrollPace();
  private readonly seen = new Set<ItemKey>();
  private readonly expandedKeys = new Set<ItemKey>();
  private activity: ActivityMonitor | null = null;
  private index: ItemIndex | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;
  private page: PageState;
  private visit: FocalVisit | null = null;
  private lastElapsed = 0;
  /** End of the last credited interval: credited intervals never overlap. */
  private creditedUntil = 0;
  private lastReportAt = 0;
  private lastPageEvent: Pick<PageEvent, 'state' | 'surfaceSource'> | null = null;

  constructor(private readonly deps: AttentionTrackerDeps) {
    this.doc = deps.document;
    const view = deps.document.defaultView;
    if (view === null) throw new Error('The attention tracker needs a document with a window.');
    this.view = view;
    this.adapter = deps.adapter;
    // The host, not its registrable domain: the Public Suffix List stays out of the page and
    // ingest reduces the host to it (spec section 18).
    const host = view.location.hostname.replace(/\.$/, '');
    this.domain = isDomainName(host) ? host : null;
    this.page = newPage(view.location.href, this.doc.documentElement.scrollHeight);
  }

  get focal(): ItemKey | null {
    return this.visit?.key ?? null;
  }

  start(): void {
    if (this.activity !== null) return;
    const now = this.now();
    this.activity = createActivityMonitor(this.doc, () => this.deps.elapsed());
    if (this.adapter !== null) this.index = createItemIndex(this.adapter, this.doc);
    this.lastElapsed = this.deps.elapsed();
    this.lastReportAt = this.lastElapsed;
    this.doc.addEventListener('visibilitychange', this.onVisibility);
    this.view.addEventListener('pagehide', this.onPageHide);
    this.timer = setInterval(() => {
      this.tick();
    }, TICK_MS);
    this.reportPage(now);
  }

  stop(): void {
    if (this.activity === null) return;
    this.leavePage();
    clearInterval(this.timer);
    this.doc.removeEventListener('visibilitychange', this.onVisibility);
    this.view.removeEventListener('pagehide', this.onPageHide);
    this.activity.dispose();
    this.index?.dispose();
    this.activity = null;
    this.index = null;
  }

  private readonly onVisibility = () => {
    if (this.doc.visibilityState === 'hidden') {
      this.leavePage();
      this.emitPage({ state: 'hidden', surfaceSource: 'unknown' });
    } else {
      this.lastElapsed = this.deps.elapsed();
      this.reportPage(this.now());
    }
  };

  private readonly onPageHide = () => {
    this.leavePage();
  };

  private now(): number {
    return Math.floor(this.deps.now());
  }

  private tick(): void {
    const activity = this.activity;
    if (activity === null) return;
    const elapsed = this.deps.elapsed();
    const delta = Math.round(Math.min(Math.max(elapsed - this.lastElapsed, 0), MAX_TICK_CREDIT_MS));
    this.lastElapsed = elapsed;
    const now = this.now();

    if (this.view.location.href !== this.page.href) this.navigate();
    const viewportHeight = this.view.innerHeight;
    this.pace.sample(elapsed, this.view.scrollY);
    this.trackGrowth(viewportHeight);

    const watching = watchedVideoInView(this.doc, this.view.innerWidth, viewportHeight);
    const attended =
      this.doc.visibilityState === 'visible' &&
      this.doc.hasFocus() &&
      (elapsed - activity.lastInputAt < IDLE_AFTER_MS || watching);
    // The wall clock can step backwards; credited intervals still never overlap.
    const from = Math.max(now - delta, this.creditedUntil);

    if (attended && now > from) {
      this.creditedUntil = now;
      this.page.attendedMs += now - from;
      const feed = this.onFeed();
      if (!feed && !this.page.measureScheduled && this.page.attendedMs >= MEASURE_AFTER_MS)
        this.scheduleMeasure();
      this.ledger.add(
        decideMode({
          typing: activity.typing(elapsed),
          watching,
          feed: feed || this.page.growths >= INFINITE_SCROLL_GROWTHS,
          longText: (this.page.reading?.words ?? 0) >= LONGFORM_MIN_WORDS,
          readingPace: this.pace.reading(),
          category: this.category(),
        }),
        from,
        now,
      );
      if (feed) this.attribute(from, now, viewportHeight);
    }
    if (elapsed - this.lastReportAt >= ACTIVITY_EVERY_MS) this.reportActivity();
  }

  /** Gives the interval [from, now) to the focal item, ending the previous visit when focus moved. */
  private attribute(from: number, now: number, viewportHeight: number): void {
    const index = this.index;
    const adapter = this.adapter;
    if (index === null || adapter === null) return;
    const elements = index.elements();
    const el =
      elements[
        pickFocal(
          elements.map((e) => e.getBoundingClientRect()),
          viewportHeight,
        )
      ];
    const item = el === undefined ? null : index.extract(el);
    if (el === undefined || item === null) {
      this.endVisit();
      return;
    }
    if (this.visit?.key !== item.key || this.visit.el !== el) {
      this.endVisit();
      this.visit = {
        id: this.deps.newId(),
        key: item.key,
        el,
        source: item.source,
        startedAt: from,
        endedAt: now,
        dwellMs: 0,
        expanded: false,
      };
      if (!this.seen.has(item.key)) {
        this.seen.add(item.key);
        this.deps.emit({
          type: 'item',
          key: item.key,
          platform: adapter.platform,
          format: item.format,
          source: item.source,
          ...(item.mediaMs !== undefined && { mediaMs: Math.round(item.mediaMs) }),
          ...(item.author !== undefined && { author: item.author }),
          ...(item.text !== undefined && { text: item.text.slice(0, MAX_TEXT_CHARS) }),
          at: from,
        });
      }
    }
    const visit = this.visit;
    visit.dwellMs += now - from;
    visit.endedAt = now;
    if (!visit.expanded && !this.expandedKeys.has(visit.key) && adapter.isExpanded(el)) {
      visit.expanded = true;
      this.expandedKeys.add(visit.key);
    }
  }

  /** Reports the focal visit, however short: the background tells impressions from fast passes. */
  private endVisit(): void {
    const visit = this.visit;
    this.visit = null;
    if (visit === null) return;
    this.deps.emit({
      type: 'impression',
      id: visit.id,
      itemKey: visit.key,
      source: visit.source,
      startedAt: visit.startedAt,
      endedAt: visit.endedAt,
      attendedMs: visit.dwellMs,
      expanded: visit.expanded,
    });
  }

  /** Measures the main content when the page is idle; feed pages are never measured. */
  private scheduleMeasure(): void {
    const page = this.page;
    page.measureScheduled = true;
    const measure = () => {
      if (this.page === page && this.activity !== null) page.reading = measureReading(this.doc);
    };
    if ('requestIdleCallback' in this.view)
      this.view.requestIdleCallback(measure, { timeout: 2_000 });
    else setTimeout(measure, 0);
  }

  private onFeed(): boolean {
    return this.adapter?.isFeedPage(new URL(this.page.href)) ?? false;
  }

  private category() {
    const listed = this.domain === null ? null : this.deps.categories.category(this.domain);
    return listed ?? this.page.reading?.categoryHint ?? null;
  }

  /** Counts the page growing under a reader who scrolled to its end: a generic infinite feed. */
  private trackGrowth(viewportHeight: number): void {
    const height = this.doc.documentElement.scrollHeight;
    const nearEnd = this.view.scrollY + viewportHeight >= this.page.scrollHeight - viewportHeight;
    if (height - this.page.scrollHeight >= viewportHeight / 2 && nearEnd) this.page.growths++;
    this.page.scrollHeight = height;
  }

  /** A single-page app moved to another URL: the old page ends, the new one starts. */
  private navigate(): void {
    this.leavePage();
    this.page = newPage(this.view.location.href, this.doc.documentElement.scrollHeight);
    this.reportPage(this.now());
  }

  private leavePage(): void {
    this.endVisit();
    this.ledger.endPage();
    this.pace.reset();
    this.reportActivity();
  }

  /** Sends settled mode segments, at most MAX_EVENT_SEGMENTS per event. */
  private reportActivity(): void {
    this.lastReportAt = this.deps.elapsed();
    let keystrokeCount = this.activity?.takeKeystrokes() ?? 0;
    for (
      let segments = this.ledger.take(MAX_EVENT_SEGMENTS);
      segments !== null;
      segments = this.ledger.take(MAX_EVENT_SEGMENTS)
    ) {
      if (this.domain === null) continue;
      const reading = this.page.reading;
      // Checked on every report: single-page apps add their JSON-LD after load.
      this.page.sensitive ??= sensitiveFromPage(this.doc, new URL(this.page.href).hostname);
      const sensitive = this.page.sensitive;
      // A sensitive page sends no text at all; its hint alone makes the background drop it.
      const textSample =
        this.page.sampleSent || sensitive !== null ? undefined : reading?.textSample;
      this.page.sampleSent ||= textSample !== undefined;
      const categoryHint = sensitive ?? reading?.categoryHint;
      this.deps.emit({
        type: 'activity',
        id: this.deps.newId(),
        domain: this.domain,
        ...(categoryHint !== undefined && { categoryHint }),
        segments,
        keystrokeCount,
        ...(reading !== null && { wordCount: reading.words }),
        ...(textSample !== undefined && { textSample }),
      });
      keystrokeCount = 0;
    }
  }

  private reportPage(now: number): void {
    const adapter = this.adapter;
    if (adapter === null) return;
    const url = new URL(this.page.href);
    this.emitPage(
      {
        state: adapter.isFeedPage(url) ? 'feed' : 'not_feed',
        surfaceSource: adapter.surfaceSource(url),
      },
      now,
    );
  }

  private emitPage(page: Pick<PageEvent, 'state' | 'surfaceSource'>, now = this.now()): void {
    if (this.adapter === null) return;
    const last = this.lastPageEvent;
    if (last?.state === page.state && last.surfaceSource === page.surfaceSource) return;
    this.lastPageEvent = page;
    this.deps.emit({ type: 'page', id: this.deps.newId(), ...page, at: now });
  }
}
