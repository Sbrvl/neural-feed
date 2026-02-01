import { DEMO_SETUP, expect, setSettings, test } from './fixtures';

test('a fresh popup offers to start and explains where sessions run', async ({
  worker,
  openPage,
}) => {
  await setSettings(worker, DEMO_SETUP);
  const popup = await openPage('popup.html');
  await expect(popup.getByText('Demo')).toBeVisible();
  // The popup tab itself is the active tab, which is not a supported site.
  await popup.getByRole('button', { name: /Start session/ }).click();
  await expect(popup.getByRole('alert')).toContainText(
    'Open Instagram, TikTok or YouTube Shorts in this tab first.',
  );
});

test('the popup shows a session error with a way to fix it', async ({ worker, openPage }) => {
  await setSettings(worker, DEMO_SETUP);
  await worker.evaluate(async () => {
    await chrome.storage.session.set({
      state: {
        status: 'idle',
        lastSessionId: null,
        endReason: 'captureError',
        error: {
          message: 'Your server rejected the API key. Check it in Options.',
          fix: 'openOptions',
        },
      },
    });
  });
  const popup = await openPage('popup.html');
  await expect(popup.getByRole('alert')).toContainText('Your server rejected the API key.');
  await expect(popup.getByRole('button', { name: 'Open options' })).toBeVisible();
});

test('the popup shows the last session once there is history', async ({ worker, openPage }) => {
  await setSettings(worker, DEMO_SETUP);
  const dashboard = await openPage('dashboard.html');
  await dashboard.getByRole('button', { name: 'Load sample history' }).click();
  await expect(dashboard.locator('.big-number')).toBeVisible();
  const popup = await openPage('popup.html');
  await expect(popup.getByText(/Last session · TikTok/)).toBeVisible();
  await expect(popup.getByText('vs your usual')).toBeVisible();
});
