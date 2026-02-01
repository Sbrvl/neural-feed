// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { createIngest } from './background/ingest';
import { DEFAULT_TRACKING_SETTINGS, trackingSettings } from './background/scopes';
import type { Batch } from '@neuralfeed/core/domain';
import { openDatabase } from './storage/db';
import { createBatcher } from './tracking/batcher';
import { articleHtml, openPage, START, type Page } from './tracking/test-harness';

const SECRETS = [
  'secret',
  'Secret',
  'quick brown fox',
  'blog.example.org',
  '/watch',
  'https://',
  'v=',
  'Post about',
];

/** Runs a page through the tracker and the batcher, returning the batches it would send. */
function record(page: Page, run: (p: Page) => void): Batch[] {
  page.tracker.start();
  run(page);
  page.tracker.stop();
  vi.useRealTimers();
  const batches: Batch[] = [];
  const batcher = createBatcher({
    scope: page.events.some((e) => e.type === 'item') ? 'youtube' : 'web',
    send: (batch) => {
      batches.push(batch);
      return Promise.resolve();
    },
    now: () => START + 60_000,
    newId: () => crypto.randomUUID(),
    view: window,
  });
  for (const event of page.events) batcher.push(event);
  batcher.dispose();
  return batches;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('privacy', () => {
  it('stores no URL, path, title or text after a full pipeline run', async () => {
    fakeBrowser.reset();
    vi.spyOn(fakeBrowser.permissions, 'getAll').mockResolvedValue({
      origins: ['https://*/*', 'https://www.youtube.com/*'],
    } as never);
    await trackingSettings.setValue({ ...DEFAULT_TRACKING_SETTINGS, scope: 'browser' });
    const db = await openDatabase('privacy');
    const ingest = createIngest({
      db: Promise.resolve(db),
      classifier: { classify: () => Promise.resolve({ topic: 'technology', model: 'm1' }) },
      categories: { category: () => null },
      rollups: { touched: () => Promise.resolve() },
      attended: { addAttended: () => Promise.resolve() },
      newId: () => crypto.randomUUID(),
      now: () => START + 600_000,
      timeZone: () => 'UTC',
    });
    const sender = (url: string): Browser.runtime.MessageSender => ({
      id: fakeBrowser.runtime.id,
      tab: { id: 1, incognito: false } as Browser.tabs.Tab,
      frameId: 0,
      url,
    });

    document.title = 'Secret Title';
    const feedUrl = 'https://www.youtube.com/?v=secret-video';
    const feed = record(
      openPage({
        url: feedUrl,
        html: '<div data-item="v123" data-author="@maker">Secret Post about secret plans</div><textarea></textarea>',
      }),
      (p) => {
        p.place(p.$('[data-item]'), 0, 900);
        p.poke();
        p.advance(3_000);
        for (let i = 0; i < 25; i++)
          p.$('textarea').dispatchEvent(new KeyboardEvent('keydown', { bubbles: true }));
        p.advance(2_000);
        p.navigate('https://www.youtube.com/watch?v=secret');
        p.advance(2_000);
      },
    );
    const articleUrl = 'https://blog.example.org/secret/path?q=secret';
    const article = record(
      openPage({ url: articleUrl, adapter: null, html: articleHtml(900) }),
      (p) => {
        for (let t = 0; t < 180_000; t += 10_000) {
          p.scrollTo(t / 100);
          p.advance(10_000);
        }
      },
    );

    for (const b of feed) await ingest(b, sender(feedUrl));
    for (const b of article) await ingest(b, sender(articleUrl));

    const stores = [
      'items',
      'impressions',
      'sessions',
      'visits',
      'daily',
      'clips',
      'uploads',
    ] as const;
    const dump = JSON.stringify(await Promise.all(stores.map((store) => db.getAll(store))));
    expect(await db.count('items')).toBe(1);
    expect(await db.count('visits')).toBeGreaterThanOrEqual(2);
    for (const secret of SECRETS) expect(dump).not.toContain(secret);
    const session = JSON.stringify(await fakeBrowser.storage.session.get(null));
    for (const secret of SECRETS) expect(session).not.toContain(secret);
    db.close();
  });
});
