import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { test as base, chromium } from '@playwright/test';
import type { BrowserContext, Page, Worker } from '@playwright/test';

const EXTENSION = resolve(import.meta.dirname, '../.output/chrome-mv3-e2e');

/** Chrome derives an unpacked extension's ID from its absolute path. */
function extensionIdFor(path: string): string {
  const hex = createHash('sha256').update(path).digest('hex').slice(0, 32);
  return hex.replace(/./g, (digit) => String.fromCharCode(97 + parseInt(digit, 16)));
}

interface Fixtures {
  context: BrowserContext;
  worker: Worker;
  extensionId: string;
  /** Opens one of the extension's pages in a new tab. */
  openPage: (path: string) => Promise<Page>;
}

export const test = base.extend<Fixtures>({
  // eslint-disable-next-line no-empty-pattern -- Playwright reads fixture dependencies from this.
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      args: [
        `--disable-extensions-except=${EXTENSION}`,
        `--load-extension=${EXTENSION}`,
        // Tab capture needs a toolbar click or shortcut, which a headless browser can't give.
        // Allowlisting the extension lifts that check, so a session can start from the popup.
        `--allowlisted-extension-id=${extensionIdFor(EXTENSION)}`,
      ],
    });
    await use(context);
    await context.close();
  },
  worker: async ({ context }, use) => {
    await use(context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker')));
  },
  extensionId: async ({ worker }, use) => {
    const id = new URL(worker.url()).host;
    if (id !== extensionIdFor(EXTENSION)) {
      throw new Error(`Extension loaded as ${id}, not the allowlisted ID; tab capture will fail.`);
    }
    await use(id);
  },
  openPage: async ({ context, extensionId }, use) => {
    await use(async (path) => {
      const page = await context.newPage();
      await page.goto(`chrome-extension://${extensionId}/${path}`);
      return page;
    });
  },
});

export { expect } from '@playwright/test';

/** Writes extension settings the way the onboarding flow would. */
export async function setSettings(worker: Worker, values: Record<string, unknown>): Promise<void> {
  await worker.evaluate(async (items) => {
    await chrome.storage.local.set(items);
  }, values);
}

export const DEMO_SETUP = { consentAcceptedAt: 1, onboardingDone: true, mode: 'demo' };
