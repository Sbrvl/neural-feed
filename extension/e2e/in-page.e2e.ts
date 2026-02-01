import { expect, setSettings, test } from './fixtures';

// YouTube opens Shorts without loading a page; the e2e build is pre-granted youtube.com.
test('a feature block catches an in-page navigation', async ({ context, worker }) => {
  await setSettings(worker, { focusSwitches: ['feature.youtube.shorts'] });
  await expect
    .poll(() =>
      worker.evaluate(async () => (await chrome.declarativeNetRequest.getDynamicRules()).length),
    )
    .toBe(1);
  await context.route('https://www.youtube.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>Home</title><p>Home</p>' }),
  );
  const page = await context.newPage();
  await page.goto('https://www.youtube.com/');
  await page.evaluate(() => {
    history.pushState({}, '', '/shorts/abc');
  });
  await expect(page).toHaveURL(/^chrome-extension:\/\/[\w-]+\/blocked\.html\?/);
});
