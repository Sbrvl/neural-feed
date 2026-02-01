import { expect, setSettings, test } from './fixtures';

// The e2e build is pre-granted youtube.com; the redirect happens before any request is sent.
test('a blocked site opens the block page through the dynamic URL, with the override after a pause', async ({
  context,
  worker,
}) => {
  await setSettings(worker, {
    focusRules: [{ id: 'r1', domain: 'youtube.com', kind: 'block', enabled: true, createdAt: 1 }],
  });
  await expect
    .poll(() =>
      worker.evaluate(async () => (await chrome.declarativeNetRequest.getDynamicRules()).length),
    )
    .toBe(1);
  const page = await context.newPage();
  await page.goto('https://www.youtube.com/watch?v=abc').catch(() => undefined);
  await expect(page).toHaveURL(
    /^chrome-extension:\/\/[\w-]+\/blocked\.html\?d=youtube\.com&r=block&n=/,
  );
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('You blocked youtube.com.');
  const open = page.getByRole('button', { name: 'Open for 5 minutes' });
  await expect(open).toBeDisabled();
  await expect(open).toBeEnabled({ timeout: 8_000 });
});
