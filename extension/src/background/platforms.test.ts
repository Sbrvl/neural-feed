/* eslint-disable @typescript-eslint/no-misused-promises -- the fake browser types these APIs with callback overloads */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  plannedRegistration,
  scopeAllowed,
  syncContentScripts,
  TRACKER_SCRIPT_ID,
  stopRevokedTrackers,
  watchPlatforms,
} from './platforms';
import { DEFAULT_TRACKING_SETTINGS, trackingSettings, type TrackingSettings } from './scopes';

type Registration = Browser.scripting.RegisteredContentScript;

const messages = vi.hoisted(() => ({
  sendMessage: vi.fn<(type: string, data: unknown, tabId: number) => Promise<void>>(),
}));
vi.mock('../protocol', () => ({ sendMessage: messages.sendMessage }));

let origins: string[];
let registered: Map<string, Registration>;
const listeners: Record<'added' | 'removed' | 'startup', (() => void)[]> = {
  added: [],
  removed: [],
  startup: [],
};

beforeEach(() => {
  fakeBrowser.reset();
  origins = [];
  registered = new Map();
  listeners.added = [];
  listeners.removed = [];
  listeners.startup = [];
  vi.spyOn(fakeBrowser.permissions, 'getAll').mockImplementation(() =>
    Promise.resolve({ origins: [...origins] }),
  );
  vi.spyOn(fakeBrowser.permissions.onAdded, 'addListener').mockImplementation((fn) => {
    listeners.added.push(fn as () => void);
  });
  vi.spyOn(fakeBrowser.permissions.onRemoved, 'addListener').mockImplementation((fn) => {
    listeners.removed.push(fn as () => void);
  });
  vi.spyOn(fakeBrowser.runtime.onStartup, 'addListener').mockImplementation((fn) => {
    listeners.startup.push(fn);
  });
  const scripting = fakeBrowser.scripting;
  vi.spyOn(scripting, 'getRegisteredContentScripts').mockImplementation((filter) =>
    Promise.resolve([...registered.values()].filter((s) => filter?.ids?.includes(s.id) ?? true)),
  );
  vi.spyOn(scripting, 'registerContentScripts').mockImplementation((scripts) => {
    for (const s of scripts) {
      if (registered.has(s.id)) return Promise.reject(new Error('Duplicate script ID'));
      registered.set(s.id, s);
    }
    return Promise.resolve();
  });
  vi.spyOn(scripting, 'updateContentScripts').mockImplementation((scripts) => {
    for (const s of scripts) registered.set(s.id, { ...registered.get(s.id), ...s });
    return Promise.resolve();
  });
  vi.spyOn(scripting, 'unregisterContentScripts').mockImplementation((filter) => {
    for (const id of filter?.ids ?? []) registered.delete(id);
    return Promise.resolve();
  });
});

const settings = (patch: Partial<TrackingSettings> = {}): TrackingSettings => ({
  ...DEFAULT_TRACKING_SETTINGS,
  ...patch,
});

describe('plannedRegistration', () => {
  it('registers nothing until a platform is granted', () => {
    expect(plannedRegistration(settings(), new Set())).toBeNull();
  });

  it('matches granted, switched-on platforms in Feeds only', () => {
    const have = new Set(['https://www.youtube.com/*', 'https://x.com/*', 'https://*/*']);
    const plan = plannedRegistration(
      settings({ platforms: { ...DEFAULT_TRACKING_SETTINGS.platforms, x: false } }),
      have,
    );
    expect(plan).toMatchObject({
      id: TRACKER_SCRIPT_ID,
      js: ['content-scripts/tracker.js'],
      matches: ['https://www.youtube.com/*'],
      excludeMatches: [],
      allFrames: false,
    });
  });

  it('matches every https site in Whole browser, except switched-off platforms', () => {
    const plan = plannedRegistration(
      settings({
        scope: 'browser',
        platforms: { ...DEFAULT_TRACKING_SETTINGS.platforms, tiktok: false },
      }),
      new Set(['https://*/*']),
    );
    expect(plan?.matches).toEqual(['https://*/*']);
    expect(plan?.excludeMatches).toEqual(['https://www.tiktok.com/*']);
  });

  it('falls back to platforms while Whole browser is chosen but not granted', () => {
    const plan = plannedRegistration(
      settings({ scope: 'browser' }),
      new Set(['https://www.reddit.com/*']),
    );
    expect(plan?.matches).toEqual(['https://www.reddit.com/*']);
  });
});

describe('syncContentScripts', () => {
  it('registers on grant, updates on change and unregisters on revoke', async () => {
    watchPlatforms();
    await vi.waitFor(() => {
      expect(fakeBrowser.scripting.getRegisteredContentScripts).toHaveBeenCalled();
    });
    expect(registered.size).toBe(0);

    origins = ['https://www.linkedin.com/*'];
    for (const fn of listeners.added) fn();
    await vi.waitFor(() => {
      expect(registered.get(TRACKER_SCRIPT_ID)?.matches).toEqual(['https://www.linkedin.com/*']);
    });

    origins.push('https://*/*');
    await trackingSettings.setValue(settings({ scope: 'browser' }));
    await vi.waitFor(() => {
      expect(registered.get(TRACKER_SCRIPT_ID)?.matches).toEqual(['https://*/*']);
    });

    origins = [];
    for (const fn of listeners.removed) (fn as (p: { origins: string[] }) => void)({ origins: [] });
    await vi.waitFor(() => {
      expect(registered.size).toBe(0);
    });
    expect(listeners.startup).toHaveLength(1);
  });

  it('logs a failed sync', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(fakeBrowser.permissions.getAll).mockRejectedValue(new Error('gone'));
    watchPlatforms();
    await vi.waitFor(() => {
      expect(error).toHaveBeenCalledWith(
        'NeuralFeed could not update its content scripts',
        expect.any(Error),
      );
    });
  });

  it('runs concurrent syncs one at a time, registering once', async () => {
    origins = ['https://www.youtube.com/*'];
    await Promise.all([syncContentScripts(), syncContentScripts(), syncContentScripts()]);
    expect(fakeBrowser.scripting.registerContentScripts).toHaveBeenCalledOnce();
    expect(registered.get(TRACKER_SCRIPT_ID)?.matches).toEqual(['https://www.youtube.com/*']);
  });

  it('updates when registration finds the script already registered', async () => {
    origins = ['https://www.youtube.com/*'];
    vi.mocked(fakeBrowser.scripting.getRegisteredContentScripts).mockResolvedValueOnce([] as never);
    registered.set(TRACKER_SCRIPT_ID, {
      id: TRACKER_SCRIPT_ID,
      matches: ['https://x.com/*'],
    } as Registration);
    await syncContentScripts();
    expect(fakeBrowser.scripting.updateContentScripts).toHaveBeenCalled();
    expect(registered.get(TRACKER_SCRIPT_ID)?.matches).toEqual(['https://www.youtube.com/*']);
  });

  it('passes on other registration errors, and keeps syncing afterwards', async () => {
    origins = ['https://www.youtube.com/*'];
    vi.mocked(fakeBrowser.scripting.registerContentScripts).mockRejectedValueOnce(
      new Error('bad file'),
    );
    await expect(syncContentScripts()).rejects.toThrow('bad file');
    await syncContentScripts();
    expect(registered.size).toBe(1);
  });

  it('does nothing when there is nothing to register', async () => {
    await syncContentScripts();
    expect(fakeBrowser.scripting.registerContentScripts).not.toHaveBeenCalled();
  });
});

describe('stopRevokedTrackers', () => {
  it('tells every open tab which origins were removed, whether or not a tracker answers', async () => {
    vi.spyOn(fakeBrowser.tabs, 'query').mockResolvedValue([{ id: 1 }, { id: 2 }, {}] as never);
    messages.sendMessage.mockImplementation((_type: string, _data: unknown, tabId: number) =>
      tabId === 2 ? Promise.reject(new Error('No receiver')) : Promise.resolve(),
    );
    await stopRevokedTrackers(['https://www.youtube.com/*']);
    expect(messages.sendMessage.mock.calls).toEqual([
      ['trackingRevoked', { origins: ['https://www.youtube.com/*'] }, 1],
      ['trackingRevoked', { origins: ['https://www.youtube.com/*'] }, 2],
    ]);
  });

  it('runs when permissions are removed', async () => {
    vi.spyOn(fakeBrowser.tabs, 'query').mockResolvedValue([] as never);
    watchPlatforms();
    for (const fn of listeners.removed)
      (fn as (p: { origins: string[] }) => void)({ origins: ['https://x.com/*'] });
    await vi.waitFor(() => {
      expect(fakeBrowser.tabs.query).toHaveBeenCalled();
    });
  });
});

describe('scopeAllowed', () => {
  it('accepts platform batches only from that granted platform', async () => {
    origins = ['https://www.youtube.com/*'];
    await expect(scopeAllowed('youtube', 'www.youtube.com')).resolves.toBe(true);
    await expect(scopeAllowed('youtube', 'www.reddit.com')).resolves.toBe(false);
    await expect(scopeAllowed('reddit', 'www.reddit.com')).resolves.toBe(false);
    await expect(scopeAllowed('web', 'example.com')).resolves.toBe(false);
  });

  it('accepts web batches in Whole browser, but not from switched-off platforms', async () => {
    origins = ['https://*/*'];
    await trackingSettings.setValue(
      settings({
        scope: 'browser',
        platforms: { ...DEFAULT_TRACKING_SETTINGS.platforms, x: false },
      }),
    );
    await expect(scopeAllowed('web', 'news.example.com')).resolves.toBe(true);
    await expect(scopeAllowed('web', 'x.com')).resolves.toBe(false);
    await expect(scopeAllowed('web', 'www.youtube.com')).resolves.toBe(true);
  });
});
