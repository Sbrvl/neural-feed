// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { expectStableKeys, pageAt } from '../test-dom';
import { tiktokAdapter as tiktok } from '.';
import explore from './fixtures/explore.html?raw';
import following from './fixtures/following.html?raw';
import foryou from './fixtures/foryou.html?raw';
import video from './fixtures/video.html?raw';

const SITE = 'https://www.tiktok.com';
const PAGES = {
  foryou: [`${SITE}/foryou`, foryou],
  following: [`${SITE}/following`, following],
  explore: [`${SITE}/explore`, explore],
  video: [`${SITE}/@clay.studio/video/7400000000000000001`, video],
} as const;

function load(page: keyof typeof PAGES): { doc: Document; items: Element[] } {
  const [url, html] = PAGES[page];
  const doc = pageAt(url, html);
  return { doc, items: tiktok.items(doc) };
}

describe('tiktok feed adapter', () => {
  it('tracks For You, Following, Explore and video pages, nothing else', () => {
    const feed = (path: string) => tiktok.isFeedPage(new URL(SITE + path));
    expect(
      ['/', '/foryou', '/following', '/explore', '/@a.b/video/123', '/@a/photo/9'].map(feed),
    ).toEqual([true, true, true, true, true, true]);
    expect(['/messages', '/@a.b', '/upload', '/setting'].map(feed)).toEqual([
      false,
      false,
      false,
      false,
    ]);
    expect(tiktok.isFeedPage(new URL('https://www.example.com/foryou'))).toBe(false);
  });

  it('reads the source each surface implies', () => {
    const source = (path: string) => tiktok.surfaceSource(new URL(SITE + path));
    expect(['/', '/foryou', '/explore/', '/following', '/@a/video/1'].map(source)).toEqual([
      'suggested',
      'suggested',
      'suggested',
      'followed',
      'unknown',
    ]);
  });

  it('reads For You cards, taking the on-screen card details from the shared layer', () => {
    const { items } = load('foryou');
    expect(items.map((el) => tiktok.extract(el))).toEqual([
      {
        key: 'tiktok:7100000000000000001',
        format: 'short_video',
        source: 'suggested',
        mediaMs: undefined,
        author: '@pottery.daily',
        text: 'Trimming a bowl on the wheel #pottery',
      },
      {
        key: 'tiktok:7100000000000000002',
        format: 'short_video',
        source: 'sponsored',
        mediaMs: undefined,
        author: '@brand.synthetic',
        text: 'New running shoes are here',
      },
      null,
    ]);
  });

  it('gives a card that is not on screen no borrowed details', () => {
    const { doc, items } = load('foryou');
    doc.querySelector('[data-more-menu-item-id]')?.setAttribute('data-more-menu-item-id', '1');
    expect(tiktok.extract(items[0] as Element)).toMatchObject({
      author: undefined,
      text: undefined,
    });
  });

  it('reads the on-screen menu from the shared chrome, and a card with its own menu from itself', () => {
    const { doc, items } = load('foryou');
    doc.body.insertAdjacentHTML(
      'afterbegin',
      '<div data-more-menu-item-id="7100000000000000002"></div>',
    );
    expect(tiktok.extract(items[0] as Element)?.author).toBe('@pottery.daily');
    const card = items[1] as Element;
    card.insertAdjacentHTML(
      'beforeend',
      '<button data-more-menu-item-id="7100000000000000002"></button>',
    );
    expect(tiktok.extract(card)?.author).toBe('@brand.synthetic');
  });

  it('gives unknown for a language the label tables lack', () => {
    const [url, html] = PAGES.following;
    const doc = pageAt(url, html.replace('lang="en"', 'lang="ja"'));
    expect(tiktok.items(doc).map((el) => tiktok.extract(el)?.source)).toEqual([
      'unknown',
      'unknown',
    ]);
  });

  it('marks Following cards as followed unless they offer a Follow button', () => {
    const { items } = load('following');
    expect(items.map((el) => tiktok.extract(el)?.source)).toEqual(['followed', 'suggested']);
  });

  it('does not take a caption that says "Ad" for an ad label', () => {
    const { doc, items } = load('following');
    const caption = doc.querySelectorAll('[data-e2e="video-desc"]')[1];
    if (caption) caption.innerHTML = '<span>Ad</span>';
    expect(tiktok.extract(items[1] as Element)?.source).toBe('suggested');
  });

  it('reads Explore tiles, photo posts as carousels', () => {
    const { items } = load('explore');
    expect(items.map((el) => tiktok.extract(el))).toEqual([
      expect.objectContaining({
        key: 'tiktok:7300000000000000001',
        format: 'short_video',
        source: 'suggested',
      }),
      expect.objectContaining({
        key: 'tiktok:7300000000000000002',
        format: 'carousel',
        source: 'suggested',
      }),
      null,
    ]);
  });

  it('reads the video page from its URL, with the length once the player knows it', () => {
    const { items } = load('video');
    const [player] = items as [Element];
    Object.defineProperty(tiktok.media?.(player), 'duration', { value: 14.2 });
    expect(tiktok.extract(player)).toEqual({
      key: 'tiktok:7400000000000000001',
      format: 'short_video',
      source: 'unknown',
      mediaMs: 14_200,
      author: undefined,
      text: undefined,
    });
  });

  it('reports the caption expanded once its more toggle is open', () => {
    const { doc, items } = load('foryou');
    const card = items[0] as Element;
    expect(tiktok.isExpanded(card)).toBe(false);
    doc
      .querySelector('[data-e2e="multiline-text-content"] button')
      ?.setAttribute('aria-expanded', 'true');
    expect(tiktok.isExpanded(card)).toBe(true);
    expect(tiktok.isExpanded(items[2] as Element)).toBe(false);
  });

  it('returns null for malformed cards rather than throwing', () => {
    const doc = pageAt(
      `${SITE}/foryou`,
      '<article data-e2e="recommend-list-item-container"><div id="xgwrapper-x"></div><a href="/video/">x</a></article>',
    );
    const [card] = tiktok.items(doc) as [Element];
    expect(tiktok.extract(card)).toBeNull();
    expect(tiktok.media?.(card)).toBeNull();
  });

  it('keeps keys stable across re-extraction', async () => {
    for (const [url, html] of Object.values(PAGES))
      await expectStableKeys(tiktok, pageAt(url, html));
  });
});
