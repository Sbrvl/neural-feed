// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { hashHandle } from '@neuralfeed/core/domain';
import { expectStableKeys, pageAt } from '../test-dom';
import { youtubeAdapter as youtube } from '.';
import home from './fixtures/home.html?raw';
import mobileHome from './fixtures/mobile-home.html?raw';
import search from './fixtures/search.html?raw';
import shorts from './fixtures/shorts.html?raw';
import subscriptions from './fixtures/subscriptions.html?raw';
import watch from './fixtures/watch.html?raw';

const SITE = 'https://www.youtube.com';
const PAGES = {
  home: [`${SITE}/`, home],
  subscriptions: [`${SITE}/feed/subscriptions`, subscriptions],
  search: [`${SITE}/results?search_query=bread`, search],
  shorts: [`${SITE}/shorts/ACTIVESHRT1`, shorts],
  watch: [`${SITE}/watch?v=WATCHVIDEO1`, watch],
  mobile: ['https://m.youtube.com/', mobileHome],
} as const;

function extractAll(page: keyof typeof PAGES) {
  const [url, html] = PAGES[page];
  return youtube.items(pageAt(url, html)).map((el) => youtube.extract(el));
}

function withDuration(video: Element | null | undefined, seconds: number): void {
  if (!video) throw new Error('Fixture has no video.');
  Object.defineProperty(video, 'duration', { value: seconds, configurable: true });
}

describe('youtube feed adapter', () => {
  it('tracks home, Shorts, watch, subscriptions and search, nothing else', () => {
    const feed = (path: string) => youtube.isFeedPage(new URL(SITE + path));
    expect(
      ['/', '/shorts/abc', '/watch?v=x', '/feed/subscriptions', '/results?q=x'].map(feed),
    ).toEqual([true, true, true, true, true]);
    expect(['/feed/history', '/@someone', '/playlist?list=x', '/account'].map(feed)).toEqual([
      false,
      false,
      false,
      false,
    ]);
    expect(youtube.isFeedPage(new URL('https://music.youtube.com/'))).toBe(false);
  });

  it('reads the source each surface implies', () => {
    const source = (path: string) => youtube.surfaceSource(new URL(SITE + path));
    expect(source('/feed/subscriptions')).toBe('followed');
    expect(source('/')).toBe('suggested');
    expect(source('/shorts/abc')).toBe('suggested');
    expect(source('/results?search_query=x')).toBe('searched');
    expect(source('/watch?v=x')).toBe('unknown');
  });

  it('reads home: videos, live, Shorts and ads, and skips loading items and pages left behind', () => {
    expect(extractAll('home')).toEqual([
      {
        key: 'youtube:AAAAAAAAAA1',
        format: 'long_video',
        source: 'suggested',
        mediaMs: 725_000,
        author: '@OceanNotes',
        text: 'How tides work',
      },
      {
        key: 'youtube:LIVELIVELI2',
        format: 'live',
        source: 'suggested',
        mediaMs: undefined,
        author: '@HillRadio',
        text: 'Morning radio, live',
      },
      {
        key: `youtube:ad-${hashHandle('youtube', 'https://ads.example.test/landing?campaign=7')}`,
        format: 'long_video',
        source: 'sponsored',
        mediaMs: undefined,
        author: undefined,
        text: 'Try the synthetic planner',
      },
      {
        key: 'youtube:SHORTSHORT3',
        format: 'short_video',
        source: 'suggested',
        mediaMs: undefined,
        author: undefined,
        text: 'Folding a paper crane',
      },
      null,
    ]);
  });

  it('marks subscriptions as followed and reads hour-long badges', () => {
    const [first, second] = extractAll('subscriptions');
    expect(first).toMatchObject({
      key: 'youtube:SUBSCRIBED1',
      source: 'followed',
      mediaMs: 3_723_000,
    });
    expect(second).toMatchObject({
      key: 'youtube:SUBSCRIBED2',
      source: 'followed',
      author: '@GreenPlot',
    });
  });

  it('marks search results as searched and ads as sponsored', () => {
    expect(extractAll('search')).toEqual([
      expect.objectContaining({ source: 'sponsored', format: 'long_video' }),
      expect.objectContaining({
        key: 'youtube:SEARCHRES01',
        format: 'long_video',
        source: 'searched',
        mediaMs: 521_000,
        author: '@BreadLab',
        text: 'Sourdough starter from scratch',
      }),
      expect.objectContaining({
        key: 'youtube:SEARCHSHRT2',
        format: 'short_video',
        source: 'searched',
        mediaMs: undefined,
        author: '@QuickCrumb',
      }),
    ]);
  });

  it('reads the Shorts player, naming the active Short from the URL', () => {
    const [url, html] = PAGES.shorts;
    const doc = pageAt(url, html);
    const items = youtube.items(doc);
    withDuration(youtube.media?.(items[0] as Element), 31.5);
    expect(items.map((el) => youtube.extract(el))).toEqual([
      {
        key: 'youtube:ACTIVESHRT1',
        format: 'short_video',
        source: 'suggested',
        mediaMs: 31_500,
        author: '@PaperFolds',
        text: 'Five folds before breakfast',
      },
      expect.objectContaining({ key: 'youtube:NEXTSHORT02', author: '@TinyKitchen' }),
      expect.objectContaining({ source: 'sponsored', format: 'short_video' }),
      null,
    ]);
  });

  it('reads the watch page as one long video and ignores the sidebar', () => {
    const [url, html] = PAGES.watch;
    const doc = pageAt(url, html);
    const items = youtube.items(doc);
    expect(items).toHaveLength(1);
    const [page] = items as [Element];
    expect(youtube.extract(page)).toEqual({
      key: 'youtube:WATCHVIDEO1',
      format: 'long_video',
      source: 'unknown',
      mediaMs: undefined,
      author: '@BridgeTalks',
      text: 'A long talk about bridges',
    });
    expect(youtube.isExpanded(page)).toBe(false);
    doc.querySelector('ytd-text-inline-expander')?.setAttribute('is-expanded', '');
    expect(youtube.isExpanded(page)).toBe(true);
    page.removeAttribute('video-id');
    expect(youtube.extract(page)?.key).toBe('youtube:WATCHVIDEO1');
  });

  it('ignores sidebar ads and LIVE recommendations on the watch page, reads the player', () => {
    const [url, html] = PAGES.watch;
    const doc = pageAt(url, html);
    const [page] = youtube.items(doc) as [Element];
    expect(youtube.extract(page)).toMatchObject({ format: 'long_video', source: 'unknown' });
    doc.querySelector('#primary ytd-player')?.insertAdjacentHTML('beforeend', '<span>LIVE</span>');
    expect(youtube.extract(page)?.format).toBe('live');
    doc
      .querySelector('#primary ytd-player')
      ?.insertAdjacentHTML('beforeend', '<span>Sponsored</span>');
    expect(youtube.extract(page)?.source).toBe('unknown');
  });

  it('reads labels in the page language, and ad renderers in any language', () => {
    const lockup = (lang: string, label: string) =>
      pageAt(
        `${SITE}/`,
        `<html lang="${lang}"><body><ytd-rich-item-renderer><a href="/watch?v=LABELLED001">x</a><span>${label}</span></ytd-rich-item-renderer></body></html>`,
      );
    const source = (doc: Document) => youtube.extract(youtube.items(doc)[0] as Element)?.source;
    expect(source(lockup('fr', 'Sponsorisé'))).toBe('sponsored');
    expect(source(lockup('fr', 'Sponsored'))).toBe('suggested');
    expect(source(lockup('ja', 'スポンサー'))).toBe('suggested');
    const [url, html] = PAGES.home;
    const japanese = pageAt(url, html.replace('lang="en"', 'lang="ja"'));
    expect(youtube.items(japanese).map((el) => youtube.extract(el)?.source)).toContain('sponsored');
  });

  it('reads m.youtube.com home', () => {
    expect(youtube.isFeedPage(new URL('https://m.youtube.com/shorts/abc'))).toBe(true);
    expect(extractAll('mobile')).toEqual([
      {
        key: 'youtube:MOBILEVID01',
        format: 'long_video',
        source: 'suggested',
        mediaMs: 195_000,
        author: '@SynthCorner',
        text: 'Pocket-sized synth review',
      },
      expect.objectContaining({ source: 'sponsored' }),
    ]);
  });

  it('returns null for malformed items rather than throwing', () => {
    const doc = pageAt(
      `${SITE}/`,
      '<ytd-rich-item-renderer><a href="/watch?v=bad">x</a></ytd-rich-item-renderer>',
    );
    const [broken] = youtube.items(doc) as [Element];
    expect(youtube.extract(broken)).toBeNull();
    expect(youtube.extract(doc.createElement('ytd-ad-slot-renderer'))).toBeNull();
    expect(youtube.items(pageAt(`${SITE}/`, '<main></main>'))).toEqual([]);
    expect(youtube.media?.(broken)).toBeNull();
  });

  it('keeps keys stable across re-extraction', async () => {
    for (const [url, html] of Object.values(PAGES))
      await expectStableKeys(youtube, pageAt(url, html));
  });
});
