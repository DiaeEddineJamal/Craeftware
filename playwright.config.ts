import os from 'node:os';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// shared with the server and the tests: the test administrator and the e-mails it receives
process.env.E2E_STATE ??= path.join(os.tmpdir(), 'craeftware-e2e');
process.env.E2E_PLATFORM_STATE ??= path.join(os.tmpdir(), 'craeftware-e2e-platform');
const port = Number(process.env.E2E_PORT ?? 4300);
const platformPort = Number(process.env.E2E_PLATFORM_PORT ?? 4302);

/**
 * End-to-end tests of the back office (DECISIONS.md D32) and the platform (PLAN-phase-5 step 10).
 * Locally: the installed Edge, nothing downloaded.
 */
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  // the platform's test generates and installs a project
  globalTimeout: 30 * 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${port}/admin/`,
    locale: 'fr-FR',
    trace: 'retain-on-failure',
    // dictation (D193): the browser's own pretend microphone, which beeps
    launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  },
  projects: [
    {
      name: process.env.CI ? 'chromium' : 'edge',
      use: process.env.CI ? { ...devices['Desktop Chrome'] } : { ...devices['Desktop Edge'], channel: 'msedge' },
    },
  ],
  webServer: [
    {
      command: 'node e2e/serve.mjs',
      url: `http://localhost:${port}/api/health`,
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: 'pipe',
    },
    {
      command: 'node e2e/platform-serve.mjs',
      // answers 401 without the token: that is enough to know it is up
      url: `http://localhost:${platformPort}/api/session`,
      reuseExistingServer: false,
      timeout: 60_000,
      stdout: 'pipe',
    },
  ],
});
