import { defineConfig } from '@playwright/test';

// Browser tests run against scripts/serve.mjs, which serves the repository root
// so the app lives at /projects/lawha/ exactly like on GitHub Pages.
export default defineConfig({
  testDir: 'e2e',
  timeout: 180_000,
  expect: { timeout: 12_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  outputDir: 'test-results',
  use: {
    baseURL: 'http://127.0.0.1:4190',
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    locale: 'ar',
    screenshot: 'only-on-failure',
    trace: 'off',
  },
  webServer: {
    command: 'node scripts/serve.mjs',
    url: 'http://127.0.0.1:4190/projects/lawha/',
    reuseExistingServer: true,
    timeout: 20_000,
  },
});
