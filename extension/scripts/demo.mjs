// Records the main flow in demo mode and turns it into docs/screenshots/demo.gif.
// Usage: pnpm build && pnpm demo   (needs ffmpeg on PATH)
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const extension = resolve(import.meta.dirname, '../.output/chrome-mv3');
const gif = resolve(import.meta.dirname, '../../docs/screenshots/demo.gif');
const size = { width: 1200, height: 750 };
const videoDir = await mkdtemp(join(tmpdir(), 'neuralfeed-demo-'));

const context = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  viewport: size,
  recordVideo: { dir: videoDir, size },
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
});
const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
const id = new URL(worker.url()).host;
const page = context.pages()[0] ?? (await context.newPage());
const pause = (ms) => page.waitForTimeout(ms);
const go = (path) => page.goto(`chrome-extension://${id}/${path}`);

// Onboarding: what it shows, consent, demo mode.
await go('onboarding.html');
await pause(1800);
await page.getByRole('button', { name: 'Continue' }).click();
await pause(1500);
await page.getByRole('checkbox').check();
await pause(600);
await page.getByRole('button', { name: 'Continue' }).click();
await pause(1200);
await page.getByRole('radio', { name: /Demo mode/ }).check();
await pause(600);
await page.getByRole('button', { name: 'Finish' }).click();
await pause(1500);
await page.getByRole('button', { name: 'Open dashboard' }).click();
await page.getByRole('button', { name: 'Load sample history' }).waitFor();
await pause(1000);
await page.getByRole('button', { name: 'Load sample history' }).click();
await page.locator('.big-number').waitFor();
await pause(2000);

// The popup, centred as it would sit under the toolbar button.
await go('popup.html');
await page.addStyleTag({
  content:
    'html { background: #e8e4dc } body { width: 360px; margin: 48px auto; box-shadow: 0 12px 40px rgb(0 0 0 / 12%); border-radius: 12px; overflow: hidden }',
});
await page.getByText('vs your usual').waitFor();
await pause(2500);

// Dashboard: trend, sessions, then the clip panel with j.
await go('dashboard.html');
await page.locator('.big-number').waitFor();
await pause(1500);
await page.locator('#trend').scrollIntoViewIfNeeded();
await page.mouse.wheel(0, 300);
await pause(1500);
await page.locator('#session').evaluate((section) => {
  section.scrollIntoView({ behavior: 'smooth' });
});
await pause(1800);
await page.keyboard.press('j');
await pause(1800);
await page.keyboard.press('j');
await pause(1500);
await page.keyboard.press('j');
await pause(1800);
await page.keyboard.press('Escape');
await pause(800);

const video = await page.video()?.path();
await context.close();
if (!video) throw new Error('Playwright did not record a video.');
execFileSync('ffmpeg', [
  '-y',
  '-loglevel',
  'error',
  '-i',
  video,
  '-vf',
  'fps=12,scale=900:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer:bayer_scale=4',
  gif,
]);
await rm(videoDir, { recursive: true });
