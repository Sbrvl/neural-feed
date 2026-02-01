import type { Page } from '@playwright/test';
import { DEMO_SETUP, expect, setSettings, test } from './fixtures';

async function withSampleHistory(page: Page) {
  await page.getByRole('button', { name: 'Load sample history' }).click();
  await expect(page.locator('.big-number')).toBeVisible();
}

const index = (page: Page) => page.getByRole('navigation', { name: 'Sections' });

test('the index lists only the sections on the page', async ({ worker, openPage }) => {
  await setSettings(worker, DEMO_SETUP);
  const page = await openPage('dashboard.html');
  await expect(page.getByRole('heading', { name: 'No sessions yet' })).toBeVisible();
  await expect(index(page).getByRole('link')).toHaveText(['Overview', 'About the model']);
  await withSampleHistory(page);
  await expect(index(page).getByRole('link')).toHaveText([
    'Overview',
    'Trend',
    'Sessions',
    'Session detail',
    'About the model',
    'Data',
  ]);
});

test('keyboard shortcuts open and close the clip panel and the help', async ({
  worker,
  openPage,
}) => {
  await setSettings(worker, DEMO_SETUP);
  const page = await openPage('dashboard.html');
  await withSampleHistory(page);

  await page.keyboard.press('j');
  const panel = page.getByRole('dialog', { name: /Clip 1/ });
  await expect(panel).toBeVisible();
  await expect(page.locator('#clip-title')).toBeFocused();
  await page.keyboard.press('j');
  await expect(page.getByRole('dialog', { name: /Clip 2/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.keyboard.press('Shift+Slash');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.keyboard.press('/');
  await expect(page.getByPlaceholder('Search by day, platform or profile')).toBeFocused();
});

test('filters narrow the sessions and can be cleared', async ({ worker, openPage }) => {
  await setSettings(worker, DEMO_SETUP);
  const page = await openPage('dashboard.html');
  await withSampleHistory(page);
  const count = page.locator('.session-count');
  await expect(count).toHaveText('6 sessions');
  await page.getByRole('button', { name: 'TikTok', exact: true }).click();
  await expect(count).toContainText('3 sessions');
  await expect(page.locator('#session')).toContainText('TikTok');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(count).toHaveText('6 sessions');
});

test('delete everything empties the history after a danger confirm', async ({
  worker,
  openPage,
}) => {
  await setSettings(worker, DEMO_SETUP);
  const page = await openPage('dashboard.html');
  await withSampleHistory(page);
  await page.getByRole('button', { name: 'Delete everything' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete everything?' });
  await expect(confirm).toContainText('47 results');
  await confirm.getByRole('button', { name: 'Delete 47 results' }).click();
  await expect(page.getByRole('heading', { name: 'No sessions yet' })).toBeVisible();
  await expect(page.locator('#data')).toHaveCount(0);
});

test('at 390 px the index becomes a top bar and nothing scrolls sideways', async ({
  worker,
  openPage,
}) => {
  await setSettings(worker, DEMO_SETUP);
  const page = await openPage('dashboard.html');
  await page.setViewportSize({ width: 390, height: 844 });
  await withSampleHistory(page);
  const bar = await index(page).boundingBox();
  expect(bar?.width).toBeGreaterThan(380);
  expect(bar?.height).toBeLessThan(80);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
