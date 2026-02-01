// @vitest-environment happy-dom
import * as fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContentEventSchema, MIN_IMPRESSION_MS, type ContentEvent } from '@neuralfeed/core/domain';
import { ACTIVITY_EVERY_MS, MAX_TICK_CREDIT_MS, MEASURE_AFTER_MS } from './attention-tracker';
import { TYPING_MIN_KEYSTROKES } from './activity';
import type { CategoryLookup } from './domains';
import { DEEP_READ_AFTER_MS, LEARN_AFTER_MS } from './modes';
import { articleHtml, openPage, setPlaying, START, type Page } from './test-harness';
import { IDLE_AFTER_MS, TICK_MS } from './types';

const FEED =
  '<div data-item="a">Post A</div><div data-item="b">Post B</div><div data-item="c">Post C</div>';

let page: Page | undefined;

afterEach(() => {
  page?.tracker.stop();
  page = undefined;
  vi.useRealTimers();
});

function feed(): Page {
  page = openPage({ url: 'https://www.youtube.com/', html: FEED });
  page.place(page.$('[data-item="a"]'), 0, 800);
  page.place(page.$('[data-item="b"]'), 800, 800);
  page.place(page.$('[data-item="c"]'), 1_600, 800);
  page.tracker.start();
  page.poke();
  return page;
}

const ofType = <T extends ContentEvent['type']>(events: ContentEvent[], type: T) =>
  events.filter((event): event is Extract<ContentEvent, { type: T }> => event.type === type);

const listed = (category: ReturnType<CategoryLookup['category']>): CategoryLookup => ({
  category: () => category,
});

describe('attention tracker on a feed', () => {
  it('reports the page, the focal item and its impression', () => {
    const p = feed();
    p.advance(2_000);
    p.scrollTo(800);
    p.advance(2_000);

    expect(ofType(p.events, 'page')).toEqual([
      { type: 'page', id: 'id-1', state: 'feed', surfaceSource: 'suggested', at: START },
    ]);
    expect(ofType(p.events, 'item').map((e) => e.key)).toEqual(['youtube:a', 'youtube:b']);
    expect(ofType(p.events, 'item')[0]).toMatchObject({ text: 'Post A', source: 'suggested' });
    const [first] = ofType(p.events, 'impression');
    expect(first).toEqual({
      type: 'impression',
      id: 'id-2',
      itemKey: 'youtube:a',
      source: 'suggested',
      startedAt: START,
      endedAt: START + 2_000,
      attendedMs: 2_000,
      expanded: false,
    });
    expect(p.tracker.focal).toBe('youtube:b');
    for (const event of p.events) expect(ContentEventSchema.safeParse(event).success).toBe(true);
  });

  it('reports visits shorter than an impression too, as fast passes', () => {
    const p = feed();
    p.advance(MIN_IMPRESSION_MS - TICK_MS);
    p.scrollTo(800);
    p.advance(TICK_MS);
    expect(ofType(p.events, 'impression').map((e) => e.attendedMs)).toEqual([
      MIN_IMPRESSION_MS - TICK_MS,
    ]);
    expect(ofType(p.events, 'item')).toHaveLength(2);
  });

  it('gives each tick to one item even when several are on screen', () => {
    const p = feed();
    p.scrollTo(400); // a and b are each half on screen; b fills more of the central band
    p.advance(3_000);
    expect(p.tracker.focal).toBe('youtube:b');
  });

  it('counts an item taller than the viewport while it covers half of it', () => {
    page = openPage({ url: 'https://www.youtube.com/', html: FEED });
    const p = page;
    p.place(p.$('[data-item="a"]'), 0, 3_000);
    p.place(p.$('[data-item="b"]'), 3_000, 500);
    p.tracker.start();
    p.poke();
    p.scrollTo(1_500);
    p.advance(1_000);
    expect(p.tracker.focal).toBe('youtube:a');
  });

  it('credits nothing while the window is blurred or the user idle', () => {
    const p = feed();
    p.setFocused(false);
    p.advance(10_000);
    expect(p.dwellTotal()).toBe(0);
    expect(p.modeTotals()).toEqual({});

    // The last input was at the start: attention lapses IDLE_AFTER_MS after it.
    p.setFocused(true);
    p.advance(IDLE_AFTER_MS + 10_000);
    p.tracker.stop();
    // The tick at 10 s ran while still blurred.
    expect(p.dwellTotal()).toBe(IDLE_AFTER_MS - 10_000 - TICK_MS);
  });

  it('keeps attending while a video plays without input', () => {
    page = openPage({
      url: 'https://www.youtube.com/',
      html: '<div data-item="a"><video></video></div>',
    });
    const p = page;
    p.place(p.$('[data-item="a"]'), 0, 900);
    p.place(p.$('video'), 0, 900);
    setPlaying(p.$('video'), true);
    p.tracker.start();
    p.advance(IDLE_AFTER_MS * 2);
    p.tracker.stop();
    expect(p.modeTotals()).toEqual({ watch: IDLE_AFTER_MS * 2 });
    expect(p.dwellTotal()).toBe(IDLE_AFTER_MS * 2);
  });

  it.each([
    ['muted', '<video muted></video>', 900, 1_000],
    ['looping', '<video loop></video>', 900, 1_000],
    ['small', '<video></video>', 200, 300],
  ])('lets idle lapse under a %s video', (_, video, height, width) => {
    page = openPage({ url: 'https://www.youtube.com/', html: `<div data-item="a">${video}</div>` });
    const p = page;
    p.place(p.$('[data-item="a"]'), 0, 900);
    p.place(p.$('video'), 0, height, width);
    setPlaying(p.$('video'), true);
    p.tracker.start();
    p.poke();
    p.advance(IDLE_AFTER_MS * 2);
    p.tracker.stop();
    expect(p.modeTotals()).toEqual({ scroll: IDLE_AFTER_MS - TICK_MS });
  });

  it('ends the impression and flushes activity when the tab hides', () => {
    const p = feed();
    p.advance(ACTIVITY_EVERY_MS - TICK_MS * 4);
    p.setVisible(false);
    expect(ofType(p.events, 'impression')).toHaveLength(1);
    expect(ofType(p.events, 'activity')).toHaveLength(1);
    expect(ofType(p.events, 'page').at(-1)).toMatchObject({ state: 'hidden' });

    p.advance(10_000);
    expect(p.modeTotals().scroll).toBe(ACTIVITY_EVERY_MS - TICK_MS * 4);

    p.setVisible(true);
    p.poke();
    p.advance(1_000);
    expect(ofType(p.events, 'page').at(-1)).toMatchObject({ state: 'feed' });
  });

  it('never credits more than one capped tick across a late timer', () => {
    const p = feed();
    p.jump(30_000);
    p.advance(TICK_MS);
    p.tracker.stop();
    expect(p.modeTotals().scroll).toBe(MAX_TICK_CREDIT_MS);
  });

  it('keeps segments in order when the wall clock steps back', () => {
    const p = feed();
    p.advance(2_000);
    p.stepWallClock(-10_000);
    p.advance(12_000);
    p.tracker.stop();
    const segments = ofType(p.events, 'activity').flatMap((e) => e.segments);
    segments.forEach((s, i) => {
      expect(s.endedAt).toBeGreaterThan(s.startedAt);
      if (i > 0) expect(s.startedAt).toBeGreaterThanOrEqual(segments[i - 1]?.endedAt ?? 0);
    });
    expect(p.modeTotals().scroll).toBe(4_000);
  });

  it('re-extracts a virtualised node reused for another item', () => {
    const p = feed();
    p.advance(2_000);
    const reused = p.$('[data-item="a"]');
    reused.setAttribute('data-item', 'z');
    reused.textContent = 'Post Z';
    p.advance(2_000);
    expect(ofType(p.events, 'impression').map((e) => e.itemKey)).toEqual(['youtube:a']);
    expect(p.tracker.focal).toBe('youtube:z');
    expect(ofType(p.events, 'item').map((e) => e.key)).toContain('youtube:z');
  });

  it('ignores attribute churn inside items, and finds a feed that replaced the old one', () => {
    const p = feed();
    p.advance(1_000);
    p.$('[data-item="a"]').setAttribute('data-progress', '42');
    p.advance(1_000);
    expect(ofType(p.events, 'impression')).toEqual([]);

    document.body.innerHTML = '<section><div data-item="n">New</div></section>';
    p.place(p.$('[data-item="n"]'), 0, 900);
    p.advance(1_000);
    expect(p.tracker.focal).toBe('youtube:n');
  });

  it('attributes nothing to an element the adapter cannot identify yet', () => {
    const p = feed();
    p.$('[data-item="a"]').setAttribute('data-item', '');
    p.advance(2_000);
    expect(p.tracker.focal).toBeNull();
    p.tracker.stop();
    expect(p.modeTotals().scroll).toBe(2_000);
    expect(ofType(p.events, 'item')).toEqual([]);
  });

  it('marks the visit in which "see more" was opened, once', () => {
    const p = feed();
    p.advance(1_000);
    p.$('[data-item="a"]').setAttribute('data-expanded', '');
    p.advance(1_000);
    p.scrollTo(800);
    p.advance(1_000);
    p.scrollTo(0);
    p.advance(1_000);
    p.tracker.stop();
    expect(ofType(p.events, 'impression').map((e) => [e.itemKey, e.expanded])).toEqual([
      ['youtube:a', true],
      ['youtube:b', false],
      ['youtube:a', false],
    ]);
  });

  it('starts a new page when a single-page app navigates', () => {
    const p = feed();
    p.advance(2_000);
    p.navigate('https://www.youtube.com/watch?v=secret');
    p.advance(1_000);
    expect(ofType(p.events, 'page').map((e) => e.state)).toEqual(['feed', 'not_feed']);
    expect(ofType(p.events, 'impression')).toHaveLength(1);
    expect(p.tracker.focal).toBeNull();
  });

  it('starts once and stops once', () => {
    const p = feed();
    p.tracker.start();
    p.advance(1_000);
    p.tracker.stop();
    p.tracker.stop();
    const count = p.events.length;
    p.advance(5_000);
    expect(p.events).toHaveLength(count);
    expect(p.modeTotals().scroll).toBe(1_000);
  });
});

describe('attention tracker modes', () => {
  it('counts typing as create, never reading the keys', () => {
    page = openPage({
      url: 'https://docs.example.com/edit',
      adapter: null,
      html: '<textarea></textarea><input type="password"><div contenteditable="true"><p>x</p></div>',
    });
    const p = page;
    p.tracker.start();
    const press = (el: Element) => {
      const event = new KeyboardEvent('keydown', { bubbles: true, composed: true });
      for (const field of ['key', 'code', 'keyCode', 'which', 'charCode'])
        Object.defineProperty(event, field, {
          get: () => {
            throw new Error('read a key');
          },
        });
      el.dispatchEvent(event);
    };
    for (let i = 0; i < 50; i++) press(p.$('input'));
    p.advance(2_000);
    expect(p.modeTotals().create).toBeUndefined();

    for (let i = 0; i < TYPING_MIN_KEYSTROKES - 1; i++) press(p.$('textarea'));
    press(p.$('[contenteditable] p'));
    p.advance(2_000);
    p.tracker.stop();
    const activity = ofType(p.events, 'activity');
    expect(p.modeTotals().create).toBe(2_000);
    expect(activity.reduce((sum, e) => sum + e.keystrokeCount, 0)).toBe(TYPING_MIN_KEYSTROKES);
    // The page host; ingest reduces it to the registrable domain.
    expect(activity[0]?.domain).toBe('docs.example.com');
    expect(ofType(p.events, 'page')).toEqual([]);
  });

  it('counts a long article read slowly as deep reading after two minutes', () => {
    page = openPage({
      url: 'https://blog.example.org/essay',
      adapter: null,
      html: articleHtml(900),
    });
    const p = page;
    p.tracker.start();
    for (let t = 0; t < DEEP_READ_AFTER_MS + 30_000; t += 10_000) {
      p.scrollTo(t / 100);
      p.advance(10_000);
    }
    p.tracker.stop();
    const totals = p.modeTotals();
    // The main content is measured after MEASURE_AFTER_MS; the ticks before count as other.
    expect(totals.other).toBe(MEASURE_AFTER_MS);
    expect(totals.deep_read).toBe(DEEP_READ_AFTER_MS + 30_000 - MEASURE_AFTER_MS);
    const last = ofType(p.events, 'activity').at(-1);
    expect(last?.wordCount).toBeGreaterThanOrEqual(600);
    expect(last?.categoryHint).toBe('longform');
    const samples = ofType(p.events, 'activity').filter((e) => e.textSample !== undefined);
    expect(samples).toHaveLength(1);
    expect(samples[0]?.textSample?.length).toBeLessThanOrEqual(500);
  });

  it('counts a long article left early, or skimmed, as other', () => {
    page = openPage({
      url: 'https://blog.example.org/essay',
      adapter: null,
      html: articleHtml(900),
    });
    const p = page;
    p.tracker.start();
    p.poke();
    p.advance(30_000);
    p.setVisible(false);
    expect(p.modeTotals()).toEqual({ other: 30_000 });

    p.setVisible(true);
    for (let t = 0; t < 40; t++) {
      p.scrollTo(t * 1_000);
      p.advance(1_000);
    }
    p.tracker.stop();
    expect(p.modeTotals().deep_read).toBeUndefined();
  });

  it('uses the category list for learn and communicate', () => {
    page = openPage({
      url: 'https://developer.example.com/',
      adapter: null,
      categories: listed('reference'),
    });
    page.tracker.start();
    page.poke();
    page.advance(LEARN_AFTER_MS + 5_000);
    page.tracker.stop();
    expect(page.modeTotals()).toEqual({ learn: LEARN_AFTER_MS + 5_000 });

    page = openPage({
      url: 'https://mail.example.com/',
      adapter: null,
      categories: listed('communication'),
    });
    page.tracker.start();
    page.poke();
    page.advance(5_000);
    page.tracker.stop();
    expect(page.modeTotals()).toEqual({ communicate: 5_000 });
  });

  it('counts a generic page that keeps growing under the reader as scroll', () => {
    page = openPage({ url: 'https://forum.example.com/', adapter: null });
    const p = page;
    p.setPageHeight(2_000);
    p.tracker.start();
    for (let i = 1; i <= 4; i++) {
      p.scrollTo(i * 1_000);
      p.setPageHeight(2_000 + i * 1_000);
      p.advance(1_000);
    }
    p.advance(5_000);
    p.tracker.stop();
    expect(p.modeTotals().scroll).toBeGreaterThan(0);
  });

  it('never measures feed pages, and drops a measurement for a page already left', () => {
    const p = feed();
    p.advance(MEASURE_AFTER_MS * 3);
    p.tracker.stop();
    expect(ofType(p.events, 'activity').every((e) => e.wordCount === undefined)).toBe(true);

    page = openPage({ url: 'https://blog.example.org/a', adapter: null, html: articleHtml(900) });
    let idle: (() => void) | undefined;
    Object.defineProperty(window, 'requestIdleCallback', {
      configurable: true,
      value: (callback: () => void) => (idle = callback),
    });
    page.tracker.start();
    page.poke();
    page.advance(MEASURE_AFTER_MS);
    page.navigate('https://blog.example.org/b');
    page.advance(TICK_MS);
    idle?.();
    page.advance(TICK_MS);
    page.tracker.stop();
    expect(idle).toBeDefined();
    expect(ofType(page.events, 'activity').every((e) => e.wordCount === undefined)).toBe(true);
  });

  it('sends a sensitive page only as its category hint, never its text', () => {
    page = openPage({
      url: 'https://www.lakeside.example/clinic',
      adapter: null,
      html:
        '<script type="application/ld+json">{"@type":"MedicalClinic"}</script>' + articleHtml(900),
    });
    page.tracker.start();
    page.poke();
    page.advance(DEEP_READ_AFTER_MS);
    page.tracker.stop();
    const reports = ofType(page.events, 'activity');
    expect(reports.length).toBeGreaterThan(0);
    expect(reports.every((e) => e.categoryHint === 'health' && e.textSample === undefined)).toBe(
      true,
    );
  });

  it('does not take a page scrolling itself for input', () => {
    page = openPage({ url: 'https://news.example.com/', adapter: null });
    page.tracker.start();
    for (let i = 0; i < 10; i++) {
      document.dispatchEvent(new Event('scroll'));
      page.advance(10_000);
    }
    page.tracker.stop();
    expect(page.modeTotals()).toEqual({});
  });

  it('reports nothing for hosts without a registrable domain', () => {
    page = openPage({ url: 'https://192.168.1.1/', adapter: null });
    page.tracker.start();
    page.poke();
    page.advance(10_000);
    page.tracker.stop();
    expect(page.events).toEqual([]);
  });
});

describe('focal invariant', () => {
  type Step =
    | { kind: 'advance'; ms: number }
    | { kind: 'scroll'; y: number }
    | { kind: 'focus'; on: boolean }
    | { kind: 'visible'; on: boolean }
    | { kind: 'poke' }
    | { kind: 'jump'; ms: number };

  const step: fc.Arbitrary<Step> = fc.oneof(
    fc.record({ kind: fc.constant('advance' as const), ms: fc.integer({ min: 1, max: 20_000 }) }),
    fc.record({ kind: fc.constant('scroll' as const), y: fc.integer({ min: 0, max: 6_000 }) }),
    fc.record({ kind: fc.constant('focus' as const), on: fc.boolean() }),
    fc.record({ kind: fc.constant('visible' as const), on: fc.boolean() }),
    fc.record({ kind: fc.constant('poke' as const) }),
    fc.record({ kind: fc.constant('jump' as const), ms: fc.integer({ min: 1, max: 120_000 }) }),
  );

  it('never gives items more time than was attended, nor attended more than wall time', () => {
    // A synchronous property: fc.assert throws on the first counterexample.
    void fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 50, max: 2_500 }), { minLength: 1, maxLength: 8 }),
        fc.array(step, { maxLength: 40 }),
        (heights, steps) => {
          const html = heights.map((_, i) => `<div data-item="i${i}">Item ${i}</div>`).join('');
          const p = openPage({ url: 'https://www.youtube.com/', html });
          let top = 0;
          heights.forEach((height, i) => {
            p.place(p.$(`[data-item="i${i}"]`), top, height);
            top += height;
          });
          p.tracker.start();
          for (const s of steps) {
            if (s.kind === 'advance') p.advance(s.ms);
            else if (s.kind === 'scroll') p.scrollTo(s.y);
            else if (s.kind === 'focus') p.setFocused(s.on);
            else if (s.kind === 'visible') p.setVisible(s.on);
            else if (s.kind === 'poke') p.poke();
            else p.jump(s.ms);
          }
          p.tracker.stop();
          const wall = Date.now() - START;
          vi.useRealTimers();
          const attended = Object.values(p.modeTotals()).reduce((sum, ms) => sum + ms, 0);
          expect(p.dwellTotal()).toBeLessThanOrEqual(attended);
          for (const event of p.events)
            expect(ContentEventSchema.safeParse(event).success).toBe(true);
          expect(attended).toBeLessThanOrEqual(Math.max(wall, 0) + 1);
        },
      ),
      { numRuns: 60 },
    );
  });
});
