// Renders the extension's pages in demo mode, light and dark, for pull requests and docs.
// Usage: pnpm build && pnpm screenshots [output-dir]
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const extension = resolve(import.meta.dirname, '../.output/chrome-mv3');
const out = resolve(process.argv[2] ?? resolve(import.meta.dirname, '../../docs/screenshots'));

async function open(context, id, path, width, height) {
  const page = await context.newPage();
  await page.setViewportSize({ width, height });
  await page.goto(`chrome-extension://${id}/${path}`);
  return page;
}

/* global chrome -- these callbacks run inside the extension's service worker. */
async function setSession(worker, state) {
  await worker.evaluate(async (value) => {
    await chrome.storage.session.set({ state: value });
  }, state);
}

async function onboarding(context, id, scheme) {
  const page = await open(context, id, 'onboarding.html', 960, 720);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/onboarding-${scheme}.png` });
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Finish' }).click();
  await page.getByText('You are set').waitFor();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/onboarding-done-${scheme}.png` });
  await page.close();
}

async function dashboard(context, id, scheme) {
  const page = await open(context, id, 'dashboard.html', 1280, 800);
  await page.getByRole('button', { name: 'Load sample history' }).waitFor();
  if (scheme === 'light') await page.screenshot({ path: `${out}/dashboard-empty-${scheme}.png` });
  await page.getByRole('button', { name: 'Load sample history' }).click();
  await page.locator('.big-number').waitFor();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}/dashboard-${scheme}.png` });
  await page.locator('#sessions').scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/dashboard-sessions-${scheme}.png` });
  await page.keyboard.press('j');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/dashboard-clip-${scheme}.png` });
  await page.keyboard.press('Escape');
  if (scheme === 'light') {
    await page.locator('#data').scrollIntoViewIfNeeded();
    await page.getByRole('button', { name: 'Delete everything' }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${out}/dashboard-delete-${scheme}.png` });
    await page.keyboard.press('Escape');
    const mobile = await open(context, id, 'dashboard.html', 390, 844);
    await mobile.locator('.big-number').waitFor();
    await mobile.waitForTimeout(600);
    await mobile.screenshot({ path: `${out}/dashboard-mobile-${scheme}.png`, fullPage: true });
    await mobile.close();
  }
  await page.close();
}

async function popup(context, id, worker, scheme) {
  const page = await open(context, id, 'popup.html', 360, 600);
  await page.getByText('vs your usual').waitFor();
  await page.waitForTimeout(400);
  await page.locator('main').screenshot({ path: `${out}/popup-${scheme}.png` });
  await setSession(worker, {
    status: 'recording',
    sessionId: 'sample-session-5',
    tabId: 1,
    platform: 'tiktok',
    startedAt: Date.now() - 187_000,
    clipId: 'shot',
    streamId: 'shot',
    clipCount: 8,
    error: null,
  });
  await page.reload();
  await page.getByText('Recording').waitFor();
  await page.waitForTimeout(400);
  await page.locator('main').screenshot({ path: `${out}/popup-recording-${scheme}.png` });
  await setSession(worker, {
    status: 'idle',
    lastSessionId: 'sample-session-5',
    endReason: 'user',
    error: {
      message: 'Your server rejected the API key. Check it in Options.',
      fix: 'openOptions',
    },
  });
  await page.reload();
  await page.getByRole('alert').waitFor();
  await page.waitForTimeout(300);
  await page.locator('main').screenshot({ path: `${out}/popup-error-${scheme}.png` });
  await setSession(worker, { status: 'idle', lastSessionId: null, endReason: null, error: null });
  await page.close();
}

async function shootScheme(scheme) {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    colorScheme: scheme,
    deviceScaleFactor: 2,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const id = new URL(worker.url()).host;
  await onboarding(context, id, scheme);
  await dashboard(context, id, scheme);
  await popup(context, id, worker, scheme);
  await context.close();
}

await mkdir(out, { recursive: true });
for (const scheme of ['light', 'dark']) await shootScheme(scheme);
