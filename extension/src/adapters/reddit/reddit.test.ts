// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { expectStableKeys, pageAt } from '../test-dom';
import { redditAdapter as reddit } from '.';
import home from './fixtures/home.html?raw';
import old from './fixtures/old.html?raw';
import search from './fixtures/search.html?raw';
import subreddit from './fixtures/subreddit.html?raw';

const SITE = 'https://www.reddit.com';
const PAGES = {
  home: [`${SITE}/`, home],
  popular: [`${SITE}/r/popular/`, home],
  subreddit: [`${SITE}/r/woodworking/`, subreddit],
  search: [`${SITE}/search/?q=maps`, search],
  old: ['https://old.reddit.com/', old],
} as const;

function load(page: keyof typeof PAGES): { doc: Document; items: Element[] } {
  const [url, html] = PAGES[page];
  const doc = pageAt(url, html);
  return { doc, items: reddit.items(doc) };
}

/** Moves a post into an open shadow root, the way some shreddit hosts render their children. */
function shadowed(doc: Document): Document {
  const host = doc.createElement('shreddit-feed-host');
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.append(...doc.querySelectorAll('article'));
  doc.querySelector('shreddit-feed')?.append(host);
  return doc;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('reddit feed adapter', () => {
  it('tracks home, popular, communities and search, not posts or profiles', () => {
    const feed = (path: string) => reddit.isFeedPage(new URL(SITE + path));
    expect(
      [
        '/',
        '/best/',
        '/new',
        '/r/popular/',
        '/r/all/',
        '/r/maps/',
        '/r/maps/top/',
        '/search/?q=a',
      ].map(feed),
    ).toEqual([true, true, true, true, true, true, true, true]);
    expect(
      ['/r/maps/comments/abc/title/', '/user/someone/', '/settings/', '/message/inbox/'].map(feed),
    ).toEqual([false, false, false, false]);
    expect(reddit.isFeedPage(new URL('https://new.reddit.example/'))).toBe(false);
  });

  it('reads the source each surface implies, communities from the join button', () => {
    const source = (path: string) => reddit.surfaceSource(new URL(SITE + path));
    expect(
      ['/', '/hot/', '/r/popular/', '/r/all/', '/search/?q=a', '/r/maps/'].map(source),
    ).toEqual(['followed', 'followed', 'suggested', 'suggested', 'searched', 'unknown']);
    document.body.innerHTML = subreddit;
    expect(source('/r/woodworking/')).toBe('followed');
  });

  it('reads home: joined posts, recommendations, ads, and skips posts still loading', () => {
    expect(load('home').items.map((el) => reddit.extract(el))).toEqual([
      {
        key: 'reddit:t3_aaa111',
        format: 'image',
        source: 'followed',
        mediaMs: undefined,
        author: 'chisel_and_coffee',
        text: 'First dovetail joint, be gentle',
      },
      expect.objectContaining({ key: 'reddit:t3_bbb222', format: 'carousel', source: 'suggested' }),
      expect.objectContaining({ key: 'reddit:t3_ccc333', format: 'link', source: 'sponsored' }),
      // No recommendation-source and no context line: home can't say who chose it.
      expect.objectContaining({ key: 'reddit:t3_ddd444', format: 'long_video', source: 'unknown' }),
      null,
      expect.objectContaining({ key: 'reddit:t3_ggg777', source: 'suggested' }),
      expect.objectContaining({ key: 'reddit:t3_hhh888', source: 'sponsored' }),
    ]);
  });

  it('marks popular as suggested and joined communities as followed', () => {
    expect(load('popular').items.map((el) => reddit.extract(el)?.source)).toEqual([
      'suggested',
      'suggested',
      'sponsored',
      'suggested',
      undefined,
      'suggested',
      'sponsored',
    ]);
    expect(load('subreddit').items.map((el) => reddit.extract(el)?.source)).toEqual(['followed']);
  });

  it('reads labels only in the page language, attributes in any', () => {
    const [url, html] = PAGES.home;
    const doc = pageAt(url, html.replace('lang="en"', 'lang="ja"'));
    expect(reddit.items(doc).map((el) => reddit.extract(el)?.source)).toEqual([
      'followed',
      'suggested',
      'sponsored',
      'unknown',
      undefined,
      'unknown',
      'unknown',
    ]);
  });

  it('reads search results by their permalink', () => {
    expect(load('search').items.map((el) => reddit.extract(el))).toEqual([
      {
        key: 'reddit:t3_fff666',
        format: 'text',
        source: 'searched',
        mediaMs: undefined,
        author: undefined,
        text: 'Old trade routes',
      },
      null,
    ]);
  });

  it('reads old.reddit.com posts from their data attributes', () => {
    expect(load('old').items.map((el) => reddit.extract(el))).toEqual([
      {
        key: 'reddit:t3_old111',
        format: 'text',
        source: 'followed',
        mediaMs: undefined,
        author: 'lamp_maker',
        text: 'A walnut lamp',
      },
      expect.objectContaining({ key: 'reddit:t3_old222', format: 'link', source: 'sponsored' }),
      expect.objectContaining({ format: 'image' }),
      expect.objectContaining({ format: 'carousel' }),
      expect.objectContaining({ format: 'long_video' }),
      expect.objectContaining({ format: 'link' }),
    ]);
    expect(reddit.isFeedPage(new URL('https://old.reddit.com/r/maps/'))).toBe(true);
  });

  it('finds posts and the player video inside open shadow roots', () => {
    const { doc } = load('home');
    const items = reddit.items(shadowed(doc));
    expect(items.map((el) => reddit.extract(el)?.key)).toEqual([
      'reddit:t3_aaa111',
      'reddit:t3_bbb222',
      'reddit:t3_ccc333',
      'reddit:t3_ddd444',
      undefined,
      'reddit:t3_ggg777',
      'reddit:t3_hhh888',
    ]);
    const post = items[3] as Element;
    const player = post.querySelector('shreddit-player')?.attachShadow({ mode: 'open' });
    player?.append(doc.createElement('video'));
    const video = reddit.media?.(post);
    expect(video?.localName).toBe('video');
    Object.defineProperty(video, 'duration', { value: 25 });
    expect(reddit.extract(post)).toMatchObject({ format: 'short_video', mediaMs: 25_000 });
  });

  it('reports a post expanded once a more toggle is open', () => {
    const post = load('home').items[0] as Element;
    expect(reddit.isExpanded(post)).toBe(false);
    post.insertAdjacentHTML('beforeend', '<button aria-expanded="true">Read more</button>');
    expect(reddit.isExpanded(post)).toBe(true);
  });

  it('returns null for malformed posts rather than throwing', () => {
    const doc = pageAt(
      `${SITE}/`,
      '<shreddit-post id="t2_user" permalink="/r/x/"></shreddit-post>',
    );
    const [broken] = reddit.items(doc) as [Element];
    expect(reddit.extract(broken)).toBeNull();
    expect(reddit.media?.(broken)).toBeNull();
  });

  it('keeps keys stable across re-extraction', async () => {
    for (const [url, html] of Object.values(PAGES))
      await expectStableKeys(reddit, pageAt(url, html));
  });
});
