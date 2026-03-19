import { defineConfig } from '@playwright/test';
import { SERVICE_KEY, SERVICE_PORT } from './e2e/service';

// The service is not on this branch yet: CI checks it out next to the extension.
const serviceDir = process.env.NEURALFEED_SERVICE_DIR ?? '../service';

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.e2e.ts',
  // Each test launches its own browser with the extension; one at a time keeps CI steady.
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { trace: 'retain-on-failure' },
  webServer: {
    command: `uv run uvicorn --factory neuralfeed.main:build_app --host 127.0.0.1 --port ${SERVICE_PORT} --no-access-log`,
    cwd: serviceDir,
    url: `http://127.0.0.1:${SERVICE_PORT}/readyz`,
    env: { BACKEND: 'mock', API_KEY: SERVICE_KEY, RATE_LIMIT: '1000/hour' },
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
