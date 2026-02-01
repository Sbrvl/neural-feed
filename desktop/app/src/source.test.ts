import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DailyRollup, DesktopAppEvent, Mode } from '@neuralfeed/core/domain';
import { emptyRollup } from '@neuralfeed/core/rollup/merge';
import { dayStart, type DayKey } from '@neuralfeed/core/time';
import type { History, SettingsView } from './api';
import { CHANGED, mergeHistory, REFRESH_MS, tauriSource } from './source';

const invoke = vi.hoisted(() => vi.fn());
const listeners = vi.hoisted(() => new Map<string, () => void>());
const unlisten = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@tauri-apps/api/event', () => ({
  listen: (event: string, handler: () => void) => {
    listeners.set(event, handler);
    return Promise.resolve(unlisten);
  },
}));

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const DAY: DayKey = '2026-12-19';
/** Noon on the feed day. */
const NOON = dayStart(DAY, zone) + 8 * 3_600_000;
const MIN = 60_000;

const span = (start: number, minutes: number, mode: Mode = 'create'): DesktopAppEvent => ({
  type: 'app',
  id: `desktop-${String(start)}`,
  appCategory: 'work',
  mode,
  startedAt: start,
  endedAt: start + minutes * MIN,
});

function rollup(scope: DailyRollup['scope'], byMode: Partial<Record<Mode, number>>): DailyRollup {
  const r = emptyRollup(DAY, scope);
  return {
    ...r,
    msByMode: { ...r.msByMode, ...byMode },
    attendedMs: Object.values(byMode).reduce((a, b) => a + b, 0),
  };
}

const history = (over: Partial<History> = {}): History => ({
  rollups: [
    { day: DAY, scope: 'web', closed: false, data: rollup('web', { deep_read: 30 * MIN }) },
    { day: DAY, scope: 'desktop', closed: false, data: rollup('desktop', { create: 10 * MIN }) },
  ],
  // The first was sent to the extension and is inside its desktop rollup; the second was not.
  spans: [
    { ...span(NOON - 60 * MIN, 10), acked: true, app: null },
    { ...span(NOON - 30 * MIN, 20, 'communicate'), acked: false, app: null },
  ],
  open: { ...span(NOON - 5 * MIN, 5), acked: false, app: null },
  activity: [],
  now: NOON,
  ...over,
});

const settingsView = (over: Partial<SettingsView> = {}): SettingsView => ({
  recordApps: true,
  onboarded: true,
  menuBarRing: true,
  launchAtLogin: false,
  extensionId: null,
  extensionSeenAt: null,
  excludedApps: [],
  distractionApps: [],
  firstRollupDay: null,
  firstEventAt: null,
  scopes: [],
  ...over,
});

function answer(responses: Record<string, unknown>) {
  invoke.mockImplementation((command: string) =>
    command in responses ? Promise.resolve(responses[command]) : Promise.reject(new Error(command)),
  );
}

beforeEach(() => {
  listeners.clear();
});

describe('mergeHistory', () => {
  const settings = { timeZone: zone, bedtimeMinute: 23 * 60 };
  const range = { from: DAY, to: DAY };

  it('adds only app time the extension has not counted, so nothing is counted twice', async () => {
    const merged = await mergeHistory(history(), range, settings);
    const desktop = merged.find((r) => r.scope === 'desktop');
    // 10 min stored by the extension (the acked span), plus the unsent 20 and the open 5.
    expect(desktop?.msByMode.create).toBe(15 * MIN);
    expect(desktop?.msByMode.communicate).toBe(20 * MIN);
    expect(desktop?.attendedMs).toBe(35 * MIN);
    expect(merged.find((r) => r.scope === 'web')?.msByMode.deep_read).toBe(30 * MIN);
  });

  it('builds a desktop rollup when the extension sent none', async () => {
    const merged = await mergeHistory(history({ rollups: [] }), range, settings);
    expect(merged.map((r) => r.scope)).toEqual(['desktop']);
    expect(merged[0]?.attendedMs).toBe(25 * MIN);
  });

  it('leaves days outside the range out', async () => {
    const merged = await mergeHistory(
      history(),
      { from: '2026-12-20', to: '2026-12-21' },
      settings,
    );
    expect(merged).toEqual([]);
  });
});

describe('tauriSource', () => {
  it('serves today live, with every span of the day and the open one', async () => {
    answer({
      history: history(),
      get_settings: settingsView(),
      browser_config: null,
    });
    const today = await tauriSource(() => NOON).getTodayLive();
    expect(today.day).toBe(DAY);
    expect(today.now).toBe(NOON);
    expect(invoke).toHaveBeenCalledWith('history', {
      from: DAY,
      to: DAY,
      fromMs: dayStart(DAY, zone),
      toMs: dayStart('2026-12-20', zone),
    });
    expect(today.spans.map((s) => s.mode)).toEqual(['create', 'communicate', 'create']);
    expect(today.rollups.map((r) => r.scope)).toEqual(['desktop', 'web']);
  });

  it('filters rollups by scope', async () => {
    answer({ history: history(), get_settings: settingsView(), browser_config: null });
    const web = await tauriSource().getRollups({ from: DAY, to: DAY }, 'web');
    expect(web.map((r) => r.scope)).toEqual(['web']);
  });

  it('reads settings from the app and the shared browser config', async () => {
    answer({
      get_settings: settingsView({
        firstRollupDay: '2026-12-10',
        firstEventAt: dayStart('2026-12-08', zone) + MIN,
        scopes: ['web', 'youtube'],
      }),
      browser_config: {
        revision: 3,
        settings: {
          bedtimeMinute: 22 * 60,
          excludedDomains: ['a.com'],
          excludedSensitive: ['health'],
        },
        siteRules: [],
        featureBlocks: {},
      },
    });
    const settings = await tauriSource().getSettings();
    expect(settings).toMatchObject({
      bedtimeMinute: 22 * 60,
      coverage: 'mac',
      firstDay: '2026-12-08',
      excludedDomains: ['a.com'],
      excludedCategories: ['health'],
    });
    expect(settings.platforms.youtube).toBe('on');
    expect(settings.platforms.tiktok).toBe('off');
  });

  it('lists sites and apps: apps by name and icon, Chrome by domain, excluded ones left out', async () => {
    const code = { bundleId: 'com.microsoft.VSCode', name: 'Visual Studio Code' };
    answer({
      history: history({
        spans: [
          // Recorded before apps were kept: by its category.
          { ...span(NOON - 60 * MIN, 10), acked: true, app: null },
          { ...span(NOON - 30 * MIN, 20), acked: false, app: code },
        ],
        open: { ...span(NOON - 5 * MIN, 5), acked: false, app: code },
        activity: [
          {
            day: DAY,
            sites: [
              { domain: 'news.example', category: 'news', msByMode: { deep_read: 40 * MIN } },
              { domain: 'a.com', category: 'social', msByMode: { scroll: 50 * MIN } },
              { domain: 'clinic.example', category: 'health', msByMode: { learn: 60 * MIN } },
            ],
            sessions: [],
          },
        ],
      }),
      get_settings: settingsView(),
      browser_config: {
        revision: 1,
        settings: { excludedDomains: ['a.com'], excludedSensitive: ['health'] },
        siteRules: [],
        featureBlocks: {},
      },
    });
    const sites = await tauriSource().getSiteTimes?.({ from: DAY, to: DAY });
    expect(sites?.map((s) => [s.site, s.ms, s.bundleId])).toEqual([
      ['news.example', 40 * MIN, undefined],
      ['Visual Studio Code', 25 * MIN, 'com.microsoft.VSCode'],
      ['work', 10 * MIN, undefined],
    ]);
  });

  it('lists Chrome’s feed sessions, and creators from its rollups by hashed id', async () => {
    const youtube = rollup('youtube', { scroll: 10 * MIN });
    answer({
      history: history({
        rollups: [
          {
            day: DAY,
            scope: 'youtube',
            closed: false,
            data: { ...youtube, creatorMs: { aaaaaaaaaaaaaa: 3 * MIN, bbbbbbbbbbbbbb: 7 * MIN } },
          },
        ],
        activity: [
          {
            day: DAY,
            sites: [],
            sessions: [
              {
                id: 's1',
                platform: 'youtube',
                startedAt: NOON - 20 * MIN,
                endedAt: NOON - 10 * MIN,
                attendedMs: 10 * MIN,
                posts: 4,
                chosenShare: 0.5,
              },
            ],
          },
        ],
      }),
      browser_config: null,
    });
    const source = tauriSource();
    const range = { from: DAY, to: DAY };
    expect(await source.getSessions(range)).toEqual([
      expect.objectContaining({ id: 's1', day: DAY, posts: 4, chosenShare: 0.5 }),
    ]);
    const creators = await source.getCreators(range, 1, 'youtube');
    expect(creators).toEqual({
      top: [{ handle: 'bbbbbbbbbbbbbb', platform: 'youtube', ms: 7 * MIN }],
      others: 1,
      totalMs: 10 * MIN,
    });
    expect((await source.getCreators(range, 5, 'x')).top).toEqual([]);

    // Excluding the platform's domain since leaves its sessions out.
    const before = invoke.getMockImplementation();
    invoke.mockImplementation((command: string, args: unknown) =>
      command === 'browser_config'
        ? Promise.resolve({
            revision: 1,
            settings: { excludedDomains: ['youtube.com'] },
            siteRules: [],
            featureBlocks: {},
          })
        : (before?.(command, args) as Promise<unknown>),
    );
    expect(await source.getSessions(range)).toEqual([]);
  });

  it('reads again on a change event and every minute, and stops when unsubscribed', async () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const stop = tauriSource().subscribe(onChange);
    listeners.get(CHANGED)?.();
    expect(onChange).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(REFRESH_MS);
    expect(onChange).toHaveBeenCalledTimes(2);
    stop();
    await Promise.resolve();
    expect(unlisten).toHaveBeenCalled();
    vi.advanceTimersByTime(REFRESH_MS);
    expect(onChange).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
});
