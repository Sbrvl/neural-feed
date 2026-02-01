// Screenshots every prototype screen in light and dark at 1440 and 390 px.
// Usage: pnpm dev (in another shell), then: node scripts/screenshots.mjs <round> [baseUrl]
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const round = process.argv[2] ?? '1';
const base = process.argv[3] ?? 'http://localhost:5191/';
const only = process.argv[4];
const out = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'screenshots', 'round-' + round);

export const SCREENS = [
  ['today', '/today'],
  ['week', '/week'],
  ['week-last', '/week/50'],
  ['week-modes', '/week/modes'],
  ['week-focus', '/week/focus'],
  ['week-topics', '/week/topics'],
  ['sites', '/sites'],
  ['feeds', '/feeds'],
  ['feeds-linkedin', '/feeds/linkedin'],
  ['feeds-hours', '/feeds/hours'],
  ['feeds-sessions', '/feeds/sessions'],
  ['feeds-creators', '/feeds/creators'],
  ['feeds-formats', '/feeds/formats'],
  ['focus', '/focus'],
  ['settings', '/settings'],
  ['today-first-week', '/today?state=first-week'],
  ['today-mac-connected', '/today?mac-connected'],
  ['state-four-weeks', '/week?state=four-weeks'],
  ['state-first-week', '/week?state=first-week'],
  ['state-empty', '/week?state=empty'],
  ['state-loading', '/week?state=loading'],
  ['state-error', '/week?state=error'],
  ['popup', '/popup'],
  ['onboarding-1', '/onboarding/1'],
  ['onboarding-2', '/onboarding/2'],
  ['onboarding-3', '/onboarding/3'],
  ['nudge', '/nudge'],
  ['notifications', '/notifications'],
  ['block', '/block'],
  ['block-reels', '/block/reels'],
  ['share', '/share'],
  ['system', '/system'],
  ['index', '/'],
];

const CARDS = [
  ['share-card-1200x630', '/share/card/landscape', 1200, 630],
  ['share-card-1080x1350', '/share/card/portrait', 1080, 1350],
];

await mkdir(out, { recursive: true });
const browser = await chromium.launch();
for (const theme of ['light', 'dark']) {
  for (const width of [1440, 390]) {
    const ctx = await browser.newContext({
      viewport: { width, height: width === 390 ? 844 : 900 },
      deviceScaleFactor: width === 390 ? 2 : 1,
      colorScheme: theme,
      reducedMotion: 'reduce',
    });
    const page = await ctx.newPage();
    for (const [name, route] of SCREENS) {
      if (only && !name.startsWith(only)) continue;
      const sep = route.includes('?') ? '&' : '?';
      await page.goto(base + '#' + route + sep + 'capture&theme=' + theme);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(250);
      await page.screenshot({ path: resolve(out, `${name}-${theme}-${width}.png`), fullPage: true });
    }
    await ctx.close();
  }
  const ctx = await browser.newContext({ colorScheme: theme, reducedMotion: 'reduce', deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  for (const [name, route, w, h] of CARDS) {
    if (only && !name.startsWith(only)) continue;
    await page.setViewportSize({ width: w, height: h });
    await page.goto(base + '#' + route + '?capture&theme=' + theme);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(250);
    await page.screenshot({ path: resolve(out, `${name}-${theme}.png`), clip: { x: 0, y: 0, width: w, height: h } });
  }
  await ctx.close();
}
await browser.close();
console.log('saved to ' + out);
