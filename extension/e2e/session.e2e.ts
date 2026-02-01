import { expect, setSettings, test } from './fixtures';
import { SERVICE_KEY, SERVICE_URL } from './service';

// A stand-in for a YouTube Short: the content script runs on it because the URL matches.
const SHORT_PAGE = `<!doctype html><title>Short</title>
<canvas id="c" width="320" height="568"></canvas>
<script>
  const ctx = document.getElementById('c').getContext('2d');
  let hue = 0;
  (function draw() {
    hue = (hue + 3) % 360;
    ctx.fillStyle = 'hsl(' + hue + ' 70% 50%)';
    ctx.fillRect(0, 0, 320, 568);
    requestAnimationFrame(draw);
  })();
</script>`;

test('a server session records a clip, the service analyses it and the dashboard shows it', async ({
  context,
  worker,
  extensionId,
  openPage,
}) => {
  await setSettings(worker, {
    consentAcceptedAt: 1,
    onboardingDone: true,
    mode: 'server',
    serverUrl: SERVICE_URL,
    apiKey: SERVICE_KEY,
  });
  await context.route('https://www.youtube.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: SHORT_PAGE }),
  );
  const short = await context.newPage();
  await short.goto('https://www.youtube.com/shorts/e2eClip01');
  await short.bringToFront();

  // The popup opens in its own window, so the Short stays the active tab, as when the
  // toolbar popup is open. Clicking the real toolbar button is not possible headless.
  const popupOpened = context.waitForEvent('page');
  await worker.evaluate(async (id) => {
    await chrome.windows.create({
      url: `chrome-extension://${id}/popup.html`,
      type: 'popup',
      focused: false,
    });
  }, extensionId);
  const popup = await popupOpened;
  await worker.evaluate(async () => {
    const [browserWindow] = await chrome.windows.getAll({ windowTypes: ['normal'] });
    if (browserWindow?.id === undefined) throw new Error('The browser window is gone.');
    await chrome.windows.update(browserWindow.id, { focused: true });
  });

  await popup.getByRole('button', { name: /Start session/ }).click();
  await expect(popup.getByText(/Recording/)).toBeVisible();
  await popup.waitForTimeout(3_000);
  await popup.getByRole('button', { name: /Stop session/ }).click();

  const dashboard = await openPage('dashboard.html');
  await expect(dashboard.getByText('Calibrating 1/10')).toBeVisible({ timeout: 30_000 });
  await expect(popup.getByRole('alert')).toHaveCount(0);
});
