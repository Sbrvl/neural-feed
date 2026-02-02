// Renders the extension's pages in demo mode, light and dark, for pull requests and docs.
// Usage: pnpm build && pnpm screenshots [output-dir]
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const extension = resolve(import.meta.dirname, '../.output/chrome-mv3');
const out = resolve(process.argv[2] ?? resolve(import.meta.dirname, '../../docs/screenshots'));

async function open(context, id, path, width, height) {
  const page = await context.newPage();
  await page.setViewportSize({ width, height });
  await page.goto(`chrome-extension://${id}/${path}`);
  return page;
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

  const dashboard = await open(context, id, 'dashboard.html', 1280, 800);
  await dashboard.getByRole('button', { name: 'Load sample history' }).click();
  await dashboard.getByText('vs your usual, last session').waitFor();
  await dashboard.waitForTimeout(600);
  await dashboard.screenshot({ path: `${out}/dashboard-${scheme}.png` });
  await dashboard.locator('#sessions').scrollIntoViewIfNeeded();
  await dashboard.keyboard.press('j');
  await dashboard.waitForTimeout(400);
  await dashboard.screenshot({ path: `${out}/dashboard-clip-${scheme}.png` });

  const popup = await open(context, id, 'popup.html', 360, 600);
  await popup.getByText('vs your usual').waitFor();
  await popup.waitForTimeout(400);
  await popup.locator('main').screenshot({ path: `${out}/popup-${scheme}.png` });

  /* global chrome -- this callback runs inside the extension's service worker. */
  await worker.evaluate(async (startedAt) => {
    await chrome.storage.session.set({
      state: {
        status: 'recording',
        sessionId: 'sample-session-5',
        tabId: 1,
        platform: 'tiktok',
        startedAt,
        clipId: 'shot',
        streamId: 'shot',
        clipCount: 8,
        error: null,
      },
    });
  }, Date.now() - 187_000);
  await popup.reload();
  await popup.getByText('Recording').waitFor();
  await popup.waitForTimeout(400);
  await popup.locator('main').screenshot({ path: `${out}/popup-recording-${scheme}.png` });

  const onboarding = await open(context, id, 'onboarding.html', 960, 720);
  await onboarding.getByRole('button', { name: 'Continue' }).click();
  await onboarding.waitForTimeout(400);
  await onboarding.screenshot({ path: `${out}/onboarding-${scheme}.png` });

  await context.close();
}

await mkdir(out, { recursive: true });
for (const scheme of ['light', 'dark']) await shootScheme(scheme);
