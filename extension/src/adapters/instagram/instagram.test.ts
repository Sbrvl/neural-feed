// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { expectStableKeys, pageAt, play } from '../test-dom';
import { instagramAdapter as instagram } from '.';
import explore from './fixtures/explore.html?raw';
import home from './fixtures/home.html?raw';
import post from './fixtures/post.html?raw';
import reels from './fixtures/reels.html?raw';

const SITE = 'https://www.instagram.com';
const PAGES = {
  home: [`${SITE}/`, home],
  reels: [`${SITE}/reels/REELNOW001/`, reels],
  explore: [`${SITE}/explore/`, explore],
  post: [`${SITE}/june.sketches/p/POSTPAGE01/`, post],
} as const;

function load(page: keyof typeof PAGES): Element[] {
  const [url, html] = PAGES[page];
  return instagram.items(pageAt(url, html));
}

describe('instagram feed adapter', () => {
  it('tracks home, Reels, Explore and posts, never messages or profiles', () => {
    const feed = (path: string) => instagram.isFeedPage(new URL(SITE + path));
    expect(
      ['/', '/reels/ABC/', '/reel/ABC/', '/explore/', '/p/ABC/', '/june/p/ABC/'].map(feed),
    ).toEqual([true, true, true, true, true, true]);
    expect(
      ['/direct/inbox/', '/june.sketches/', '/accounts/edit/', '/explore/tags/x/'].map(feed),
    ).toEqual([false, false, false, false]);
    expect(instagram.isFeedPage(new URL('https://www.tiktok.com/'))).toBe(false);
  });

  it('reads the source each surface implies', () => {
    const source = (path: string) => instagram.surfaceSource(new URL(SITE + path));
    expect(['/', '/reels/ABC/', '/explore/', '/p/ABC/'].map(source)).toEqual([
      'followed',
      'suggested',
      'suggested',
      'unknown',
    ]);
  });

  it('reads home posts: followed, suggested, sponsored, carousels, and skips loading ones', () => {
    expect(load('home').map((el) => instagram.extract(el))).toEqual([
      {
        key: 'instagram:HOMEPOST01',
        format: 'image',
        source: 'followed',
        mediaMs: undefined,
        author: 'june.sketches',
        text: 'Harbour study, quick one before the light went',
      },
      expect.objectContaining({
        key: 'instagram:HOMEPOST02',
        format: 'carousel',
        source: 'suggested',
        author: 'trail.runner.co',
      }),
      expect.objectContaining({
        key: 'instagram:HOMEREEL03',
        format: 'short_video',
        source: 'sponsored',
        author: 'synthetic.brand',
      }),
      null,
    ]);
  });

  it('finds each reel by its video and names the playing one from the URL', () => {
    const items = load('reels');
    expect(items).toHaveLength(2);
    expect(instagram.extract(items[0] as Element)).toBeNull();
    play(instagram.media?.(items[0] as Element));
    expect(items.map((el) => instagram.extract(el))).toEqual([
      {
        key: 'instagram:REELNOW001',
        format: 'short_video',
        source: 'suggested',
        mediaMs: undefined,
        author: 'kiln.notes',
        text: 'Opening the kiln after two days of waiting',
      },
      expect.objectContaining({
        key: 'instagram:REELNEXT02',
        author: 'bike.fixes',
        source: 'suggested',
      }),
    ]);
  });

  it('reads Explore tiles and ignores links without a code', () => {
    expect(load('explore').map((el) => instagram.extract(el))).toEqual([
      expect.objectContaining({
        key: 'instagram:EXPLORE001',
        format: 'image',
        source: 'suggested',
      }),
      expect.objectContaining({
        key: 'instagram:EXPLORE002',
        format: 'short_video',
        source: 'suggested',
      }),
      null,
    ]);
  });

  it('reads a post page from its URL, caption from h1 rather than comments', () => {
    const [article] = load('post') as [Element];
    expect(instagram.extract(article)).toBeNull();
    article
      .querySelector('header')
      ?.insertAdjacentHTML('beforeend', '<a href="/june.sketches/p/POSTPAGE01/">now</a>');
    expect(instagram.extract(article)).toMatchObject({
      key: 'instagram:POSTPAGE01',
      source: 'unknown',
      text: 'Harbour study, quick one before the light went',
    });
  });

  it('reports a caption expanded once its more toggle is open', () => {
    const [first] = load('home') as [Element];
    expect(instagram.isExpanded(first)).toBe(false);
    first.querySelector('[aria-expanded]')?.setAttribute('aria-expanded', 'true');
    expect(instagram.isExpanded(first)).toBe(true);
  });

  it('returns null for malformed posts rather than throwing', () => {
    const doc = pageAt(
      `${SITE}/`,
      '<main><article><a href="/p/">x</a><a>no href</a></article></main>',
    );
    const [broken] = instagram.items(doc) as [Element];
    expect(instagram.extract(broken)).toBeNull();
    expect(instagram.media?.(broken)).toBeNull();
    expect(instagram.items(pageAt(`${SITE}/`, '<p>logged out</p>'))).toEqual([]);
  });

  it('keeps keys stable across re-extraction', async () => {
    for (const [url, html] of Object.values(PAGES))
      await expectStableKeys(instagram, pageAt(url, html));
  });
});
