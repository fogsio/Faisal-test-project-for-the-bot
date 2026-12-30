import { defineConfig } from '@playwright/test';

// Browser tests run against the local server in scripts/serve.mjs:
//   http://127.0.0.1:4188  repository files + the fallback page
//   http://127.0.0.1:4189  a second "website" with generated test images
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
    baseURL: 'http://127.0.0.1:4188',
    screenshot: 'only-on-failure',
    trace: 'off',
  },
  webServer: {
    command: 'node scripts/serve.mjs',
    url: 'http://127.0.0.1:4188/projects/hasad/downloader/',
    reuseExistingServer: true,
    timeout: 20_000,
  },
});
