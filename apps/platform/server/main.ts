/*
 * `npm run platform`: FrescoKit's platform on http://localhost:4400 (DECISIONS.md D44). Prints the
 * address to open, with this launch's token; a new launch means a new token.
 */
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPlatform } from './app.js';
import { closeAllInstalls } from './installs.js';
import { closeAllRuns } from './runner.js';
import { createHome, defaultHome } from './home.js';

const port = Number(process.env.PLATFORM_PORT || 4400);
const token = crypto.randomBytes(24).toString('base64url');
const uiDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'ui');
// the desktop app (D111) starts this server with FRESCOKIT_DESKTOP=1 and stops it through /api/quit
const desktop = process.env.FRESCOKIT_DESKTOP === '1';
// the projects run here, their database, the terminals and the AIs at work stop with the platform (D109, D115, D138)
const stopAll = () => {
  app.terminals.closeAll();
  app.previews.closeAll();
  app.watcher.closeAll();
  app.ai.closeAll();
  app.speech.closeAll();
  closeAllInstalls();
  return closeAllRuns();
};
const app = createPlatform({
  home: createHome(defaultHome()),
  token,
  uiDir,
  port,
  // the app's install folder is replaced on every update: its module library lives with your data
  ...(desktop ? { libraryDir: path.join(defaultHome(), 'modules') } : {}),
  // it ends once its answer is on its way: the app waits for it (D202)
  ...(desktop ? { quit: () => stopAll().finally(() => void setTimeout(() => process.exit(0), 500)) } : {}),
});

app.listen(port, '127.0.0.1', () => {
  console.log(`FrescoKit platform: http://localhost:${port}/?token=${token}`);
  console.log('Only this machine can reach it. Stop with Ctrl+C.');
});

// projects run here and their database stop with the platform (D109)
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, () => void stopAll().finally(() => process.exit(0)));
