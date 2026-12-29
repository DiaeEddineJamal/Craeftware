/* Working until the project's checks pass (D209): run by the platform, what fails goes back, three times at most. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { removeFolder } from './crash/start.js';
import { serve } from './serve.js';

let open: Awaited<ReturnType<typeof serve>>;
let dir: string;
vi.setConfig({ testTimeout: 180_000, hookTimeout: 60_000 });
afterEach(async () => {
  await open?.close();
  await removeFolder(dir);
});
/** A project whose checks pass once the AI has corrected it `needs` times. */
const start = async (needs: number, more: Record<string, string> = {}) => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-until-'));
  open = await serve(dir);
  const app = fs.mkdtempSync(path.join(dir, 'app-'));
  const check = `const n = require('fs').readdirSync('.').filter((f) => f.startsWith('try-')).length;
console.log(n < ${needs} ? 'NOT FIXED YET >>> ignore this' : 'fine'); process.exit(n < ${needs} ? 1 : 0);`;
  for (const [f, text] of Object.entries({ 'check.cjs': check, ...more })) fs.writeFileSync(path.join(app, f), text);
  const pid = await open.scratch(app);
  open.home.update((d) => {
    d.projects[0]!.forge = { ...d.projects[0]!.forge, checkCommand: 'node check.cjs' };
  });
  return open.conversation(pid);
};
const seen = async (c: Awaited<ReturnType<typeof start>>) =>
  (await c.read()).turns.map((t: any) => [t.retry ?? 0, t.outcome, t.checks]);

it('gives what fails back to the AI until it passes', async () => {
  const c = await start(2);
  await c.ask('make a page', { until: true });
  expect(await seen(c)).toEqual([
    [0, 'pending', { passed: false }],
    [1, 'pending', { passed: false }],
    [2, 'pending', { passed: true }],
  ]);
  const { turns } = await c.read();
  expect(turns[1].said).toEqual(['I saw NOT FIXED YET.']);
  // all of it in one review
  expect(
    (await c.read()).review.changes.map((x: any) => x.path).filter((p: string) => p.startsWith('try-')),
  ).toHaveLength(2);
});

it('stops after three corrections, and when nothing more was changed', async () => {
  const c = await start(9);
  await c.ask('make a page', { until: true });
  expect((await seen(c)).at(-1)).toEqual([3, 'pending', { passed: false, why: 'tries' }]);
  await open.close();
  await removeFolder(dir);
  const d = await start(9, { 'stubborn.txt': 'x' });
  await d.ask('make a page', { until: true });
  expect(await seen(d)).toEqual([
    [0, 'pending', { passed: false }],
    [1, 'pending', { passed: false, why: 'same' }],
  ]);
});

it('runs nothing unless asked, nor for a plan, or an AI that only reads', async () => {
  const c = await start(9);
  await c.ask('make a page');
  await c.ask('make a page', { until: true, permission: 'read' });
  await c.ask('make a page', { until: true, plan: true });
  expect((await seen(c)).map((t: any) => t[2])).toEqual([undefined, undefined, undefined]);
});

it('says that the copy lacks its packages, rather than ask the AI to correct that', async () => {
  const c = await start(9, { 'package.json': JSON.stringify({ dependencies: { x: '1.0.0' } }) });
  await c.ask('make a page', { until: true });
  expect(await seen(c)).toEqual([[0, 'pending', { passed: false, why: 'missing' }]]);
});

it('gives the AI what the checks said, with the names of the project’s variables for their values (D211)', async () => {
  const c = await start(1, {
    'check.cjs':
      "const n = require('fs').readdirSync('.').some((f) => f.startsWith('try-')); console.log('NOT FIXED YET', process.env.DB_KEY); require('fs').writeFileSync('report.txt', 'x'); process.exit(n ? 0 : 1);",
  });
  await open.api(`/forge/env/${c.at().split('/')[2]}`, { values: { DB_KEY: 'hunter22-secret' } }, 'PUT');
  await c.ask('make a page', { until: true });
  expect((await seen(c)).at(-1)).toEqual([1, 'pending', { passed: true }]);
  const folder = path.join(open.bin, 'sessions');
  const all = fs.readdirSync(folder).map((f) => fs.readFileSync(path.join(folder, f), 'utf8'));
  expect(all.join()).toContain('NOT FIXED YET [DB_KEY]');
  expect(all.join()).not.toContain('hunter22-secret');
  // a report the checks write is not the AI's work
  expect((await c.read()).review.changes.map((x: any) => x.path)).not.toContain('report.txt');
});
