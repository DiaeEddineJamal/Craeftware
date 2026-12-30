/*
 * `npm run platform`: Craeftware's platform on http://localhost:4400 (DECISIONS.md D44). Prints the
 * address to open, with this launch's token; a new launch means a new token, except when the desktop app starts
 * again a server that ended by itself: the page in its window goes on with the token it has (D205).
 */
import './old-env.js';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPlatform } from './app.js';
import { closeAllInstalls } from './installs.js';
import { closeAllRuns } from './runner.js';
import { createHome, defaultHome, installationIn } from './home.js';

const port = Number(process.env.PLATFORM_PORT || 4400);
const uiDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'ui');
// the desktop app (D111) starts this server with CRAEFTWARE_DESKTOP=1 and stops it through /api/quit
const desktop = process.env.CRAEFTWARE_DESKTOP === '1';
const token = (desktop && process.env.CRAEFTWARE_TOKEN) || crypto.randomBytes(24).toString('base64url');
// at once: what runs from here inherits the environment, and an AI never gets the platform's token (D202)
delete process.env.CRAEFTWARE_TOKEN;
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
  // its Node.js is beside the mark of its installation (D219)
  ...(desktop
    ? { libraryDir: path.join(defaultHome(), 'modules'), installation: installationIn(path.dirname(process.execPath)) }
    : {}),
  // it ends once its answer is on its way: the app waits for it (D202)
  ...(desktop
    ? {
        quit: () => {
          // first, and in these words: the app then never starts it again, however it ends (watch.rs, D205)
          console.log('Craeftware is stopping');
          return stopAll().finally(() => void setTimeout(() => process.exit(0), 500));
        },
      }
    : {}),
});

app.listen(port, '127.0.0.1', (error) => {
  // Express hands a port that is taken over here: no address then, it is another program's
  if (error) throw error;
  console.log(`Craeftware platform: http://localhost:${port}/?token=${token}`);
  console.log('Only this machine can reach it. Stop with Ctrl+C.');
});

// projects run here and their database stop with the platform (D109)
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, () => void stopAll().finally(() => process.exit(0)));
