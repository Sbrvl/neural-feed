// Motion check with reduced motion OFF: filmstrips of the animated moments, plus dialog states.
// Usage: pnpm dev (in another shell), then: node scripts/motion.mjs <round> [baseUrl]
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const round = process.argv[2] ?? '1';
const base = process.argv[3] ?? 'http://localhost:5191/';
const out = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'screenshots', 'motion-' + round);
await mkdir(out, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light', reducedMotion: 'no-preference' });
const page = await ctx.newPage();
const shot = (name, clip) => page.screenshot({ path: resolve(out, name + '.png'), clip });
const strip = async (name, route, times, clip, before) => {
  await page.goto(base + '#' + route + (route.includes('?') ? '&' : '?') + 'theme=light');
  await page.evaluate(() => document.fonts.ready);
  if (before) await before();
  const t0 = Date.now();
  for (const t of times) {
    await page.waitForTimeout(Math.max(0, t - (Date.now() - t0)));
    await shot(`${name}-${String(t).padStart(4, '0')}ms`, clip);
  }
};

const card = { x: 400, y: 80, width: 640, height: 560 };
await strip('onboarding-1', '/onboarding/1', [0, 300, 600, 900, 1300], card);
await strip('onboarding-3', '/onboarding/3', [100, 1400, 1650, 1900, 2400], card);
await strip('block', '/block/site', [0, 1250, 2500, 3750, 5300], { x: 420, y: 120, width: 600, height: 620 });
await strip('popup-unfurl', '/popup', [0, 120, 240, 480], { x: 0, y: 80, width: 900, height: 820 }, async () => {
  await page.waitForTimeout(300);
  await page.click('.toolbar-ring');
});
await strip('today-scrub', '/today', [0, 100, 220], { x: 232, y: 120, width: 1208, height: 460 }, async () => {
  await page.waitForTimeout(1200);
  const box = await page.locator('.hero-strip .daystrip svg').boundingBox();
  await page.mouse.move(box.x + box.width * 0.12, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.3, box.y + 20, { steps: 6 });
  await page.mouse.up();
});
// Keyboard: focus a span and show its tooltip.
await page.goto(base + '#/week?theme=light');
await page.waitForTimeout(1200);
await page.locator('.weekstrips rect[tabindex="0"]').focus();
await page.keyboard.press('ArrowRight');
await page.keyboard.press('ArrowDown');
await shot('week-keyboard', { x: 232, y: 0, width: 1208, height: 900 });
// Dialogs.
await page.goto(base + '#/focus?theme=light');
await page.waitForTimeout(600);
await page.getByRole('button', { name: 'Add a rule' }).click();
await page.locator('#rule-domain').fill('you');
await page.waitForTimeout(400);
await shot('dialog-add-rule');
await page.goto(base + '#/settings?theme=light');
await page.waitForTimeout(600);
await page.getByRole('button', { name: 'Add a reminder' }).click();
await page.waitForTimeout(400);
await shot('dialog-add-reminder');
await browser.close();
console.log('saved to ' + out);
