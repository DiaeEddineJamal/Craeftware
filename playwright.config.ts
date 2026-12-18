import os from 'node:os';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// shared with the server and the tests: the test administrator and the e-mails it receives
process.env.E2E_STATE ??= path.join(os.tmpdir(), 'frescokit-e2e');
const port = Number(process.env.E2E_PORT ?? 4300);

/** End-to-end tests of the back office (DECISIONS.md D32). Locally: the installed Edge, nothing downloaded. */
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${port}/admin/`,
    locale: 'fr-FR',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: process.env.CI ? 'chromium' : 'edge',
      use: process.env.CI ? { ...devices['Desktop Chrome'] } : { ...devices['Desktop Edge'], channel: 'msedge' },
    },
  ],
  webServer: {
    command: 'node e2e/serve.mjs',
    url: `http://localhost:${port}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: 'pipe',
  },
});
