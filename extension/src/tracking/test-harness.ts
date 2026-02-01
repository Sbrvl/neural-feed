import { vi } from 'vitest';
import type { PlatformAdapter } from '../adapters/types';
import type { ContentEvent, Mode } from '@neuralfeed/core/domain';
import { createAttentionTracker } from './attention-tracker';
import { unlistedCategories, type CategoryLookup } from './domains';
import type { AttentionTracker } from './types';

/**
 * Test harness for the tracker on happy-dom: a scripted clock (Vitest fake timers, no real
 * timers), scripted layout (each element's position in the page) and scripted page state.
 */

export const START = 1_750_000_000_000;
export const VIEWPORT_WIDTH = 1_000;

/** A feed adapter over `[data-item]` elements; the feed is the home page. */
export const fakeAdapter: PlatformAdapter = {
  platform: 'youtube',
  origins: ['https://www.youtube.com/*'],
  isFeedPage: (url) => url.pathname === '/',
  surfaceSource: (url) => (url.pathname === '/' ? 'suggested' : 'unknown'),
  items: (root) => Array.from(root.querySelectorAll('[data-item]')),
  extract(el) {
    const id = el.getAttribute('data-item');
    if (id === null || id === '') return null;
    const author = el.getAttribute('data-author');
    return {
      key: `youtube:${id}`,
      format: 'short_video',
      source: 'suggested',
      text: el.textContent,
      ...(author !== null && { author }),
    };
  },
  isExpanded: (el) => el.hasAttribute('data-expanded'),
};

interface PageOptions {
  url: string;
  html?: string;
  adapter?: PlatformAdapter | null;
  categories?: CategoryLookup;
  viewportHeight?: number;
}

export interface Page {
  events: ContentEvent[];
  tracker: AttentionTracker;
  /** Advances the clock, running every timer due on the way. */
  advance(ms: number): void;
  /** Both clocks jump without any timer running, as when a throttled timer fires late. */
  jump(ms: number): void;
  /** Steps only the wall clock, as an NTP correction does. */
  stepWallClock(ms: number): void;
  /** Places an element at `top` in the page (document coordinates) with a height. */
  place(el: Element, top: number, height: number, width?: number): void;
  scrollTo(y: number): void;
  setPageHeight(height: number): void;
  setVisible(visible: boolean): void;
  setFocused(focused: boolean): void;
  navigate(url: string): void;
  /** Any input that is not typing. */
  poke(): void;
  $(selector: string): Element;
  modeTotals(): Partial<Record<Mode, number>>;
  dwellTotal(): number;
}

const setProperty = (target: object, key: string, get: () => unknown) => {
  Object.defineProperty(target, key, { configurable: true, get });
};

export function openPage(options: PageOptions): Page {
  vi.useFakeTimers({
    now: START,
    toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date', 'performance'],
  });
  let elapsedOffset = 0;
  const happyDom = (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM;
  happyDom.setURL(options.url);
  document.body.innerHTML = options.html ?? '';

  let scrollY = 0;
  let visible = true;
  let focused = true;
  let pageHeight = 10_000;
  const layout = new WeakMap<Element, { top: number; height: number; width: number }>();
  setProperty(window, 'innerHeight', () => options.viewportHeight ?? 1_000);
  setProperty(window, 'innerWidth', () => VIEWPORT_WIDTH);
  // happy-dom's own idle callback runs on real timers.
  Object.defineProperty(window, 'requestIdleCallback', {
    configurable: true,
    value: (callback: () => void) => setTimeout(callback, 0),
  });
  setProperty(window, 'scrollY', () => scrollY);
  setProperty(document, 'visibilityState', () => (visible ? 'visible' : 'hidden'));
  setProperty(document.documentElement, 'scrollHeight', () => pageHeight);
  vi.spyOn(document, 'hasFocus').mockImplementation(() => focused);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const box = layout.get(this) ?? { top: 0, height: 0, width: 0 };
    const top = box.top - scrollY;
    return {
      top,
      bottom: top + box.height,
      height: box.height,
      width: box.width,
      left: 0,
      right: box.width,
      x: 0,
      y: top,
      toJSON: () => ({}),
    };
  });

  const events: ContentEvent[] = [];
  const tracker = createAttentionTracker({
    adapter: options.adapter === undefined ? fakeAdapter : options.adapter,
    document,
    emit: (event) => events.push(event),
    now: () => Date.now(),
    elapsed: () => performance.now() + elapsedOffset,
    newId: (() => {
      let id = 0;
      return () => `id-${++id}`;
    })(),
    categories: options.categories ?? unlistedCategories,
  });

  const page: Page = {
    events,
    tracker,
    advance(ms) {
      vi.advanceTimersByTime(ms);
    },
    jump(ms) {
      vi.setSystemTime(Date.now() + ms);
      elapsedOffset += ms;
    },
    stepWallClock(ms) {
      vi.setSystemTime(Date.now() + ms);
    },
    place(el, top, height, width = VIEWPORT_WIDTH) {
      layout.set(el, { top, height, width });
    },
    scrollTo(y) {
      scrollY = y;
      document.dispatchEvent(new Event('wheel'));
      document.dispatchEvent(new Event('scroll'));
    },
    setPageHeight(height) {
      pageHeight = height;
    },
    setVisible(next) {
      visible = next;
      document.dispatchEvent(new Event('visibilitychange'));
    },
    setFocused(next) {
      focused = next;
    },
    navigate(url) {
      happyDom.setURL(url);
    },
    poke() {
      document.dispatchEvent(new Event('pointerdown'));
    },
    $(selector) {
      const el = document.querySelector(selector);
      if (el === null) throw new Error(`No ${selector} on the page`);
      return el;
    },
    modeTotals() {
      const totals: Partial<Record<Mode, number>> = {};
      for (const event of events)
        if (event.type === 'activity')
          for (const { mode, startedAt, endedAt } of event.segments)
            totals[mode] = (totals[mode] ?? 0) + endedAt - startedAt;
      return totals;
    },
    dwellTotal() {
      return events.reduce(
        (sum, event) => sum + (event.type === 'impression' ? event.attendedMs : 0),
        0,
      );
    },
  };
  return page;
}

/** Marks a video as playing (or paused). */
export function setPlaying(video: Element, playing: boolean): void {
  Object.defineProperty(video, 'paused', { configurable: true, value: !playing });
}

/** An article Readability accepts, with about `words` words. */
export function articleHtml(words: number): string {
  const sentence = 'The quick brown fox jumps over the lazy dog while reading a long essay. ';
  const perParagraph = 60;
  const paragraphs = Math.ceil(words / perParagraph);
  const body = Array.from(
    { length: paragraphs },
    () => `<p>${sentence.repeat(perParagraph / 14 + 1)}</p>`,
  ).join('');
  return `<article><h1>Secret Title</h1>${body}</article>`;
}
