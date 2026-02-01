import { resolve } from 'node:path';
import { test as base, chromium } from '@playwright/test';
import type { BrowserContext, Worker } from '@playwright/test';

const EXTENSION = resolve(import.meta.dirname, '../.output/chrome-mv3-e2e');

interface Fixtures {
  context: BrowserContext;
  worker: Worker;
}

export const test = base.extend<Fixtures>({
  // eslint-disable-next-line no-empty-pattern -- Playwright reads fixture dependencies from this.
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
    });
    await use(context);
    await context.close();
  },
  worker: async ({ context }, use) => {
    await use(context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker')));
  },
});

export { expect } from '@playwright/test';

/** Writes extension settings the way the extension's own pages would. */
export async function setSettings(worker: Worker, values: Record<string, unknown>): Promise<void> {
  await worker.evaluate(async (items) => {
    await chrome.storage.local.set(items);
  }, values);
}
