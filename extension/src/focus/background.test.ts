import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { registerFocusTools } from './background';
import { rulesItem } from './store';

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
        '/blocked.html?d=reddit.com&r=block',
      ]);
    });
  });
});
