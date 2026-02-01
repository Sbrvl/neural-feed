import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import type { Page, Worker } from '@playwright/test';
import { generateSyntheticData, syntheticRollups } from '@neuralfeed/core/fixtures/synthetic';
import { expect, setSettings, test } from './fixtures';

const require = createRequire(import.meta.url);
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const SHOTS = resolve(import.meta.dirname, '../.output/e2e-screens');

const TZ = 'Europe/Paris';
// Friday night of the fifth week, after the day's last record: the current week is in
// progress, the last one is closed.
const NOW = new Date('2026-12-18T22:45:00Z');
const DATA = generateSyntheticData({ start: '2026-11-16', days: 33, timeZone: TZ, seed: 7 });
const ROLLUPS = syntheticRollups(DATA);

const SETTINGS = {
  scope: 'feeds',
  // Only YouTube is granted in the e2e build; the rest are off, so no card asks for access.
  platforms: {
    youtube: true,
    tiktok: false,
    instagram: false,
    linkedin: false,
    x: false,
    reddit: false,
  },
  excludedDomains: [],
  excludedSensitive: ['banking', 'health', 'adult'],
  pausedUntil: null,
  bedtimeMinute: 23 * 60,
  timeZone: TZ,
};

/** Waits for the background's first-run write of the time zone, so it can't replace ours. */
async function settle(worker: Worker): Promise<void> {
  await expect
    .poll(() =>
      worker.evaluate(async () => {
        const { trackingSettings } = await chrome.storage.local.get('trackingSettings');
        return (trackingSettings as { timeZone?: string } | undefined)?.timeZone !== undefined;
      }),
    )
    .toBe(true);
}

/** Writes records straight into the extension's database, once the background has created it. */
async function seed(worker: Worker, records: Record<string, readonly unknown[]>): Promise<void> {
  await worker.evaluate(async (stores) => {
    for (let i = 0; i < 50; i++) {
      const dbs = await indexedDB.databases();
      if (dbs.some((d) => d.name === 'neuralfeed' && d.version === 4)) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const db = await new Promise<IDBDatabase>((ok, fail) => {
      const req = indexedDB.open('neuralfeed');
      req.onsuccess = () => {
        ok(req.result);
      };
      req.onerror = () => {
        fail(req.error ?? new Error('open failed'));
      };
    });
    const tx = db.transaction(Object.keys(stores), 'readwrite');
    for (const [name, values] of Object.entries(stores))
      for (const value of values) tx.objectStore(name).put(value);
    await new Promise<void>((ok, fail) => {
      tx.oncomplete = () => {
        ok();
      };
      tx.onerror = () => {
        fail(tx.error ?? new Error('write failed'));
      };
    });
    db.close();
  }, records);
}

async function open(page: Page, worker: Worker, route: string): Promise<void> {
  const id = new URL(worker.url()).host;
  await page.clock.setFixedTime(NOW);
  await page.goto(`chrome-extension://${id}/dashboard.html#/${route}`);
  await expect(page.locator('main h1').first()).toBeVisible();
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
}

async function axe(page: Page) {
  // Evaluated, not injected: the extension's CSP refuses inline scripts.
  await page.evaluate(AXE);
  return page.evaluate(async () => {
    const result = await (
      window as unknown as {
        axe: {
          run(
            ctx: Document,
            o: object,
          ): Promise<{ violations: { id: string; nodes: unknown[] }[] }>;
        };
      }
    ).axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'] });
    return result.violations.map((v) => `${v.id} (${String(v.nodes.length)})`);
  });
}

const ROUTES = [
  'today',
  'week',
  'week?w=2026-12-07',
  'week/modes',
  'week/focus',
  'week/topics',
  'week/weeks',
  'feeds',
  'feeds/youtube',
  'feeds/creators',
  'feeds/formats',
  'feeds/hours',
  'feeds/sessions',
  'sites',
  'limits',
  'settings',
  'share',
];

test.describe('dashboard with five weeks of data', () => {
  test.beforeEach(async ({ worker }) => {
    await settle(worker);
    await setSettings(worker, { trackingSettings: SETTINGS });
    await seed(worker, {
      items: DATA.items,
      impressions: DATA.impressions,
      sessions: DATA.sessions,
      visits: DATA.visits,
      daily: ROLLUPS,
    });
  });

  test('every route renders and passes axe', async ({ context, worker }) => {
    const page = await context.newPage();
    const failures: string[] = [];
    for (const route of ROUTES) {
      await open(page, worker, route);
      const violations = await axe(page);
      if (violations.length > 0) failures.push(`${route}: ${violations.join(', ')}`);
    }
    expect(failures).toEqual([]);
  });

  test('Today shows the day and its stretches', async ({ context, worker }) => {
    const page = await context.newPage();
    await open(page, worker, 'today');
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
    await expect(page.getByText('Active share').first()).toBeVisible();
    await expect(page.locator('.span-row').first()).toBeVisible();
  });

  test('a past week reads out and the stepper moves between weeks', async ({ context, worker }) => {
    const page = await context.newPage();
    await open(page, worker, 'week?w=2026-12-07');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/7 – 13 Dec/);
    await page.getByRole('link', { name: 'Next week' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/14 – 20 Dec/);
    await expect(page.getByRole('link', { name: 'Next week' })).toHaveCount(0);
  });

  test('number keys switch views', async ({ context, worker }) => {
    const page = await context.newPage();
    await open(page, worker, 'today');
    await page.keyboard.press('4');
    await expect(page.getByRole('heading', { level: 1, name: 'Feeds' })).toBeVisible();
    await page.keyboard.press('6');
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  });

  test('screenshots for the PR, compared by eye with the prototype key shots', async ({
    context,
    worker,
  }) => {
    test.skip(!process.env.SHOTS, 'Set SHOTS=1 to write the review screenshots');
    const page = await context.newPage();
    for (const [w, h] of [
      [1440, 900],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      for (const scheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
        for (const route of [
          'today',
          'week',
          'week?w=2026-12-07',
          'feeds',
          'feeds/sessions',
          'sites',
          'limits',
          'settings',
          'share',
        ]) {
          await open(page, worker, route);
          await page.screenshot({
            path: `${SHOTS}/${route.replace(/[/?=]/g, '-')}-${scheme}-${String(w)}.png`,
            fullPage: true,
          });
        }
      }
    }
  });

  test('delete everything clears records, rules, alarms and settings', async ({
    context,
    worker,
  }) => {
    await worker.evaluate(async () => {
      await chrome.storage.local.set({ focusRules: [{ id: 'r', domain: 'x.com' }] });
      await chrome.storage.session.set({ e2eSession: true });
      await chrome.alarms.create('nudges:snooze:e2e', { when: Date.now() + 3_600_000 });
      await chrome.declarativeNetRequest.updateDynamicRules({
        addRules: [
          {
            id: 9_999,
            priority: 1,
            action: { type: chrome.declarativeNetRequest.RuleActionType.BLOCK },
            condition: {
              urlFilter: '||x.com',
              resourceTypes: [chrome.declarativeNetRequest.ResourceType.MAIN_FRAME],
            },
          },
        ],
      });
    });
    const page = await context.newPage();
    await open(page, worker, 'settings');
    await page.getByRole('button', { name: 'Delete everything' }).click();
    const dialog = page.getByRole('dialog', { name: 'Delete everything?' });
    await expect(dialog.getByText('In your Mac app')).toBeVisible();
    await dialog.getByLabel('Type delete to confirm').fill('delete');
    await dialog.getByRole('button', { name: 'Delete everything' }).click();
    await expect(page.getByText('Everything was deleted')).toBeVisible();
    await expect(dialog).toBeHidden();

    const left = await worker.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((ok, fail) => {
        const req = indexedDB.open('neuralfeed');
        req.onsuccess = () => {
          ok(req.result);
        };
        req.onerror = () => {
          fail(req.error ?? new Error('open failed'));
        };
      });
      const names = [...db.objectStoreNames];
      const tx = db.transaction(names, 'readonly');
      const counts = await Promise.all(
        names.map(
          (name) =>
            new Promise<number>((ok) => {
              const req = tx.objectStore(name).count();
              req.onsuccess = () => {
                ok(req.result);
              };
            }),
        ),
      );
      db.close();
      return {
        records: counts.reduce((a, b) => a + b, 0),
        rules: (await chrome.declarativeNetRequest.getDynamicRules()).length,
        nudgeAlarms: (await chrome.alarms.getAll()).filter((a) => a.name.startsWith('nudges:'))
          .length,
        focusRules: 'focusRules' in (await chrome.storage.local.get('focusRules')),
        session: 'e2eSession' in (await chrome.storage.session.get('e2eSession')),
      };
    });
    expect(left).toEqual({
      records: 0,
      rules: 0,
      nudgeAlarms: 0,
      focusRules: false,
      session: false,
    });
  });
});

test.describe('dashboard with nothing recorded', () => {
  test('Today and Week show their empty states, and pass axe', async ({ context, worker }) => {
    await settle(worker);
    await setSettings(worker, { trackingSettings: SETTINGS });
    const page = await context.newPage();
    await open(page, worker, 'today');
    await expect(page.getByText('Nothing recorded yet today')).toBeVisible();
    expect(await axe(page)).toEqual([]);
    await open(page, worker, 'week');
    await expect(page.getByText('Your first readout is on its way')).toBeVisible();
    expect(await axe(page)).toEqual([]);
    if (process.env.SHOTS)
      await page.screenshot({ path: `${SHOTS}/week-empty-light-1440.png`, fullPage: true });
  });
});
