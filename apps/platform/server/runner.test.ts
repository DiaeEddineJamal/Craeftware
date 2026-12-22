/*
 * Restarting a project's back office from the Brand tab (D167): when it was started, a restart that takes the
 * new identity, and Stop while it is still starting. The project is a few lines and its database is said to be
 * hosted elsewhere, so no PostgreSQL starts.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { createRunner } from './runner.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-runner-'));
const root = path.join(dir, 'tiny');
fs.mkdirSync(path.join(root, 'dist', 'core'), { recursive: true });
fs.mkdirSync(path.join(root, 'node_modules'));
// a build that takes a moment, to be stopped during it
fs.writeFileSync(
  path.join(root, 'package.json'),
  JSON.stringify({ name: 'tiny', scripts: { build: 'node -e "setTimeout(()=>{},700)"' } }),
);
fs.writeFileSync(
  path.join(root, 'dist', 'core', 'server.js'),
  `require('http').createServer((q, s) => s.end(JSON.stringify({ ok: true, db: true }))).listen(process.env.PORT)`,
);
const runner = createRunner(path.join(dir, 'home'));
const start = () => runner.start('p', root, 'tiny', undefined, 'postgres://nobody@localhost/none');
const status = () => runner.status('p', 'tiny');
afterAll(async () => {
  await runner.closeAll();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

it('says when it was started, later after a restart, and nothing once stopped', async () => {
  expect(status().startedAt).toBeNull();
  const before = new Date().toISOString();
  await start();
  const first = status();
  expect(first).toMatchObject({ state: 'running', error: null });
  expect(first.startedAt! >= before).toBe(true);
  runner.stop('p');
  expect(status()).toMatchObject({ state: 'stopped', startedAt: null, url: null });
  await start();
  expect(status().startedAt! > first.startedAt!).toBe(true);
  runner.stop('p');
}, 60_000);

it('stays stopped when stopped while starting, and one start at a time runs', async () => {
  const given = start();
  expect(status().state).toBe('starting');
  runner.stop('p');
  const kept = start();
  await given;
  expect(status().state).toBe('starting');
  await kept;
  expect(status().state).toBe('running');
  // the start that was given up left nothing in the log of the one that runs
  expect(status().log.filter((l) => l.startsWith('$ npm run build'))).toHaveLength(1);
  runner.stop('p');
  const alone = start();
  runner.stop('p');
  await alone;
  expect(status()).toMatchObject({ state: 'stopped', port: null });
}, 60_000);
