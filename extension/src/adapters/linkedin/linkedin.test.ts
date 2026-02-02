// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { expectStableKeys, pageAt } from '../test-dom';
import { linkedinAdapter as linkedin } from '.';
import classic from './fixtures/classic.html?raw';
import following from './fixtures/following.html?raw';
import activity from './fixtures/activity.html?raw';
import foryouFr from './fixtures/foryou-fr.html?raw';
import foryou from './fixtures/foryou.html?raw';

const SITE = 'https://www.linkedin.com';
const PAGES = {
  foryou: [`${SITE}/feed/foryou/`, foryou],
  following: [`${SITE}/feed/following/`, following],
  classic: [`${SITE}/feed/`, classic],
  activity: [`${SITE}/feed/foryou/`, activity],
  french: [`${SITE}/feed/foryou/`, foryouFr],
} as const;

function load(page: keyof typeof PAGES): Element[] {
  const [url, html] = PAGES[page];
  return linkedin.items(pageAt(url, html));
}

describe('linkedin feed adapter', () => {
  it('tracks the feed and its tabs, not single posts, profiles or messages', () => {
    const feed = (path: string) => linkedin.isFeedPage(new URL(SITE + path));
    expect(
      ['/feed/', '/feed', '/feed/foryou/', '/feed/following/', '/feed/topics/'].map(feed),
    ).toEqual([true, true, true, true, true]);
    expect(
      ['/feed/update/urn:li:activity:1/', '/in/ada/', '/messaging/', '/jobs/'].map(feed),
    ).toEqual([false, false, false, false]);
    expect(linkedin.isFeedPage(new URL('https://example.com/feed/'))).toBe(false);
  });

  it('reads the source each tab implies', () => {
    const source = (path: string) => linkedin.surfaceSource(new URL(SITE + path));
    expect(
      ['/feed/', '/feed/foryou/', '/feed/topics/', '/feed/following/', '/feed/other/'].map(source),
    ).toEqual(['suggested', 'suggested', 'suggested', 'followed', 'unknown']);
  });

  it('reads For You posts by componentkey and skips the composer and placeholders', () => {
    expect(load('foryou').map((el) => linkedin.extract(el))).toEqual([
      null,
      null,
      {
        key: 'linkedin:expandedK1aZ9fakeKeyNetwork',
        format: 'text',
        source: 'followed',
        mediaMs: undefined,
        author: 'in/ada-example',
        text: 'Shipped our first offline mode today. Three lessons from the rollout.',
      },
      expect.objectContaining({
        key: 'linkedin:expandedK2fakeKeySuggested',
        format: 'long_video',
        source: 'suggested',
        author: 'in/grace-sample',
      }),
      expect.objectContaining({
        key: 'linkedin:expandedK3fakeKeyPromoted',
        format: 'document',
        source: 'sponsored',
        author: 'company/synthetic-tools',
      }),
      expect.objectContaining({
        key: 'linkedin:expandedK4fakeKeyLabelled',
        format: 'image',
        source: 'suggested',
        author: 'showcase/example-labs',
      }),
    ]);
  });

  it('counts a short video as short once its length is known', () => {
    const items = load('foryou');
    Object.defineProperty(linkedin.media?.(items[3] as Element), 'duration', { value: 42 });
    expect(linkedin.extract(items[3] as Element)).toMatchObject({
      format: 'short_video',
      mediaMs: 42_000,
    });
  });

  it('keeps the Following tab followed, except for promoted posts', () => {
    expect(load('following').map((el) => linkedin.extract(el))).toEqual([
      expect.objectContaining({ source: 'followed', format: 'link' }),
      expect.objectContaining({ source: 'sponsored', text: undefined }),
    ]);
  });

  it('counts posts shown through network activity or offering Connect as suggested', () => {
    expect(load('activity').map((el) => linkedin.extract(el))).toEqual([
      {
        key: 'linkedin:update-card-focusActivity1',
        format: 'text',
        source: 'suggested',
        mediaMs: undefined,
        author: 'in/sam-writer',
        text: 'Why I stopped outlining my novels.',
      },
      expect.objectContaining({ source: 'suggested', author: 'company/example-robotics' }),
      expect.objectContaining({ source: 'suggested', author: 'in/lee-stranger' }),
      expect.objectContaining({ source: 'followed', author: 'in/ada-example' }),
    ]);
  });

  it('reads French labels, and gives unknown for a language the tables lack', () => {
    expect(load('french').map((el) => linkedin.extract(el))).toEqual([
      expect.objectContaining({ source: 'followed', author: 'in/ada-example' }),
      expect.objectContaining({ source: 'suggested' }),
      expect.objectContaining({ source: 'sponsored' }),
      expect.objectContaining({ source: 'suggested', author: 'in/sam-writer' }),
    ]);
    const [url, html] = PAGES.foryou;
    const japanese = linkedin.items(pageAt(url, html.replace('lang="en"', 'lang="ja"')));
    expect(japanese.map((el) => linkedin.extract(el)?.source)).toEqual([
      undefined,
      undefined,
      'unknown',
      'unknown',
      'unknown',
      'unknown',
    ]);
  });

  it('reads the older feed by activity URN', () => {
    expect(load('classic').map((el) => linkedin.extract(el)?.key)).toEqual([
      'linkedin:urn:li:activity:7000000000000000001',
    ]);
  });

  it('reports a post expanded once its more button is open', () => {
    const post = load('foryou')[2] as Element;
    expect(linkedin.isExpanded(post)).toBe(false);
    post.querySelector('[aria-expanded]')?.setAttribute('aria-expanded', 'true');
    expect(linkedin.isExpanded(post)).toBe(true);
  });

  it('returns null for malformed posts rather than throwing', () => {
    const doc = pageAt(
      `${SITE}/feed/`,
      '<div data-testid="mainFeed"><div role="listitem" componentkey="k"><a href="/in/">x</a></div></div>',
    );
    const [broken] = linkedin.items(doc) as [Element];
    expect(linkedin.extract(broken)).toBeNull();
    expect(linkedin.media?.(broken)).toBeNull();
    expect(linkedin.items(pageAt(`${SITE}/feed/`, '<main>Sign in</main>'))).toEqual([]);
  });

  it('keeps keys stable across re-extraction', async () => {
    for (const [url, html] of Object.values(PAGES))
      await expectStableKeys(linkedin, pageAt(url, html));
  });
});
