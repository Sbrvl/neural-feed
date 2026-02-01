import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { dayKey } from '@neuralfeed/core/time';
import { registerFocusTools } from './background';
import { rulesItem } from './store';
import { liveUsage } from './usage';

type Rule = chrome.declarativeNetRequest.Rule;

let dynamicRules: Rule[];
let getDynamicRules: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fakeBrowser.reset();
  dynamicRules = [];
  getDynamicRules = vi.fn(() => Promise.resolve(dynamicRules));
  Object.assign(fakeBrowser.declarativeNetRequest, {
    getDynamicRules,
    updateDynamicRules: vi.fn((options: chrome.declarativeNetRequest.UpdateRuleOptions) => {
      const remove = new Set(options.removeRuleIds ?? []);
      dynamicRules = [
        ...dynamicRules.filter((r) => !remove.has(r.id)),
        ...(options.addRules ?? []),
      ];
      return Promise.resolve();
    }),
  });
  Object.assign(fakeBrowser.scripting, {
    getRegisteredContentScripts: vi.fn(() => Promise.resolve([])),
    registerContentScripts: vi.fn(() => Promise.resolve()),
    unregisterContentScripts: vi.fn(() => Promise.resolve()),
  });
  Object.assign(fakeBrowser.permissions, {
    contains: vi.fn(() => Promise.resolve(true)),
    onAdded: { addListener: vi.fn() },
    onRemoved: { addListener: vi.fn() },
  });
});

const usage = { attendedMinutesToday: () => Promise.resolve(0) };

describe('registerFocusTools', () => {
  it('syncs on worker start, browser startup, install and rule changes', async () => {
    const settled = registerFocusTools({ usage });
    await settled();
    expect(getDynamicRules).toHaveBeenCalledTimes(1);
    await fakeBrowser.runtime.onStartup.trigger();
    await settled();
    await fakeBrowser.runtime.onInstalled.trigger({
      reason: 'update',
    } as chrome.runtime.InstalledDetails);
    await settled();
    expect(getDynamicRules).toHaveBeenCalledTimes(3);
    await rulesItem.setValue([
      { id: 'r1', domain: 'reddit.com', kind: 'block', enabled: true, createdAt: 0 },
    ]);
    await vi.waitFor(() => {
      expect(dynamicRules.map((r) => r.action.redirect?.extensionPath)).toEqual([
        expect.stringMatching(/^\/blocked\.html\?d=reddit\.com&r=block&n=[\w-]{36}$/),
      ]);
    });
  });
});

describe('limits on open tabs', () => {
  it('sends an open tab to the block page once live usage reaches the budget', async () => {
    const now = Date.now();
    const day = dayKey(now, Intl.DateTimeFormat().resolvedOptions().timeZone);
    const query = vi.fn(() =>
      Promise.resolve([
        { id: 1, url: 'https://www.youtube.com/watch?v=abc' },
        { id: 2, url: 'https://example.com/' },
      ] as chrome.tabs.Tab[]),
    );
    const update = vi.fn<(id: number, props: { url?: string }) => Promise<undefined>>(() =>
      Promise.resolve(undefined),
    );
    Object.assign(fakeBrowser.tabs, { query, update });
    await rulesItem.setValue([
      {
        id: 'l',
        domain: 'youtube.com',
        kind: 'limit',
        dailyMinutes: 20,
        enabled: true,
        createdAt: 0,
      },
    ]);
    // Ingest reports through this interface; here the reports are written directly.
    await liveUsage.addAttended('b1', [
      {
        domain: 'youtube.com',
        day,
        startedAt: now - 30 * 60_000,
        endedAt: now - 11 * 60_000,
        mode: 'watch',
      },
    ]);
    const settled = registerFocusTools({ usage: liveUsage });
    await settled();
    expect(update).not.toHaveBeenCalled();
    await liveUsage.addAttended('b2', [
      {
        domain: 'youtube.com',
        day,
        startedAt: now - 2 * 60_000,
        endedAt: now - 60_000,
        mode: 'watch',
      },
    ]);
    await fakeBrowser.alarms.onAlarm.trigger({
      name: 'focus-sync',
      scheduledTime: now,
      persistAcrossSessions: false,
    });
    await settled();
    expect(query).toHaveBeenLastCalledWith({ url: ['*://youtube.com/*', '*://*.youtube.com/*'] });
    expect(update.mock.calls.map(([id, props]) => [id, props.url])).toEqual([
      [
        1,
        expect.stringMatching(
          /^chrome-extension:\/\/test-extension-id\/blocked\.html\?d=youtube\.com&r=limit&m=20&n=[\w-]{36}$/,
        ),
      ],
    ]);
  });
});
