// Mac app screens (D44) at a 1440 x 900 desktop, light and dark.
// Usage: pnpm dev (in another shell), then: node scripts/mac-shots.mjs <round> [baseUrl]
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const round = process.argv[2] ?? '1';
const base = process.argv[3] ?? 'http://localhost:5191/';
const out = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'screenshots', 'round-' + round);

export const MAC = [
  ['mac-today', '/mac/today'],
  ['mac-week', '/mac/week'],
  ['mac-week-last', '/mac/week/50'],
  ['mac-focus', '/mac/focus'],
  ['mac-settings', '/mac/settings'],
  ['mac-settings-tracking', '/mac/settings/tracking'],
  ['mac-menubar', '/mac/menubar'],
  ['mac-notifications', '/mac/notifications'],
  ['mac-icon', '/mac/icon'],
  ...[1, 2, 3].map((n) => ['mac-welcome-' + n, '/mac/welcome/' + n]),
];

await mkdir(out, { recursive: true });
const browser = await chromium.launch();
// The app window at full size on a 1440 desktop, and at 1100 px wide on a smaller screen.
const SIZES = [
  { tag: '1440', width: 1440, height: 900, only: null },
  { tag: '1100', width: 1196, height: 820, only: ['mac-today', 'mac-week', 'mac-focus', 'mac-settings'] },
];
for (const size of SIZES)
for (const theme of ['light', 'dark']) {
  const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: 1, colorScheme: theme, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  for (const [name, route] of MAC.filter(([n]) => !size.only || size.only.includes(n))) {
    await page.goto(base + '#' + route + '?capture&theme=' + theme);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(250);
    await page.screenshot({ path: resolve(out, `${name}-${theme}-${size.tag}.png`), fullPage: true });
  }
  await ctx.close();
}
await browser.close();
console.log('saved to ' + out);
