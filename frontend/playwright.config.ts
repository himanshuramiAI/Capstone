import { defineConfig } from '@playwright/test';

// Two servers, both on 127.0.0.1: the e2e backend harness (PGlite, synthetic oracle model, fixed clock) and the built Next.js app.
// The app is NOT built here: `npm run test:e2e` builds once first. Locally, servers already running are reused, so a
// development loop of `npx tsx backend/tests/helpers/e2e-server.ts` plus `npx next start` skips startup entirely.
const reuse = !process.env.CI;

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:3000', trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  webServer: [
    {
      command: 'npx tsx backend/tests/helpers/e2e-server.ts',
      cwd: '..',
      url: 'http://127.0.0.1:4000/healthz',
      timeout: 240_000,
      reuseExistingServer: reuse,
    },
    {
      command: 'npx next start --hostname 127.0.0.1 --port 3000',
      url: 'http://127.0.0.1:3000/',
      timeout: 60_000,
      reuseExistingServer: reuse,
      env: { BACKEND_URL: 'http://127.0.0.1:4000' },
    },
  ],
});
