/* What stands behind a project's conversations (DECISIONS.md D196), over its route with the fake Claude Code. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { removeFolder } from './crash/start.js';
import { serve } from './serve.js';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 60_000 });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-activity-'));
const root = path.join(dir, 'app');
let p: Awaited<ReturnType<typeof serve>>;
let pid: string;
beforeAll(async () => {
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'notes.txt'), 'one\n');
  p = await serve(dir);
  pid = await p.scratch(root);
});
afterAll(async () => {
  await p.close();
  await removeFolder(dir);
});

it('says where it works, what was used and what waits, for the project and for one conversation', async () => {
  const read = async (cid = '') =>
    (await p.api(`/projects/${pid}/atelier/activity${cid ? `?conversation=${cid}` : ''}`)).body;
  expect(await read()).toEqual({
    ...{ project: root, copy: null, git: null, repo: null, variables: [], waiting: [], working: [] },
    used: { input: 0, output: 0, cost: 0 },
  });
  await p.api(`/forge/env/${pid}`, { values: { API_KEY: 'secret-value' } }, 'PUT');
  const [a, b] = [await p.conversation(pid), await p.conversation(pid)];
  await a.ask('append two to notes.txt');
  const all = await read();
  expect(all.waiting).toMatchObject([{ id: a.cid, files: expect.arrayContaining(['notes.txt']) }]);
  expect(all.used.input).toBeGreaterThan(0);
  expect(all.variables).toEqual(['API_KEY']);
  expect(JSON.stringify(all)).not.toContain('secret-value');
  const own = await read(a.cid);
  expect(own.copy).toBeTruthy();
  expect(own.waiting).toHaveLength(1);
  expect(await read(b.cid)).toMatchObject({ copy: null, waiting: [], used: { input: 0 } });
  expect((await p.api(`/projects/${pid}/atelier/activity?conversation=c0000000dead`)).status).toBe(404);
});
