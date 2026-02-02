import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { FeedItem, Impression, Session, Visit } from '@neuralfeed/core/domain';
import { openDatabase, type Database } from '../storage/db';
import { indexedDbSource, REFRESH_MS } from './source';

vi.mock('../protocol', () => ({ sendMessage: vi.fn(() => Promise.resolve()) }));
const { sendMessage } = await import('../protocol');

const NOW = Date.UTC(2026, 11, 16, 12);
const DAY = '2026-12-16' as const;
let db: Database;

beforeEach(async () => {
  fakeBrowser.reset();
  await fakeBrowser.storage.local.set({ trackingSettings: { timeZone: 'UTC' } });
  db = await openDatabase(`source-${crypto.randomUUID()}`);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  db.close();
});

const item = (key: FeedItem['key'], author?: string): FeedItem => ({
  key,
  platform: 'youtube',
  format: 'short_video',
  source: 'suggested',
  topic: 'unclassified',
  firstSeenAt: NOW,
  ...(author ? { author } : {}),
});
const impression = (
  id: string,
  itemKey: FeedItem['key'],
  source: Impression['source'],
  ms: number,
): Impression => ({
  id,
  itemKey,
  sessionId: 's1',
  platform: 'youtube',
  source,
  day: DAY,
  startedAt: NOW,
  endedAt: NOW + ms,
  attendedMs: ms,
  expanded: false,
});
const session: Session = {
  id: 's1',
  platform: 'youtube',
  day: DAY,
  startedAt: NOW,
  endedAt: NOW + 600_000,
  attendedMs: 400_000,
  impressions: 2,
  fastPasses: 0,
  intention: 'learn',
};

describe('indexedDbSource', () => {
  it('asks the background to refresh before reading today', async () => {
    const source = indexedDbSource(Promise.resolve(db), () => NOW);
    const live = await source.getTodayLive();
    expect(live.day).toBe(DAY);
    expect(sendMessage).toHaveBeenCalledWith('refreshRollups', undefined);
  });

  it('awaits the rebuild before reading today, and reads stored rollups if it fails', async () => {
    const order: string[] = [];
    vi.mocked(sendMessage).mockImplementationOnce(async () => {
      await Promise.resolve();
      order.push('refresh');
    });
    const read = vi.spyOn(db, 'getAllFromIndex');
    read.mockImplementation((() => {
      order.push('read');
      return Promise.resolve([]);
    }) as never);
    const source = indexedDbSource(Promise.resolve(db), () => NOW);
    await source.getRollups({ from: DAY, to: DAY }, 'all');
    expect(order).toEqual(['refresh', 'read']);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.mocked(sendMessage).mockRejectedValueOnce(new Error('no background'));
    await expect(source.getRollups({ from: DAY, to: DAY }, 'all')).resolves.toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('reads again after a rollup rebuild, a minute while shown, and not after unsubscribing', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
    const onChange = vi.fn();
    const stop = indexedDbSource(Promise.resolve(db), () => NOW).subscribe(onChange);
    await fakeBrowser.storage.session.set({ rollupsBuiltAt: NOW });
    expect(onChange).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(REFRESH_MS);
    expect(onChange).toHaveBeenCalledTimes(2);
    stop();
    vi.advanceTimersByTime(REFRESH_MS);
    await fakeBrowser.storage.session.set({ rollupsBuiltAt: NOW + 1 });
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('gives each session its posts and chosen share', async () => {
    await Promise.all([
      db.put('sessions', session),
      db.put('impressions', impression('i1', 'youtube:a', 'suggested', 300_000)),
      db.put('impressions', impression('i2', 'youtube:b', 'followed', 100_000)),
    ]);
    const [s] = await indexedDbSource(Promise.resolve(db), () => NOW).getSessions({
      from: DAY,
      to: DAY,
    });
    expect(s).toMatchObject({ id: 's1', posts: 2, chosenShare: 0.75, intention: 'learn' });
  });

  it('ranks creators by time and counts the rest', async () => {
    await Promise.all([
      db.put('items', item('youtube:a', 'alpha')),
      db.put('items', item('youtube:b', 'beta')),
      db.put('items', item('youtube:c')),
      db.put('impressions', impression('i1', 'youtube:a', 'suggested', 300_000)),
      db.put('impressions', impression('i2', 'youtube:b', 'followed', 100_000)),
      db.put('impressions', impression('i3', 'youtube:c', 'followed', 50_000)),
    ]);
    const creators = await indexedDbSource(Promise.resolve(db), () => NOW).getCreators(
      { from: DAY, to: DAY },
      1,
    );
    expect(creators).toEqual({
      top: [{ handle: 'alpha', platform: 'youtube', ms: 300_000 }],
      others: 1,
      totalMs: 400_000,
    });
  });

  it('builds spans from visits and reads settings without a schema', async () => {
    const visit: Visit = {
      id: 'v1',
      domain: 'github.com',
      category: 'work',
      day: DAY,
      startedAt: NOW,
      endedAt: NOW + 60_000,
      segments: [{ mode: 'create', startedAt: NOW, endedAt: NOW + 60_000 }],
      source: 'browser',
    };
    await db.put('visits', visit);
    // The fake has no permissions; its typing only knows the callback form.
    vi.spyOn(fakeBrowser.permissions, 'contains').mockReturnValue(Promise.resolve(false) as never);
    const source = indexedDbSource(Promise.resolve(db), () => NOW);
    expect((await source.getSpans({ from: DAY, to: DAY })).get(DAY)).toHaveLength(1);
    const settings = await source.getSettings();
    expect(settings).toMatchObject({
      timeZone: 'UTC',
      bedtimeMinute: 1380,
      coverage: 'browser',
      firstDay: null,
    });
    expect(settings.platforms.youtube).toBe('needs-permission');
  });
});
