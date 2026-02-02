import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { desktopConnected, desktopWipePending } from '../bridge/status';
import { NUDGE_ALARM_PREFIX } from '../nudges/background';
import { openDatabase, type Database } from '../storage/db';
import { deleteEverything } from './wipe';

type Rule = chrome.declarativeNetRequest.Rule;

let db: Database;
let rules: Rule[];

beforeEach(async () => {
  fakeBrowser.reset();
  db = await openDatabase(`wipe-${crypto.randomUUID()}`);
  rules = [{ id: 7, priority: 1, action: { type: 'block' }, condition: { urlFilter: 'x.com' } }];
  Object.assign(fakeBrowser.declarativeNetRequest, {
    getDynamicRules: vi.fn(() => Promise.resolve(rules)),
    updateDynamicRules: vi.fn(
      ({ removeRuleIds = [] }: chrome.declarativeNetRequest.UpdateRuleOptions) => {
        rules = rules.filter((rule) => !removeRuleIds.includes(rule.id));
        return Promise.resolve();
      },
    ),
  });
});

async function seed(): Promise<void> {
  await db.put('daily', { day: '2026-12-19', scope: 'browser' } as never);
  await browser.storage.local.set({ focusRules: [{ domain: 'x.com' }] });
  await browser.storage.session.set({ focusNonce: 'n' });
  await browser.alarms.create(`${NUDGE_ALARM_PREFIX}snooze:a`, { when: Date.now() + 60_000 });
  await browser.alarms.create('neuralfeed-retention', { when: Date.now() + 60_000 });
  await desktopConnected.setValue(true);
}

describe('deleteEverything', () => {
  it('asks the app first, then clears records, rules, nudge alarms, session and settings', async () => {
    await seed();
    const order: string[] = [];
    const result = await deleteEverything({
      db: Promise.resolve(db),
      wipeDesktop: async () => {
        order.push(`app, local records left: ${await db.count('daily')}`);
        return 'wiped';
      },
    });
    expect(result).toEqual({ desktop: 'wiped' });
    expect(order).toEqual(['app, local records left: 1']);
    expect(await db.count('daily')).toBe(0);
    expect(rules).toEqual([]);
    expect((await browser.alarms.getAll()).map((alarm) => alarm.name)).toEqual([
      'neuralfeed-retention',
    ]);
    expect(await browser.storage.session.get(null)).toEqual({});
    expect(await browser.storage.local.get('focusRules')).toEqual({});
    // The open connection is not user data.
    expect(await desktopConnected.getValue()).toBe(true);
    expect(await desktopWipePending.getValue()).toBe(false);
  });

  it('keeps the queued wipe for the next connection', async () => {
    await seed();
    await deleteEverything({
      db: Promise.resolve(db),
      wipeDesktop: () => Promise.resolve('queued'),
    });
    expect(await desktopWipePending.getValue()).toBe(true);
  });

  it('fails without touching anything when the app wipe fails', async () => {
    await seed();
    await expect(
      deleteEverything({
        db: Promise.resolve(db),
        wipeDesktop: () => Promise.reject(new Error('storage full')),
      }),
    ).rejects.toThrow('storage full');
    expect(await db.count('daily')).toBe(1);
  });
});
