import { defineConfig, devices } from '@playwright/test';

/**
 * E2E tests run against the production build (`npm run build` first) on port 3100, using the local
 * Supabase stack and the synthetic accounts from supabase/dev-credentials.local.json.
 */
const PORT = 3100;
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure', timezoneId: 'Asia/Kolkata', locale: 'en-IN' },
  projects: [
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: { command: `npx next start -p ${PORT}`, url: `http://localhost:${PORT}`, reuseExistingServer: false, timeout: 120_000 },
});
