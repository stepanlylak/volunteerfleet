import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
const apiURL = process.env.E2E_API_URL ?? 'http://localhost:3000/api/v1';

function buildHealthURL(value: string): string {
  const url = new URL(value);
  url.pathname = `${url.pathname.replace(/\/$/, '')}/health`;
  return url.toString();
}

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [['html'], ['github']] : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  webServer: [
    {
      command: process.env.E2E_SERVER_COMMAND ?? 'pnpm --filter @volunteerfleet/server dev',
      url: buildHealthURL(apiURL),
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: process.env.E2E_CLIENT_COMMAND ?? 'pnpm --filter @volunteerfleet/client dev',
      url: baseURL,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  outputDir: 'test-results',
});
