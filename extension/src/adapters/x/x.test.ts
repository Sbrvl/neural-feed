// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { expectStableKeys, pageAt } from '../test-dom';
import { xAdapter as x } from '.';
import home from './fixtures/home.html?raw';
import search from './fixtures/search.html?raw';
import status from './fixtures/status.html?raw';

const SITE = 'https://x.com';
const PAGES = {
  home: [`${SITE}/home`, home],
  search: [`${SITE}/search?q=bridges`, search],
  status: [`${SITE}/river_maps/status/1800000000000000021`, status],
} as const;

function load(page: keyof typeof PAGES): { doc: Document; items: Element[] } {
  const [url, html] = PAGES[page];
  const doc = pageAt(url, html);
  return { doc, items: x.items(doc) };
}

function selectTab(doc: Document, index: number): void {
  doc.querySelectorAll('[role="tab"]').forEach((tab, i) => {
    tab.setAttribute('aria-selected', String(i === index));
  });
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('x feed adapter', () => {
  it('tracks home, search and status pages, nothing else', () => {
    const feed = (path: string) => x.isFeedPage(new URL(SITE + path));
    expect(
      ['/home', '/search?q=a', '/river_maps/status/123', '/river_maps/status/123/'].map(feed),
    ).toEqual([true, true, true, true]);
    expect(['/messages', '/river_maps', '/settings/account', '/i/bookmarks'].map(feed)).toEqual([
      false,
      false,
      false,
      false,
    ]);
    expect(x.isFeedPage(new URL('https://twitter.example/home'))).toBe(false);
  });

  it('reads the home tab from the page: For you is suggested, Following is followed', () => {
    document.documentElement.lang = 'en';
    document.body.innerHTML = home;
    const source = () => x.surfaceSource(new URL(`${SITE}/home`));
    expect(source()).toBe('suggested');
    selectTab(document, 1);
    expect(source()).toBe('followed');
    document.body.innerHTML = '';
    expect(source()).toBe('unknown');
    expect(x.surfaceSource(new URL(`${SITE}/search?q=a`))).toBe('searched');
    expect(x.surfaceSource(new URL(`${SITE}/a/status/1`))).toBe('unknown');
  });

  it('reads the tab by its link or its text, not its position', () => {
    const post =
      '<article data-testid="tweet"><a href="/a/status/1"><time>now</time></a></article>';
    const source = (lang: string, tab: string) => {
      const doc = pageAt(
        `${SITE}/home`,
        `<html lang="${lang}"><body><div data-testid="primaryColumn"><div role="tablist">${tab}</div>${post}</div></body></html>`,
      );
      return x.extract(x.items(doc)[0] as Element)?.source;
    };
    const tab = (href: string, text: string) =>
      `<a role="tab" aria-selected="false" href="/home">Other</a><a role="tab" aria-selected="true" href="${href}">${text}</a>`;
    expect(source('en', tab('/home', 'Following'))).toBe('followed');
    expect(source('en', tab('/home', 'For you'))).toBe('suggested');
    expect(source('en', tab('/i/lists/123', 'Makers'))).toBe('followed');
    expect(source('fr', tab('/home', 'Pour vous'))).toBe('suggested');
    expect(source('fr', tab('/home', 'Abonnements'))).toBe('followed');
    expect(source('ja', tab('/home', 'おすすめ'))).toBe('unknown');
    expect(source('en', tab('/home', 'Bookmarks'))).toBe('unknown');
  });

  it('reads home posts: video, ads, photos, link cards, and skips who-to-follow cells', () => {
    const { items } = load('home');
    expect(items.map((el) => x.extract(el))).toEqual([
      {
        key: 'x:1800000000000000001',
        format: 'long_video',
        source: 'suggested',
        mediaMs: undefined,
        author: '@river_maps',
        text: 'A map of every bridge on the river, hand drawn.',
      },
      {
        key: 'x:1800000000000000002',
        format: 'text',
        source: 'sponsored',
        mediaMs: undefined,
        author: '@SyntheticCloud',
        text: 'Deploy in one click.',
      },
      expect.objectContaining({
        key: 'x:1800000000000000005',
        source: 'sponsored',
        author: '@SyntheticShoes',
      }),
      expect.objectContaining({
        key: 'x:1800000000000000003',
        format: 'carousel',
        source: 'suggested',
      }),
      expect.objectContaining({
        key: 'x:1800000000000000004',
        format: 'link',
        author: '@link_poster',
        text: 'Worth reading:',
      }),
    ]);
  });

  it('marks posts on the Following tab as followed, ads still sponsored', () => {
    const { doc, items } = load('home');
    selectTab(doc, 1);
    expect(items.map((el) => x.extract(el)?.source)).toEqual([
      'followed',
      'sponsored',
      'sponsored',
      'followed',
      'followed',
    ]);
  });

  it('marks search results as searched and status pages as unknown', () => {
    expect(load('search').items.map((el) => x.extract(el))).toEqual([
      expect.objectContaining({
        key: 'x:1800000000000000011',
        format: 'image',
        source: 'searched',
      }),
    ]);
    expect(load('status').items.map((el) => x.extract(el)?.source)).toEqual(['unknown', 'unknown']);
  });

  it('reads the video length once the player knows it', () => {
    const [post] = load('home').items as [Element];
    Object.defineProperty(x.media?.(post), 'duration', { value: 600 });
    expect(x.extract(post)).toMatchObject({ format: 'long_video', mediaMs: 600_000 });
  });

  it('reports a post expanded once a more toggle is open', () => {
    const [post] = load('status').items as [Element];
    expect(x.isExpanded(post)).toBe(false);
    post.insertAdjacentHTML('beforeend', '<button aria-expanded="true">Show less</button>');
    expect(x.isExpanded(post)).toBe(true);
  });

  it('returns null for malformed posts rather than throwing', () => {
    const doc = pageAt(
      `${SITE}/home`,
      '<article data-testid="tweet"><a href="/a/status/">x</a></article>',
    );
    const [broken] = x.items(doc) as [Element];
    expect(x.extract(broken)).toBeNull();
    expect(x.media?.(broken)).toBeNull();
  });

  it('keeps keys stable across re-extraction', async () => {
    for (const [url, html] of Object.values(PAGES)) await expectStableKeys(x, pageAt(url, html));
  });
});
