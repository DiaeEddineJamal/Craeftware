/*
 * The platform the end-to-end tests run against: the built local server and UI (npm run build
 * first), with its own home and projects folders in a temporary state folder, and a token the
 * tests read from there (main.ts makes a new one per launch; this script stands in for it).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPlatform } from '../apps/platform/dist/server/app.js';
import { createHome } from '../apps/platform/dist/server/home.js';
import { closeAllRuns } from '../apps/platform/dist/server/runner.js';
import { fakeAiEnv } from '../apps/platform/test/fake-cli/bin.mjs';

const state = process.env.E2E_PLATFORM_STATE ?? path.join(os.tmpdir(), 'frescokit-e2e-platform');
fs.rmSync(state, { recursive: true, force: true });
fs.mkdirSync(state, { recursive: true });
const port = Number(process.env.E2E_PLATFORM_PORT ?? 4302);
const token = crypto.randomBytes(24).toString('base64url');
fs.writeFileSync(path.join(state, 'token'), token);

const home = createHome(path.join(state, 'home'));
// set up already (D114): the tests start on the dashboard; e2e/onboarding.spec.ts opens /setup itself
home.update((d) => {
  d.projectsDir = path.join(state, 'clients');
  d.setupDone ??= new Date().toISOString();
});
const uiDir = fileURLToPath(new URL('../apps/platform/dist/ui', import.meta.url));
// fake Claude Code and Codex CLIs (D69): the AI flow runs without a real one or a subscription
createPlatform({
  home,
  token,
  uiDir,
  libraryDir: path.join(state, 'library'), // the fake CLIs for the tests; E2E_REAL_AI=1 uses this machine's Claude Code and Codex (D108)
  aiEnv: process.env.E2E_REAL_AI ? undefined : fakeAiEnv().env,
}).listen(port, '127.0.0.1', () => console.log(`e2e platform on http://localhost:${port}`));

// projects run from this platform, and their database, stop with it (D109)
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => void closeAllRuns().finally(() => process.exit(0)));
