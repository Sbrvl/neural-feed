import { expect, test } from './fixtures';
import { SERVICE_KEY, SERVICE_URL } from './service';

async function throughConsent(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: 'Continue' }).click();
  const next = page.getByRole('button', { name: 'Continue' });
  await expect(next).toBeDisabled();
  await expect(page.getByText('Tick the box above to continue.')).toBeVisible();
  await page.getByRole('checkbox').check();
  await next.click();
}

test('demo setup ends on next steps and stays finished when reopened', async ({ openPage }) => {
  const page = await openPage('onboarding.html');
  await expect(page.getByText('Step 1 of 3')).toBeVisible();
  await throughConsent(page);
  await page.getByRole('radio', { name: /Demo mode/ }).check();
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page.getByRole('heading', { name: 'You are set' })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'You are set' })).toBeVisible();
  await page.getByRole('button', { name: 'Open dashboard' }).click();
  await expect(page).toHaveURL(/dashboard\.html$/);
});

test('server setup tests the URL and the API key against a running service', async ({
  openPage,
}) => {
  const page = await openPage('onboarding.html');
  await throughConsent(page);
  await page.getByRole('radio', { name: /Use my server/ }).check();
  await page.getByLabel('Server URL').fill(`${SERVICE_URL}/v1`);
  await page.getByLabel(/API key/).fill('not-the-key');
  await page.getByRole('button', { name: 'Test connection' }).click();
  await expect(page.getByRole('alert')).toContainText('The server rejected this API key.');

  await page.getByLabel(/API key/).fill(SERVICE_KEY);
  // Editing a field clears the old result.
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('button', { name: 'Test connection' }).click();
  await expect(page.getByRole('status')).toContainText('Key accepted');
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page.getByRole('heading', { name: 'You are set' })).toBeVisible();
});

test('server setup explains an unreachable server', async ({ openPage }) => {
  const page = await openPage('onboarding.html');
  await throughConsent(page);
  await page.getByRole('radio', { name: /Use my server/ }).check();
  await page.getByLabel('Server URL').fill('http://127.0.0.1:9');
  await page.getByRole('button', { name: 'Test connection' }).click();
  await expect(page.getByRole('alert')).toContainText('No server answered at');
});
