import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { ContentEvent, ModeSegment } from '@neuralfeed/core/domain';
import { dayStart } from '@neuralfeed/core/time';
import { openDatabase, type Database } from '../storage/db';
import { buildDailyRollups } from '@neuralfeed/core/rollup/build';
import { liveUsage } from '../focus/usage';
import { SEEN_BATCH_TTL_MS } from '../storage/repo';
import type { CategoryLookup } from '../tracking/domains';
import { bundledCategories } from './categories';
import {
  createIngest,
  IngestRejected,
  MAX_BATCH_CHARS,
  MAX_EVENT_CHARS,
  type IngestDeps,
} from './ingest';
import { createRollupScheduler } from './rollups';
import { DEFAULT_TRACKING_SETTINGS, trackingSettings } from './scopes';
import { ModelUnavailable } from './topics';

const TZ = 'UTC';
/** 2026-12-19 12:00 UTC. */
const NOW = Date.UTC(2026, 11, 19, 12);
const YOUTUBE = 'https://www.youtube.com/';

type Sender = Browser.runtime.MessageSender;
const sender = (url: string, patch: Partial<Sender> = {}): Sender => ({
  id: fakeBrowser.runtime.id,
  tab: { id: 1, incognito: false } as Browser.tabs.Tab,
  frameId: 0,
  url,
  ...patch,
});

let db: Database;
let deps: IngestDeps;
let ids = 0;
let batches = 0;

const page = (at: number, state: 'feed' | 'not_feed' = 'feed'): ContentEvent => ({
  type: 'page',
  id: `p${++ids}`,
  state,
  surfaceSource: 'suggested',
  at,
});
const item = (id: string, at: number, text = 'A secret post about chips'): ContentEvent => ({
  type: 'item',
  key: `youtube:${id}`,
  platform: 'youtube',
  format: 'short_video',
  source: 'suggested',
  author: '@maker',
  text,
  at,
});
const impression = (id: string, at: number, attendedMs: number): ContentEvent => ({
  type: 'impression',
  id: `i-${id}-${at}`,
  itemKey: `youtube:${id}`,
  source: 'suggested',
  startedAt: at,
  endedAt: at + attendedMs,
  attendedMs,
  expanded: false,
});
const seg = (mode: ModeSegment['mode'], from: number, ms: number): ModeSegment => ({
  mode,
  startedAt: from,
  endedAt: from + ms,
});
const activity = (domain: string, segments: ModeSegment[], extra: object = {}): ContentEvent => ({
  type: 'activity',
  id: `a${++ids}`,
  domain,
  segments,
  keystrokeCount: 0,
  ...extra,
});
const batch = (scope: string, events: ContentEvent[], id = `b${++batches}`) => ({
  id,
  scope,
  sentAt: NOW,
  events,
});

function grant(...origins: string[]) {
  vi.spyOn(fakeBrowser.permissions, 'getAll').mockResolvedValue({ origins } as never);
}

beforeEach(async () => {
  fakeBrowser.reset();
  grant('https://www.youtube.com/*');
  db = await openDatabase(`ingest-${Math.random()}`);
  let n = 0;
  deps = {
    db: Promise.resolve(db),
    classifier: {
      classify: vi.fn(() => Promise.resolve({ topic: 'technology' as const, model: 'm1' })),
    },
    categories: { category: () => null },
    rollups: { touched: vi.fn(() => Promise.resolve()) },
    attended: { addAttended: vi.fn(() => Promise.resolve()) },
    newId: () => `id${++n}`,
    now: () => NOW,
    timeZone: () => TZ,
  };
});

afterEach(() => {
  db.close();
});

describe('ingest pipeline', () => {
  it('stores items, impressions, fast passes, sessions and visits, and refreshes the rollups', async () => {
    const ingest = createIngest(deps);
    const t = NOW - 60_000;
    const result = await ingest(
      batch('youtube', [
        page(t),
        item('a', t),
        impression('a', t, 4_000),
        item('b', t + 4_000),
        impression('b', t + 4_000, 500),
        activity('youtube.com', [seg('scroll', t, 4_500)]),
      ]),
      sender(YOUTUBE),
    );
    expect(result).toEqual({ accepted: 6 });

    const [items, impressions, sessions, visits] = await Promise.all([
      db.getAll('items'),
      db.getAll('impressions'),
      db.getAll('sessions'),
      db.getAll('visits'),
    ]);
    expect(items.map((i) => [i.key, i.topic, i.topicModel])).toEqual([
      ['youtube:a', 'technology', 'm1'],
      ['youtube:b', 'technology', 'm1'],
    ]);
    expect(items[0]).not.toHaveProperty('text');
    expect(impressions).toEqual([
      expect.objectContaining({
        itemKey: 'youtube:a',
        source: 'suggested',
        day: '2026-12-19',
        attendedMs: 4_000,
      }),
    ]);
    expect(sessions).toEqual([
      expect.objectContaining({
        platform: 'youtube',
        day: '2026-12-19',
        impressions: 1,
        fastPasses: 1,
        attendedMs: 4_500,
        startedAt: t,
      }),
    ]);
    expect(impressions[0]?.sessionId).toBe(sessions[0]?.id);
    expect(visits).toEqual([
      expect.objectContaining({
        domain: 'youtube.com',
        category: 'other',
        segments: [seg('scroll', t, 4_500)],
      }),
    ]);
    expect(deps.rollups.touched).toHaveBeenCalledWith(['2026-12-19'], false);
  });

  it('continues a session across batches and starts a new one after a gap', async () => {
    const ingest = createIngest(deps);
    const t = NOW - 3_600_000;
    await ingest(
      batch('youtube', [page(t), activity('youtube.com', [seg('scroll', t, 10_000)])]),
      sender(YOUTUBE),
    );
    await ingest(
      batch('youtube', [activity('youtube.com', [seg('scroll', t + 60_000, 10_000)])]),
      sender(YOUTUBE),
    );
    await ingest(
      batch('youtube', [activity('youtube.com', [seg('scroll', t + 1_000_000, 5_000)])]),
      sender(YOUTUBE),
    );
    await ingest(
      batch('youtube', [
        page(t + 1_100_000, 'not_feed'),
        activity('youtube.com', [seg('watch', t + 1_100_000, 5_000)]),
      ]),
      sender(YOUTUBE),
    );
    const sessions = (await db.getAll('sessions')).sort((a, b) => a.startedAt - b.startedAt);
    expect(sessions.map((s) => s.attendedMs)).toEqual([20_000, 5_000]);
    const visits = await db.getAll('visits');
    expect(visits).toHaveLength(2);
    expect(visits.find((v) => v.startedAt === t)?.segments).toHaveLength(2);
  });

  it('splits sessions and visits at the 04:00 rollover', async () => {
    const ingest = createIngest(deps);
    const rollover = dayStart('2026-12-19', TZ);
    vi.spyOn(deps, 'now').mockReturnValue(rollover + 3_600_000);
    await ingest(
      {
        ...batch('youtube', [
          page(rollover - 5_000),
          activity('youtube.com', [seg('scroll', rollover - 5_000, 10_000)]),
        ]),
        sentAt: rollover + 6_000,
      },
      sender(YOUTUBE),
    );
    const sessions = await db.getAll('sessions');
    expect(sessions.map((s) => [s.day, s.attendedMs]).sort()).toEqual([
      ['2026-12-18', 5_000],
      ['2026-12-19', 5_000],
    ]);
    expect((await db.getAll('visits')).map((v) => v.day).sort()).toEqual([
      '2026-12-18',
      '2026-12-19',
    ]);
  });

  it('classifies a long page text sample into the visit topic and keeps no text', async () => {
    grant('https://*/*');
    await trackingSettings.setValue({ ...DEFAULT_TRACKING_SETTINGS, scope: 'browser' });
    // A listed site: text from sites on no list is never classified.
    const ingest = createIngest({ ...deps, categories: { category: () => 'longform' } });
    await ingest(
      batch('web', [
        activity('example.org', [seg('deep_read', NOW - 200_000, 150_000)], {
          wordCount: 900,
          categoryHint: 'longform',
          textSample: 'Confidential essay text',
        }),
      ]),
      sender('https://blog.example.org/private/essay'),
    );
    const [visit] = await db.getAll('visits');
    expect(visit).toMatchObject({
      domain: 'example.org',
      category: 'longform',
      topic: 'technology',
      wordBucket: 2,
    });
    expect(JSON.stringify(visit)).not.toContain('Confidential');
    expect(await db.count('sessions')).toBe(0);
  });

  it('keeps text unclassified when the classifier fails, and says so', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    deps.classifier.classify = () => Promise.reject(new Error('model missing'));
    await createIngest(deps)(batch('youtube', [item('a', NOW - 1_000)]), sender(YOUTUBE));
    expect((await db.get('items', 'youtube:a'))?.topic).toBe('unclassified');
    expect(warn).toHaveBeenCalled();
  });

  it('stores a resent batch once and skips stored impressions and items', async () => {
    const ingest = createIngest(deps);
    const events = [
      page(NOW - 10_000),
      item('a', NOW - 10_000),
      impression('a', NOW - 10_000, 2_000),
    ];
    await ingest(batch('youtube', events, 'same'), sender(YOUTUBE));
    await expect(ingest(batch('youtube', events, 'same'), sender(YOUTUBE))).resolves.toEqual({
      accepted: 0,
    });
    await ingest(batch('youtube', events), sender(YOUTUBE));
    expect(await db.count('impressions')).toBe(1);
    expect((await db.getAll('sessions'))[0]?.impressions).toBe(1);
    expect(deps.classifier.classify).toHaveBeenCalledTimes(1);
  });

  it('stores a batch delivered twice at once only once', async () => {
    const ingest = createIngest(deps);
    const t = NOW - 60_000;
    const events = [
      page(t),
      item('a', t),
      impression('a', t, 500),
      activity('youtube.com', [seg('scroll', t, 500)]),
    ];
    const results = await Promise.all([
      ingest(batch('youtube', events, 'twice'), sender(YOUTUBE)),
      ingest(batch('youtube', events, 'twice'), sender(YOUTUBE)),
    ]);
    expect(results.map((r) => r.accepted).sort()).toEqual([0, 4]);
    const [session] = await db.getAll('sessions');
    expect(session).toMatchObject({ fastPasses: 1, attendedMs: 500 });
    expect((await db.getAll('visits'))[0]?.segments).toHaveLength(1);
  });

  it('skips a batch resent after the reply was lost, and forgets ids after a day', async () => {
    const ingest = createIngest(deps);
    const t = NOW - 60_000;
    const events = [
      page(t),
      impression('a', t, 500),
      activity('youtube.com', [seg('scroll', t, 500)]),
    ];
    // The first delivery is written, but the message channel closes before the page hears back.
    await ingest(batch('youtube', events, 'lost-reply'), sender(YOUTUBE));
    await expect(ingest(batch('youtube', events, 'lost-reply'), sender(YOUTUBE))).resolves.toEqual({
      accepted: 0,
    });
    expect((await db.getAll('sessions'))[0]?.fastPasses).toBe(1);
    expect(await db.count('batches')).toBe(1);

    vi.spyOn(deps, 'now').mockReturnValue(NOW + SEEN_BATCH_TTL_MS + 1);
    await ingest(
      { ...batch('youtube', [page(NOW)]), sentAt: NOW + SEEN_BATCH_TTL_MS },
      sender(YOUTUBE),
    );
    expect(await db.getAllKeys('batches')).not.toContain('lost-reply');
  });

  it('keeps going after a rejected batch', async () => {
    const ingest = createIngest(deps);
    await expect(ingest('nonsense', sender(YOUTUBE))).rejects.toThrow();
    await expect(ingest(batch('youtube', [page(NOW - 1_000)]), sender(YOUTUBE))).resolves.toEqual({
      accepted: 1,
    });
  });

  it('drops everything while paused, and excluded or sensitive sites', async () => {
    const ingest = createIngest(deps);
    const events = () => [activity('youtube.com', [seg('scroll', NOW - 5_000, 1_000)])];
    await trackingSettings.setValue({ ...DEFAULT_TRACKING_SETTINGS, pausedUntil: NOW + 1 });
    await expect(ingest(batch('youtube', events()), sender(YOUTUBE))).resolves.toEqual({
      accepted: 0,
    });
    await trackingSettings.setValue({
      ...DEFAULT_TRACKING_SETTINGS,
      excludedDomains: ['youtube.com'],
    });
    await expect(ingest(batch('youtube', events()), sender(YOUTUBE))).resolves.toEqual({
      accepted: 0,
    });

    grant('https://*/*');
    await trackingSettings.setValue({ ...DEFAULT_TRACKING_SETTINGS, scope: 'browser' });
    const banking: CategoryLookup = { category: (d) => (d === 'bank.com' ? 'banking' : null) };
    const bankIngest = createIngest({ ...deps, categories: banking });
    await expect(
      bankIngest(
        batch('web', [activity('bank.com', [seg('other', NOW - 5_000, 1_000)])]),
        sender('https://www.bank.com/'),
      ),
    ).resolves.toEqual({ accepted: 0 });
    expect(await db.count('visits')).toBe(0);
  });

  it('classifies item text and page samples in memory, storing only the topic and model', async () => {
    grant('https://*/*', 'https://www.youtube.com/*');
    await trackingSettings.setValue({ ...DEFAULT_TRACKING_SETTINGS, scope: 'browser' });
    // A listed site: text from sites on no list is never classified.
    const ingest = createIngest({ ...deps, categories: { category: () => 'longform' } });
    const t = NOW - 60_000;
    await ingest(batch('youtube', [page(t), item('a', t, 'zebra-item-text')]), sender(YOUTUBE));
    await ingest(
      batch('web', [
        activity('example.org', [seg('deep_read', t, 1_000)], {
          textSample: 'zebra-page-sample',
          categoryHint: 'longform',
          wordCount: 900,
        }),
      ]),
      sender('https://blog.example.org/'),
    );
    expect(deps.classifier.classify).toHaveBeenCalledWith('zebra-item-text');
    expect(deps.classifier.classify).toHaveBeenCalledWith('zebra-page-sample');
    const stores = ['items', 'impressions', 'sessions', 'visits', 'daily', 'batches'] as const;
    const dump = JSON.stringify(await Promise.all(stores.map((s) => db.getAll(s))));
    expect(dump).not.toContain('zebra');
    expect(await db.get('items', 'youtube:a')).toMatchObject({
      topic: 'technology',
      topicModel: 'm1',
    });
    expect((await db.getAll('visits'))[0]).toMatchObject({
      domain: 'example.org',
      topic: 'technology',
    });
  });

  it('rebuilds each touched day from all its raw records, so a resent or later batch never double counts', async () => {
    const rollups = createRollupScheduler({
      db: Promise.resolve(db),
      settings: () => Promise.resolve({ timeZone: TZ, bedtimeMinute: 22 * 60 }),
      now: () => NOW,
    });
    const ingest = createIngest({ ...deps, rollups });
    const t = NOW - 60_000;
    const first = batch('youtube', [page(t), item('a', t), impression('a', t, 4_000)]);
    await ingest(first, sender(YOUTUBE));
    await ingest(first, sender(YOUTUBE));
    await ingest(
      batch('youtube', [item('b', t + 5_000), impression('b', t + 5_000, 3_000)]),
      sender(YOUTUBE),
    );
    const day = '2026-12-19';
    const [impressions, sessions, visits, items] = await Promise.all([
      db.getAllFromIndex('impressions', 'byDay', day),
      db.getAllFromIndex('sessions', 'byDay', day),
      db.getAllFromIndex('visits', 'byDay', day),
      db.getAll('items'),
    ]);
    const expected = buildDailyRollups(
      day,
      { impressions, sessions, visits, items: new Map(items.map((i) => [i.key, i])) },
      { timeZone: TZ, bedtimeMinute: 22 * 60 },
    );
    expect(await rollups.read(day)).toEqual(expected);
    expect(expected.find((r) => r.scope === 'youtube')?.itemsSeen).toBe(2);
  });

  it('feeds attended time per domain and feed day to the daily limits, once per batch', async () => {
    const ingest = createIngest({ ...deps, attended: liveUsage });
    // 03:59:00 to 04:01:00 local (UTC): one minute on each side of the 04:00 rollover.
    const dawn = Date.UTC(2026, 11, 19, 3, 59);
    const sent = batch('youtube', [activity('youtube.com', [seg('scroll', dawn, 120_000)])]);
    await ingest({ ...sent, sentAt: dawn + 120_000 }, sender(YOUTUBE));
    await ingest({ ...sent, sentAt: dawn + 120_000 }, sender(YOUTUBE));
    expect(await liveUsage.attendedMinutesToday('youtube.com', NOW, TZ)).toBe(1);
    await ingest(
      batch('youtube', [activity('youtube.com', [seg('scroll', NOW - 180_000, 120_000)])]),
      sender(YOUTUBE),
    );
    expect(await liveUsage.attendedMinutesToday('youtube.com', NOW, TZ)).toBe(3);
  });

  it('adds the time exactly once when the live-usage write failed and the batch is resent', async () => {
    const addAttended = vi
      .fn<typeof liveUsage.addAttended>()
      .mockRejectedValueOnce(new Error('session storage quota'))
      .mockImplementation((id, spans) => liveUsage.addAttended(id, spans));
    const ingest = createIngest({ ...deps, attended: { addAttended } });
    const sent = batch('youtube', [
      activity('youtube.com', [seg('scroll', NOW - 300_000, 120_000)]),
    ]);
    await expect(ingest(sent, sender(YOUTUBE))).rejects.toThrow('quota');
    await expect(ingest(sent, sender(YOUTUBE))).resolves.toEqual({ accepted: 0 });
    await ingest(sent, sender(YOUTUBE));
    expect(await liveUsage.attendedMinutesToday('youtube.com', NOW, TZ)).toBe(2);
    expect(await db.count('visits')).toBe(1);
  });
  it("classifies a batch's items concurrently, and leaves them unclassified while the model is unavailable", async () => {
    const pending: (() => void)[] = [];
    const classify = vi.fn(
      () =>
        new Promise<{ topic: 'technology'; model: string }>((resolve) =>
          pending.push(() => {
            resolve({ topic: 'technology', model: 'm1' });
          }),
        ),
    );
    const t = NOW - 60_000;
    const run = createIngest({ ...deps, classifier: { classify } })(
      batch('youtube', [page(t), item('a', t), item('b', t), item('c', t)]),
      sender(YOUTUBE),
    );
    await vi.waitFor(() => {
      expect(classify).toHaveBeenCalledTimes(3);
    });
    for (const resolve of pending) resolve();
    await run;
    const unavailable = vi.fn(() => Promise.reject(new ModelUnavailable('loading')));
    const warn = vi.spyOn(console, 'warn');
    await createIngest({ ...deps, classifier: { classify: unavailable } })(
      batch('youtube', [item('d', t)]),
      sender(YOUTUBE),
    );
    expect(await db.get('items', 'youtube:d')).toMatchObject({ topic: 'unclassified' });
    expect(warn).not.toHaveBeenCalled();
  });

  it('rebuilds both days a batch crossing 04:00 touched, in the zone the settings record', async () => {
    // Paris is UTC+1 in December: 02:59-03:01 UTC is 03:59-04:01 local.
    await trackingSettings.setValue({ ...DEFAULT_TRACKING_SETTINGS, timeZone: 'Europe/Paris' });
    const dawn = Date.UTC(2026, 11, 19, 2, 59);
    const rollups = createRollupScheduler({
      db: Promise.resolve(db),
      settings: () => Promise.resolve({ timeZone: 'Europe/Paris', bedtimeMinute: 23 * 60 }),
      now: () => NOW,
    });
    const touched = vi.spyOn(rollups, 'touched');
    await createIngest({ ...deps, rollups })(
      {
        ...batch('youtube', [activity('youtube.com', [seg('scroll', dawn, 120_000)])]),
        final: true,
      },
      sender(YOUTUBE),
    );
    expect(touched).toHaveBeenCalledWith(['2026-12-18', '2026-12-19'], true);
    expect(await rollups.read('2026-12-18')).toEqual([
      expect.objectContaining({ day: '2026-12-18', scope: 'youtube' }),
    ]);
    expect(await rollups.read('2026-12-19')).toEqual([
      expect.objectContaining({ day: '2026-12-19', scope: 'youtube' }),
    ]);
  });

  it('never stores unlisted sensitive sites, and stores an unlisted blog without a topic', async () => {
    grant('https://*/*');
    await trackingSettings.setValue({ ...DEFAULT_TRACKING_SETTINGS, scope: 'browser' });
    const ingest = createIngest({ ...deps, categories: bundledCategories });
    const visit = (domain: string, extra: object = {}) =>
      batch('web', [activity(domain, [seg('deep_read', NOW - 5_000, 1_000)], extra)]);
    // The content script saw BankOrCreditUnion JSON-LD and sent only the hint.
    await ingest(
      visit('lakeside-savings.org', { categoryHint: 'banking' }),
      sender('https://www.lakeside-savings.org/'),
    );
    await ingest(visit('example-hospital.org'), sender('https://mychart.example-hospital.org/'));
    expect(await db.count('visits')).toBe(0);
    await ingest(
      visit('quiet-blog.org', {
        categoryHint: 'longform',
        wordCount: 900,
        textSample: 'zebra blog text',
      }),
      sender('https://www.quiet-blog.org/'),
    );
    expect(deps.classifier.classify).not.toHaveBeenCalled();
    const [stored] = await db.getAll('visits');
    expect(stored).toMatchObject({ domain: 'quiet-blog.org', category: 'longform' });
    expect(stored).not.toHaveProperty('topic');
  });

  it('never stores a banking site the bundled lists name, and stores other web visits', async () => {
    grant('https://*/*');
    await trackingSettings.setValue({ ...DEFAULT_TRACKING_SETTINGS, scope: 'browser' });
    const ingest = createIngest({ ...deps, categories: bundledCategories });
    const web = (domain: string) =>
      batch('web', [
        activity(domain, [seg('other', NOW - 5_000, 1_000)], { categoryHint: 'longform' }),
      ]);
    await expect(ingest(web('chase.com'), sender('https://www.chase.com/'))).resolves.toEqual({
      accepted: 0,
    });
    expect(await db.count('visits')).toBe(0);
    await ingest(web('example.org'), sender('https://blog.example.org/'));
    expect((await db.getAll('visits')).map((v) => [v.domain, v.category])).toEqual([
      ['example.org', 'longform'],
    ]);
  });

  it('rejects forged scopes, ungranted platforms, oversized batches and foreign senders', async () => {
    const ingest = createIngest(deps);
    const ok = () => batch('youtube', [page(NOW - 1_000)]);
    await expect(ingest(ok(), sender('https://www.reddit.com/'))).rejects.toThrow(IngestRejected);
    await expect(
      ingest(batch('reddit', [page(NOW - 1_000)]), sender('https://www.reddit.com/')),
    ).rejects.toThrow(/not in the tracking scopes/);
    await expect(
      ingest(
        batch('web', [activity('example.com', [seg('other', NOW - 5_000, 1_000)])]),
        sender('https://example.com/'),
      ),
    ).rejects.toThrow(IngestRejected);
    const huge = batch('youtube', [page(NOW - 1_000)]);
    await expect(
      ingest({ ...huge, padding: 'x'.repeat(MAX_BATCH_CHARS) }, sender(YOUTUBE)),
    ).rejects.toThrow(/too large/);
    await expect(ingest(ok(), sender(YOUTUBE, { frameId: 3 }))).rejects.toThrow(/top-frame/);
    await expect(ingest(ok(), sender(YOUTUBE, { id: 'another-extension' }))).rejects.toThrow(
      /top-frame/,
    );
    await expect(
      ingest(ok(), sender(YOUTUBE, { tab: { id: 1, incognito: true } as Browser.tabs.Tab })),
    ).rejects.toThrow(/Incognito/);
    expect(await db.count('sessions')).toBe(0);
  });

  it('drops an oversize or malformed event but stores the rest of the batch', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const ingest = createIngest(deps);
    const oversize = { ...page(NOW - 2_000), padding: 'x'.repeat(MAX_EVENT_CHARS) };
    const malformed = { ...page(NOW - 3_000), id: '' };
    await expect(
      ingest(batch('youtube', [page(NOW - 1_000), oversize, malformed]), sender(YOUTUBE)),
    ).resolves.toEqual({ accepted: 1 });
    expect(warn).toHaveBeenCalledOnce();
  });

  it('acknowledges a batch whose events are all malformed, so it is not resent', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const ingest = createIngest(deps);
    const bad = { ...page(NOW - 1_000), id: '' };
    await expect(ingest(batch('youtube', [bad, bad]), sender(YOUTUBE))).resolves.toEqual({
      accepted: 0,
    });
    expect(await db.count('sessions')).toBe(0);
  });
});
