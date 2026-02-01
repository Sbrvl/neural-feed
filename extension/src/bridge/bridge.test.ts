import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { Category, Visit } from '@neuralfeed/core/domain';
import { dayKey } from '@neuralfeed/core/time';
import { createRollupScheduler, type RollupScheduler } from '../background/rollups';
import { saveTrackingSettings, trackingSettings } from '../background/scopes';
import { rulesItem, switchesItem } from '../focus/store';
import { loadNudgeSettings } from '../nudges/store';
import { openDatabase, type Database } from '../storage/db';
import {
  attemptsItem,
  BRIDGE_ALARM,
  createDesktopBridge,
  desktopConnected,
  desktopLastSyncAt,
  PUSH_DEBOUNCE_MS,
  RETRY_BASE_MS,
  SESSION_INTERVAL_MS,
  SYNC_INTERVAL_MS,
  type DesktopBridge,
} from './bridge';
import { configConflictItem, configSyncItem } from './config';
import { desktopWipePending } from './status';
import { FakeHost } from './fake-host';
import { MAX_PULL } from './messages';

const FIXTURE = JSON.parse(
  readFileSync(
    new URL('../../../desktop/fixtures/desktop-app-events.json', import.meta.url),
    'utf8',
  ),
) as Record<string, unknown>[];
const TZ = 'UTC';
/** An hour after the shared fixture's last event. */
const NOW = 1_766_150_422_000 + 3_600_000;
const DAY = dayKey(NOW, TZ);
const NOT_FOUND = 'Specified native messaging host not found.';

let db: Database;
let rollups: RollupScheduler;
let bridges: DesktopBridge[];

beforeEach(async () => {
  fakeBrowser.reset();
  db = await openDatabase(`bridge-${crypto.randomUUID()}`);
  rollups = createRollupScheduler({
    db: Promise.resolve(db),
    settings: () => Promise.resolve({ timeZone: TZ, bedtimeMinute: 23 * 60 }),
    now: () => NOW,
  });
  bridges = [];
});

afterEach(async () => {
  await Promise.all(bridges.map((bridge) => bridge.stop()));
  db.close();
});

interface Setup {
  hosts?: FakeHost[];
  permission?: boolean;
  /** Per connection, the lastError Chrome reports when its port closes. */
  lastError?: string;
  now?: () => number;
}

/** A bridge whose connections go to fresh fake hosts, or the given ones in turn. */
function setup({ hosts = [], permission = true, lastError, now = () => NOW }: Setup = {}) {
  const opened: FakeHost[] = [];
  const bridge = createDesktopBridge({
    db: Promise.resolve(db),
    rollups,
    connect: () => {
      // The last host given stands for the app across later sessions.
      const host = hosts[opened.length] ?? hosts.at(-1) ?? new FakeHost();
      host.closed = false;
      opened.push(host);
      return host;
    },
    lastError: () => lastError,
    hasPermission: () => Promise.resolve(permission),
    extensionVersion: '3.0.0',
    now,
    timeZone: () => Promise.resolve(TZ),
  });
  bridges.push(bridge);
  return { bridge, opened };
}

/** A host that can't be started: Chrome closes the port right after connectNative. */
function missingHost(): FakeHost {
  const host = new FakeHost();
  host.postMessage = () => {
    queueMicrotask(() => {
      host.crash();
    });
  };
  return host;
}

describe('connecting', () => {
  it('runs a session: says hello, syncs, records it, disconnects and plans the next', async () => {
    const { bridge, opened } = setup();
    await Promise.all([bridge.start(), bridge.start()]);
    expect(opened).toHaveLength(1);
    expect(opened[0]?.requests[0]).toEqual({
      v: 1,
      type: 'hello',
      extensionVersion: '3.0.0',
      browserId: expect.stringMatching(/^[0-9a-f-]{36}$/) as string,
    });
    expect(await desktopConnected.getValue()).toBe(true);
    expect(await desktopLastSyncAt.getValue()).toBe(NOW);
    expect(opened[0]?.closed).toBe(true);
    const alarm = await fakeBrowser.alarms.get(BRIDGE_ALARM);
    expect((alarm?.scheduledTime ?? 0) - NOW).toBe(SESSION_INTERVAL_MS);
  });

  it('keeps the connection open while the dashboard holds it', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
    const host = new FakeHost();
    const { bridge, opened } = setup({ hosts: [host] });
    const release = bridge.hold();
    await vi.waitFor(async () => {
      expect(await desktopLastSyncAt.getValue()).toBe(NOW);
    });
    expect(host.closed).toBe(false);
    const pulls = () => host.requests.filter((r) => r.type === 'pull').length;
    const before = pulls();
    await vi.advanceTimersByTimeAsync(SYNC_INTERVAL_MS);
    await vi.waitFor(() => {
      expect(pulls()).toBeGreaterThan(before);
    });
    release();
    release();
    await vi.waitFor(() => {
      expect(host.closed).toBe(true);
    });
    expect(opened).toHaveLength(1);
    vi.useRealTimers();
  });

  it('does nothing without the nativeMessaging permission', async () => {
    const { bridge, opened } = setup({ permission: false });
    await desktopConnected.setValue(true);
    await bridge.start();
    expect(opened).toHaveLength(0);
    expect(await desktopConnected.getValue()).toBe(false);
  });

  it('backs off and logs once while the app is not installed', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { bridge } = setup({
      hosts: [missingHost(), missingHost(), missingHost()],
      lastError: NOT_FOUND,
    });
    const delays: number[] = [];
    for (let attempt = 0; attempt < 3; attempt++) {
      await bridge.start();
      await vi.waitFor(async () => {
        expect(await fakeBrowser.alarms.get(BRIDGE_ALARM)).toBeDefined();
      });
      const alarm = await fakeBrowser.alarms.get(BRIDGE_ALARM);
      delays.push((alarm?.scheduledTime ?? 0) - NOW);
      await fakeBrowser.alarms.clear(BRIDGE_ALARM);
    }
    expect(delays).toEqual([RETRY_BASE_MS, 2 * RETRY_BASE_MS, 4 * RETRY_BASE_MS]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(`NeuralFeed is not connected to the Mac app: ${NOT_FOUND}`);
    expect(await desktopConnected.getValue()).toBe(false);
  });

  it('reconnects after the app quits, and gets the events it never acknowledged', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const first = new FakeHost();
    const second = new FakeHost();
    first.events = FIXTURE.slice(0, 1);
    second.events = FIXTURE;
    second.acked.add(String(FIXTURE[0]?.id));
    const { bridge } = setup({ hosts: [first, second] });
    const release = bridge.hold();
    await vi.waitFor(async () => {
      expect(await desktopLastSyncAt.getValue()).toBe(NOW);
    });
    first.crash();
    await vi.waitFor(async () => {
      expect(await attemptsItem.getValue()).toBe(1);
    });
    expect(await desktopConnected.getValue()).toBe(false);
    release();
    await bridge.start();
    expect(await desktopConnected.getValue()).toBe(true);
    const alarm = await fakeBrowser.alarms.get(BRIDGE_ALARM);
    expect((alarm?.scheduledTime ?? 0) - NOW).toBe(SESSION_INTERVAL_MS);
    expect(second.acked.size).toBe(FIXTURE.length);
    expect(await db.count('visits')).toBe(FIXTURE.length);
  });

  it('resets the backoff only after a full sync', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await attemptsItem.setValue(3);
    const failing = new FakeHost();
    const pull = failing.postMessage.bind(failing);
    failing.postMessage = (message) => {
      if ((message as { type?: string }).type === 'pull')
        queueMicrotask(() => {
          failing.crash();
        });
      else pull(message);
    };
    const { bridge } = setup({ hosts: [failing, new FakeHost()] });
    await bridge.start();
    await vi.waitFor(async () => {
      expect(await attemptsItem.getValue()).toBe(4);
    });
    const alarm = await fakeBrowser.alarms.get(BRIDGE_ALARM);
    expect((alarm?.scheduledTime ?? 0) - NOW).toBe(8 * RETRY_BASE_MS);
    await bridge.start();
    expect(await attemptsItem.getValue()).toBe(0);
  });

  it('stops when the permission is revoked, and does not retry', async () => {
    const { bridge, opened } = setup();
    await bridge.start();
    await bridge.stop();
    expect(opened[0]?.closed).toBe(true);
    expect(await desktopConnected.getValue()).toBe(false);
    expect(await fakeBrowser.alarms.get(BRIDGE_ALARM)).toBeUndefined();
  });

  it('gives up until restarted when the app speaks another protocol', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const host = new FakeHost();
    host.versions = { min: 2, max: 3 };
    const { bridge } = setup({ hosts: [host] });
    await bridge.start();
    expect(host.closed).toBe(true);
    expect(host.requests).toHaveLength(1);
    expect(await desktopConnected.getValue()).toBe(false);
    expect(await fakeBrowser.alarms.get(BRIDGE_ALARM)).toBeUndefined();
    expect(warn.mock.calls[0]?.[0]).toMatch(/protocol 2 to 3/);
  });
});

describe('notifications', () => {
  const NUDGE = { id: 'n1', title: 'Bedtime', body: 'Feeds after 23:00', route: 'today' } as const;

  it('sends a nudge to the app in a session of its own, and ends it', async () => {
    const host = new FakeHost();
    const { bridge, opened } = setup({ hosts: [host] });
    await bridge.notify(NUDGE);
    expect(host.notifications).toEqual([{ v: 1, type: 'notify', ...NUDGE }]);
    expect(opened).toHaveLength(1);
    await vi.waitFor(() => {
      expect(host.closed).toBe(true);
    });
  });

  it('rejects when the app is not running or not reachable, so Chrome shows it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const host = new FakeHost();
    host.appRunning = false;
    const { bridge } = setup({ hosts: [host] });
    await expect(bridge.notify(NUDGE)).rejects.toThrow(/not running/);
    const missing = setup({ hosts: [missingHost()], lastError: NOT_FOUND });
    await expect(missing.bridge.notify(NUDGE)).rejects.toThrow();
  });

  it('uses the open connection while the dashboard holds it', async () => {
    const host = new FakeHost();
    const { bridge, opened } = setup({ hosts: [host] });
    const release = bridge.hold();
    await vi.waitFor(async () => {
      expect(await desktopLastSyncAt.getValue()).toBe(NOW);
    });
    await bridge.notify(NUDGE);
    expect(opened).toHaveLength(1);
    expect(host.closed).toBe(false);
    release();
  });
});

describe('desktop app events', () => {
  it('round-trips the shared fixture: stored as desktop visits, acked, rolled up and sent back', async () => {
    const host = new FakeHost();
    host.events = FIXTURE;
    const { bridge } = setup({ hosts: [host] });
    await bridge.start();

    const visits = await db.getAll('visits');
    expect(visits.map((visit) => visit.id).sort()).toEqual(FIXTURE.map((e) => e.id).sort());
    expect(visits.every((visit) => visit.source === 'desktop')).toBe(true);
    expect([...host.acked].sort()).toEqual(FIXTURE.map((e) => String(e.id)).sort());

    await rollups.flush();
    await bridge.start();
    const desktop = host.rollup(DAY, 'desktop');
    const spans = FIXTURE.reduce((sum, e) => sum + Number(e.endedAt) - Number(e.startedAt), 0);
    expect(desktop?.closed).toBe(false);
    expect(desktop?.data.attendedMs).toBe(spans);
    expect(desktop?.data.msByMode.create).toBe(300_000);
    expect(host.summaries.get(DAY)).toMatchObject({ active_share: expect.any(Number) as number });
  });

  it('stores an event delivered twice once', async () => {
    const host = new FakeHost();
    host.events = FIXTURE;
    // The ack is lost: the app sends the same events again on the next pull.
    host.acked.add = () => host.acked;
    const { bridge } = setup({ hosts: [host] });
    await bridge.start();
    await bridge.start();
    expect(host.requests.filter((r) => r.type === 'ack')).toHaveLength(2);
    expect(await db.count('visits')).toBe(FIXTURE.length);
    await rollups.flush();
    const [desktop] = (await rollups.read(DAY)).filter((r) => r.scope === 'desktop');
    expect(desktop?.attendedMs).toBe(
      FIXTURE.reduce((sum, e) => sum + Number(e.endedAt) - Number(e.startedAt), 0),
    );
  });

  it('stops pulling when a full page of acks does not take', async () => {
    const host = new FakeHost();
    const [event] = FIXTURE;
    host.events = Array.from({ length: MAX_PULL }, (_, i) => ({
      ...event,
      id: `desktop-${i}`,
      startedAt: Number(event?.startedAt) + i * 1_000,
      endedAt: Number(event?.startedAt) + i * 1_000 + 500,
    }));
    host.acked.add = () => host.acked;
    const { bridge } = setup({ hosts: [host] });
    await bridge.start();
    expect(host.requests.filter((r) => r.type === 'pull')).toHaveLength(1);
    expect(host.requests.filter((r) => r.type === 'ack')).toHaveLength(1);
  });

  it('acknowledges only after the events are stored', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const host = new FakeHost();
    host.events = FIXTURE;
    db.close();
    const { bridge } = setup({ hosts: [host] });
    await bridge.start();
    expect(host.requests.some((r) => r.type === 'ack')).toBe(false);
    expect(host.acked.size).toBe(0);
    db = await openDatabase(`bridge-${crypto.randomUUID()}`);
  });

  it('acknowledges and drops invalid or expired events, keeping the rest', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const host = new FakeHost();
    const [valid] = FIXTURE;
    host.events = [
      { ...valid, id: 'bad-mode', mode: 'dreaming' },
      { ...valid, id: 'too-old', startedAt: 1_000, endedAt: 2_000 },
      { ...valid, id: 'with-title', title: 'secret' },
      { ...valid },
    ];
    const { bridge } = setup({ hosts: [host] });
    await bridge.start();
    expect(host.acked.size).toBe(4);
    // Unknown fields are dropped: only the parsed event is stored.
    const visits = await db.getAll('visits');
    expect(visits.map((v) => v.id).sort()).toEqual([valid?.id, 'with-title']);
    expect(visits.some((visit) => 'title' in visit)).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/refused 2 events/));
  });
});

describe('rollups', () => {
  it('sends the current day open, then once more closed after it ends; closed days stay', async () => {
    let now = NOW;
    const host = new FakeHost();
    host.events = FIXTURE;
    const { bridge } = setup({ hosts: [host], now: () => now });
    await bridge.start();
    await rollups.flush();
    await bridge.start();
    const sent = () => host.requests.filter((r) => r.type === 'rollups').length;
    expect(host.rollup(DAY, 'desktop')?.closed).toBe(false);
    const before = sent();

    await bridge.start();
    expect(sent()).toBe(before);

    now += 86_400_000;
    await bridge.start();
    expect(sent()).toBe(before + 1);
    expect(host.rollup(DAY, 'desktop')?.closed).toBe(true);
    await bridge.start();
    expect(sent()).toBe(before + 1);
  });

  it('keeps a day open for 2 h past 04:00, so a 03:50 to 04:20 span lands whole', async () => {
    const at = (iso: string) => Date.parse(iso);
    let now = at('2025-12-20T04:30:00Z');
    const host = new FakeHost();
    host.events = [
      {
        type: 'app',
        id: 'desktop-span',
        appCategory: 'work',
        mode: 'create',
        startedAt: at('2025-12-20T03:50:00Z'),
        endedAt: at('2025-12-20T04:20:00Z'),
      },
    ];
    const { bridge } = setup({ hosts: [host], now: () => now });
    await bridge.start();
    await rollups.flush();
    await bridge.start();
    expect(host.rollup('2025-12-19', 'desktop')).toMatchObject({ closed: false });
    expect(host.rollup('2025-12-19', 'desktop')?.data.attendedMs).toBe(10 * 60_000);
    expect(host.rollup('2025-12-20', 'desktop')?.data.attendedMs).toBe(20 * 60_000);

    now = at('2025-12-20T05:59:00Z');
    await bridge.start();
    expect(host.rollup('2025-12-19', 'desktop')?.closed).toBe(false);
    now = at('2025-12-20T06:01:00Z');
    await bridge.start();
    expect(host.rollup('2025-12-19', 'desktop')?.closed).toBe(true);
    expect(host.rollup('2025-12-20', 'desktop')?.closed).toBe(false);
  });

  it('sends every stored day on the first connection', async () => {
    await db.put('daily', { ...emptyDaily('2025-12-01') });
    const { bridge, opened } = setup();
    await bridge.start();
    expect(opened[0]?.rollup('2025-12-01', 'web')?.closed).toBe(true);
  });
});

describe('activity', () => {
  const MIN = 60_000;
  const visit = (id: string, domain: string, category: Category, at: number): Visit => ({
    id,
    domain,
    category,
    day: DAY,
    startedAt: at,
    endedAt: at + MIN,
    segments: [{ mode: 'deep_read', startedAt: at, endedAt: at + MIN }],
    source: 'browser',
  });

  beforeEach(async () => {
    await saveTrackingSettings({ excludedDomains: ['secret.example'] });
    await Promise.all([
      db.put('daily', emptyDaily(DAY)),
      db.put('visits', visit('a', 'news.example', 'news', NOW - 9 * MIN)),
      db.put('visits', visit('b', 'news.example', 'news', NOW - 5 * MIN)),
      db.put('visits', visit('c', 'secret.example', 'news', NOW - 4 * MIN)),
      db.put('visits', visit('d', 'mybank.example', 'banking', NOW - 3 * MIN)),
      db.put('sessions', {
        id: 's1',
        platform: 'youtube',
        day: DAY,
        startedAt: NOW - 20 * MIN,
        endedAt: NOW - 10 * MIN,
        attendedMs: 8 * MIN,
        impressions: 0,
        fastPasses: 0,
        intention: 'learn',
      }),
    ]);
  });

  it('sends each day’s sites and feed sessions, never excluded or sensitive sites', async () => {
    const { bridge, opened } = setup();
    await bridge.start();
    expect(opened[0]?.activity.get(DAY)).toEqual({
      day: DAY,
      sites: [{ domain: 'news.example', category: 'news', msByMode: { deep_read: 2 * MIN } }],
      sessions: [
        {
          id: 's1',
          platform: 'youtube',
          startedAt: NOW - 20 * MIN,
          endedAt: NOW - 10 * MIN,
          attendedMs: 8 * MIN,
          posts: 0,
          chosenShare: null,
          intention: 'learn',
        },
      ],
    });
  });

  it('sends the stored days again when a domain is excluded', async () => {
    const host = new FakeHost();
    const { bridge } = setup({ hosts: [host] });
    await bridge.start();
    expect(host.activity.get(DAY)?.sites).toHaveLength(1);
    await saveTrackingSettings({ excludedDomains: ['secret.example', 'news.example'] });
    await vi.waitFor(
      () => {
        expect(host.activity.get(DAY)?.sites).toEqual([]);
      },
      { timeout: PUSH_DEBOUNCE_MS + 2_000 },
    );
  });

  it('leaves out the sessions of an excluded platform', async () => {
    await saveTrackingSettings({ excludedDomains: ['secret.example', 'youtube.com'] });
    const { bridge, opened } = setup();
    await bridge.start();
    expect(opened[0]?.activity.get(DAY)?.sessions).toEqual([]);
  });

  it('sends none to an older app, and the stored days once the app takes them', async () => {
    const host = new FakeHost();
    host.features = [];
    const { bridge } = setup({ hosts: [host] });
    await bridge.start();
    expect(host.requests.some((r) => r.type === 'activity')).toBe(false);
    expect(await desktopLastSyncAt.getValue()).toBe(NOW);

    host.features = ['activity'];
    await bridge.start();
    expect(host.activity.get(DAY)?.sites).toHaveLength(1);
  });
});

function emptyDaily(day: string) {
  return {
    day: day as typeof DAY,
    scope: 'web' as const,
    scoringVersion: '3.0.0',
    attendedMs: 0,
    impressions: 0,
    itemsSeen: 0,
    dwellHistogram: [],
    msBySource: { followed: 0, suggested: 0, sponsored: 0, searched: 0, unknown: 0 },
    msByTopic: {},
    msByFormat: {},
    msByHour: [],
    creatorMs: {},
    sessionMs: [],
    quickSkips: 0,
    afterBedtimeMs: 0,
    msByMode: {
      create: 0,
      deep_read: 0,
      learn: 0,
      scroll: 0,
      watch: 0,
      communicate: 0,
      other: 0,
    },
    msByCategory: {},
    switches: 0,
    focusBlocks: [],
  };
}

const RULE = {
  id: 'r1',
  domain: 'reddit.com',
  kind: 'block',
  enabled: true,
  createdAt: 1,
} as const;
const OTHER = { id: 'r2', domain: 'x.com', kind: 'block', enabled: true, createdAt: 2 } as const;
const wire = (siteRules: unknown[], featureBlocks: Record<string, boolean> = {}) => ({
  settings: {},
  siteRules,
  featureBlocks,
});

describe('config', () => {
  it('seeds an empty app with the local config, then sends edits in a new session as one revision', async () => {
    await rulesItem.setValue([RULE]);
    const host = new FakeHost();
    const { bridge, opened } = setup({ hosts: [host] });
    await bridge.start();
    expect(host.config?.revision).toBe(1);
    expect(host.config?.config.siteRules).toEqual([RULE]);
    expect(host.closed).toBe(true);

    // Two edits within PUSH_DEBOUNCE_MS: one session, one revision.
    await switchesItem.setValue(['feature.youtube.shorts']);
    await rulesItem.setValue([RULE, OTHER]);
    await vi.waitFor(
      () => {
        expect(host.config?.revision).toBe(2);
      },
      { timeout: PUSH_DEBOUNCE_MS + 2_000 },
    );
    expect(opened).toHaveLength(2);
    expect(host.requests.filter((r) => r.type === 'putConfig')).toHaveLength(2);
    expect(host.config?.config.featureBlocks['feature.youtube.shorts']).toBe(true);
    expect(host.config?.config.siteRules).toEqual([RULE, OTHER]);
    expect(await configSyncItem.getValue()).toMatchObject({ revision: 2 });
  });

  it('starts no session for a change while backing off, nor for one already sent', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { bridge, opened } = setup();
    await bridge.start();
    await attemptsItem.setValue(1);
    await rulesItem.setValue([RULE]);
    await vi.advanceTimersByTimeAsync(PUSH_DEBOUNCE_MS);
    expect(opened).toHaveLength(1);
    await attemptsItem.setValue(0);
    await rulesItem.setValue([]);
    await vi.advanceTimersByTimeAsync(PUSH_DEBOUNCE_MS);
    expect(opened).toHaveLength(1);
    vi.useRealTimers();
  });

  it('applies an edit made in the app through the focus store, and does not echo it', async () => {
    const host = new FakeHost();
    host.setConfig(wire([RULE], { 'hide.youtube': true }));
    const { bridge } = setup({ hosts: [host] });
    await bridge.start();
    await vi.waitFor(async () => {
      expect(await rulesItem.getValue()).toEqual([RULE]);
      expect(await switchesItem.getValue()).toEqual(['hide.youtube']);
    });

    host.setConfig(wire([OTHER]));
    await bridge.start();
    await vi.waitFor(async () => {
      expect(await rulesItem.getValue()).toEqual([OTHER]);
      expect(await switchesItem.getValue()).toEqual([]);
    });
    await bridge.start();
    expect(host.requests.filter((r) => r.type === 'putConfig')).toHaveLength(0);
  });

  it('takes the Sunday readout and the evening wrap-up from the app', async () => {
    const host = new FakeHost();
    host.setConfig({
      settings: { weeklyReadout: false, wrapUpAt: '21:30' },
      siteRules: [],
      featureBlocks: {},
    });
    const { bridge } = setup({ hosts: [host] });
    await bridge.start();
    await vi.waitFor(async () => {
      expect(await loadNudgeSettings()).toMatchObject({ weeklyReadout: false, wrapUpAt: '21:30' });
    });
    await bridge.start();
    expect(host.requests.filter((r) => r.type === 'putConfig')).toHaveLength(0);
  });

  it('sends the report settings only to an app that takes them', async () => {
    const older = new FakeHost();
    older.features = ['activity'];
    await setup({ hosts: [older] }).bridge.start();
    expect(older.config?.config.settings).not.toHaveProperty('weeklyReadout');
    expect(older.config?.config.settings).not.toHaveProperty('wrapUpAt');

    const current = new FakeHost();
    await setup({ hosts: [current] }).bridge.start();
    expect(current.config?.config.settings).toMatchObject({ weeklyReadout: true });
  });

  it('keeps local settings the app sent invalid, and ignores invalid rules', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const host = new FakeHost();
    host.setConfig({
      settings: { bedtimeMinute: 'late' },
      siteRules: [RULE, { id: 'x' }],
      featureBlocks: {},
    });
    const { bridge } = setup({ hosts: [host] });
    await bridge.start();
    await vi.waitFor(async () => {
      expect(await rulesItem.getValue()).toEqual([RULE]);
    });
  });

  it('applies again after a worker stopped mid-apply, and never sends the half-applied copy', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const host = new FakeHost();
    host.setConfig({ settings: { bedtimeMinute: 60 }, siteRules: [RULE], featureBlocks: {} });
    vi.spyOn(trackingSettings, 'setValue').mockRejectedValueOnce(new Error('worker stopped'));
    const first = setup({ hosts: [host] });
    await first.bridge.start();
    await vi.waitFor(async () => {
      expect(await rulesItem.getValue()).toEqual([RULE]);
    });
    expect(await configSyncItem.getValue()).toMatchObject({ revision: 0 });
    await first.bridge.stop();

    host.closed = false;
    const second = setup({ hosts: [host] });
    await second.bridge.start();
    await vi.waitFor(async () => {
      expect(await configSyncItem.getValue()).toMatchObject({ revision: 1 });
    });
    expect((await trackingSettings.getValue()).bedtimeMinute).toBe(60);
    expect(host.requests.filter((r) => r.type === 'putConfig')).toHaveLength(0);
  });

  it('adopts the config of a reset app, whatever the revisions', async () => {
    const old = new FakeHost();
    old.setConfig(wire([RULE]));
    old.setConfig(wire([RULE]));
    old.setConfig(wire([RULE]));
    const first = setup({ hosts: [old] });
    await first.bridge.start();
    await vi.waitFor(async () => {
      expect(await configSyncItem.getValue()).toMatchObject({ revision: 3, storeId: old.storeId });
    });
    await first.bridge.stop();

    // The app was reinstalled and its new store has revision 1.
    const reset = new FakeHost();
    reset.setConfig(wire([OTHER]));
    const second = setup({ hosts: [reset] });
    await second.bridge.start();
    await vi.waitFor(async () => {
      expect(await configSyncItem.getValue()).toMatchObject({
        revision: 1,
        storeId: reset.storeId,
      });
    });
    expect(await rulesItem.getValue()).toEqual([OTHER]);
    expect(reset.requests.filter((r) => r.type === 'putConfig')).toHaveLength(0);
    await second.bridge.stop();

    // A reset app with no config yet gets the extension's as revision 1.
    const empty = new FakeHost();
    const third = setup({ hosts: [empty] });
    await third.bridge.start();
    await vi.waitFor(() => {
      expect(empty.config?.revision).toBe(1);
    });
    expect(empty.config?.config.siteRules).toEqual([OTHER]);
  });

  describe('conflicts: last writer wins by revision', () => {
    async function agreeOn(rules: (typeof RULE)[]) {
      const host = new FakeHost();
      host.setConfig(wire(rules));
      const { bridge } = setup({ hosts: [host] });
      await bridge.start();
      await vi.waitFor(async () => {
        expect(await configSyncItem.getValue()).toMatchObject({ revision: 1 });
      });
      await bridge.stop();
      return host;
    }

    it('a tie keeps both: a local edit to another rule goes on top as the next revision', async () => {
      const host = await agreeOn([RULE]);
      await rulesItem.setValue([]);
      host.closed = false;
      host.setConfig(wire([RULE, OTHER]));
      const { bridge } = setup({ hosts: [host] });
      await bridge.start();
      await vi.waitFor(() => {
        expect(host.config?.revision).toBe(3);
      });
      expect(host.config?.config.siteRules).toEqual([OTHER]);
      expect(await rulesItem.getValue()).toEqual([OTHER]);
      expect(await configConflictItem.getValue()).toBeNull();
    });

    it("a tie on the same rule takes the app's copy and notes it for the UI", async () => {
      const host = await agreeOn([RULE]);
      await rulesItem.setValue([{ ...RULE, enabled: false }]);
      host.closed = false;
      const theirs = { ...RULE, kind: 'limit', dailyMinutes: 10 } as const;
      host.setConfig(wire([theirs, OTHER]));
      const { bridge } = setup({ hosts: [host] });
      await bridge.start();
      await vi.waitFor(async () => {
        expect(await configConflictItem.getValue()).toMatchObject({ subjects: ['r1'] });
      });
      expect(await rulesItem.getValue()).toEqual([theirs, OTHER]);
      expect(host.config?.revision).toBe(2);
    });

    it('an app copy two revisions ahead wins outright, and the lost edit is noted', async () => {
      const host = await agreeOn([RULE]);
      await rulesItem.setValue([RULE, OTHER]);
      host.closed = false;
      host.setConfig(wire([]));
      host.setConfig(wire([]));
      const { bridge } = setup({ hosts: [host] });
      await bridge.start();
      await vi.waitFor(async () => {
        expect(await configConflictItem.getValue()).toMatchObject({ subjects: ['r2'] });
      });
      expect(await rulesItem.getValue()).toEqual([]);
      expect(host.config?.revision).toBe(3);
    });

    it('a local edit made while disconnected wins when the app did not change', async () => {
      const host = await agreeOn([RULE]);
      await rulesItem.setValue([OTHER]);
      host.closed = false;
      const { bridge } = setup({ hosts: [host] });
      await bridge.start();
      await vi.waitFor(() => {
        expect(host.config).toEqual({
          revision: 2,
          config: expect.objectContaining({ siteRules: [OTHER] }) as unknown,
        });
      });
      expect(await rulesItem.getValue()).toEqual([OTHER]);
    });

    it('edits on both sides between sessions: the same change is no conflict', async () => {
      const host = await agreeOn([RULE]);
      host.closed = false;
      const { bridge } = setup({ hosts: [host] });
      await bridge.start();
      // Between sessions the app replaces the rule, and the extension removes it too.
      host.setConfig(wire([OTHER]));
      await rulesItem.setValue([]);
      await vi.waitFor(
        async () => {
          expect(await configSyncItem.getValue()).toMatchObject({ revision: 2 });
        },
        { timeout: PUSH_DEBOUNCE_MS + 2_000 },
      );
      expect(await rulesItem.getValue()).toEqual([OTHER]);
      // Nothing of the local edit is left to send.
      expect(host.requests.filter((r) => r.type === 'putConfig')).toHaveLength(0);
      expect(await configConflictItem.getValue()).toBeNull();
    });
  });
});

describe('wipe', () => {
  it('deletes in the app what this browser sent and the shared config, and starts revisions again', async () => {
    await rulesItem.setValue([RULE]);
    const host = new FakeHost();
    const { bridge } = setup({ hosts: [host] });
    await bridge.start();
    expect(host.config?.revision).toBe(1);
    host.rollups.set('2026-12-19/browser', {} as never);
    host.summaries.set('2026-12-19', {});
    const oldStore = host.storeId;
    const before = host.requests.length;

    expect(await bridge.wipe()).toBe('wiped');
    // A session of its own, the wipe first.
    expect(host.requests.slice(before, before + 2).map((request) => request.type)).toEqual([
      'hello',
      'wipe',
    ]);
    expect(host.rollups.size).toBe(0);
    expect(host.summaries.size).toBe(0);
    // A new store: the local config goes again as its first revision.
    expect(host.storeId).not.toBe(oldStore);
    expect(host.config?.revision).toBe(1);
    expect(await configSyncItem.getValue()).toMatchObject({ revision: 1, storeId: host.storeId });
    expect(await desktopWipePending.getValue()).toBe(false);
  });

  it('queues the wipe while the app is away and sends it first on the next connection', async () => {
    const host = new FakeHost();
    const { bridge } = setup({ hosts: [missingHost(), host], lastError: NOT_FOUND });
    await desktopLastSyncAt.setValue(NOW - 60_000);
    expect(await bridge.wipe()).toBe('queued');
    expect(await desktopWipePending.getValue()).toBe(true);

    await bridge.start();
    expect(host.requests.slice(0, 3).map((request) => request.type)).toEqual([
      'hello',
      'wipe',
      'pull',
    ]);
    expect(await desktopWipePending.getValue()).toBe(false);
  });

  it("deletes this browser's records, not its settings, when the user deleted everything in the app", async () => {
    const host = new FakeHost();
    host.wipeRequested = true;
    await saveTrackingSettings({ excludedDomains: ['secret.example'] });
    await rulesItem.setValue([RULE]);
    await db.put('daily', emptyDaily(DAY));
    const { bridge } = setup({ hosts: [host] });
    await bridge.start();
    expect(await db.count('daily')).toBe(0);
    expect((await trackingSettings.getValue()).excludedDomains).toEqual(['secret.example']);
    expect(await rulesItem.getValue()).toEqual([RULE]);
    expect(host.requests.slice(0, 3).map((request) => request.type)).toEqual([
      'hello',
      'wipe',
      'pull',
    ]);
    expect(host.wipeRequested).toBe(false);

    await db.put('daily', emptyDaily(DAY));
    await bridge.start();
    expect(await db.count('daily')).toBe(1);
  });

  it('asks again next session when deleting here failed', async () => {
    const host = new FakeHost();
    host.wipeRequested = true;
    vi.spyOn(db, 'transaction').mockImplementationOnce(() => {
      throw new Error('quota');
    });
    const { bridge } = setup({ hosts: [host] });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await bridge.start();
    expect(host.requests.map((request) => request.type)).not.toContain('wipe');
    expect(host.wipeRequested).toBe(true);
  });

  it('has nothing to do when this browser never synced with an app', async () => {
    const { bridge } = setup({ permission: false });
    await bridge.start();
    expect(await bridge.wipe()).toBe('none');
    expect(await desktopWipePending.getValue()).toBe(false);
  });
});
