/*
 * An npm install for the tests. What it does is in the project's `install-mode` file: `ok` finishes, `fail`
 * ends with an error, `hang` writes half a node_modules, starts a helper and never ends.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const mode = fs.existsSync('install-mode') ? fs.readFileSync('install-mode', 'utf8').trim() : 'ok';
fs.mkdirSync('node_modules/half', { recursive: true });
// whether the folder was clean when this try began
fs.appendFileSync('install-log', `${mode} ${fs.existsSync('node_modules/half/left') ? 'over the old one' : 'clean'}\n`);
fs.writeFileSync('node_modules/half/left', '');
console.log(`installing (${mode})`);
if (mode === 'hang') {
  const helper = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  fs.writeFileSync('install-pids', JSON.stringify([process.pid, helper.pid]));
  setInterval(() => {}, 1000);
} else if (mode === 'fail') {
  console.error('npm error network');
  process.exit(1);
} else {
  fs.mkdirSync('node_modules/@craeftware/api', { recursive: true });
  fs.writeFileSync('node_modules/.package-lock.json', '{}');
}
