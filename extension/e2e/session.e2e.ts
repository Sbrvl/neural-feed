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

  // The popup page sits in a background tab of the same window, so the Short stays the active
  // tab, as it is while the toolbar popup is open. The real toolbar button can't be clicked
  // headless. One window keeps "last focused window" unambiguous on every platform.
  const popup = await openPage('popup.html');
  await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: 'https://www.youtube.com/shorts/*' });
    if (tab?.id === undefined) throw new Error('The Short tab is gone.');
    await chrome.tabs.update(tab.id, { active: true });
  });

  await popup.getByRole('button', { name: /Start session/ }).click();
  await expect(popup.getByText(/Recording/)).toBeVisible();
  await popup.waitForTimeout(3_000);
  await popup.getByRole('button', { name: /Stop session/ }).click();

  const dashboard = await openPage('dashboard.html');
  await expect(dashboard.getByText('Calibrating 1/10')).toBeVisible({ timeout: 30_000 });
  await expect(popup.getByRole('alert')).toHaveCount(0);
});
