/* The files @ offers (D156), and the path the AI gets. */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { serve } from './serve.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-mentions-'));
let s: Awaited<ReturnType<typeof serve>>;
beforeAll(async () => void (s = await serve(dir)));
afterAll(async () => {
  await s.close();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

it.each([true, false])('leaves out what a copy leaves out, and secrets (git: %s)', async (git) => {
  const root = fs.mkdtempSync(path.join(dir, 'app-'));
  const files = {
    ...{ 'src/thing.ts': '', 'thing.md': '', 'thing.log': '', '.gitignore': '*.log\n' },
    ...{ 'node_modules/thing/index.js': '', 'target/thing.o': '', '.env': 'thing', 'thing.pem': '', '.env.thing': '' },
  };
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), text);
  }
  if (git) spawnSync('git', ['init', '--quiet'], { cwd: root });
  const pid = await s.scratch(root);
  const offered = (await s.api(`/projects/${pid}/atelier/paths?q=thing`)).body;
  expect(offered.sort()).toEqual(['src/thing.ts', 'thing.md']);
  const c = await s.conversation(pid);
  await c.ask('look at @src/thing.ts and @Claude');
  const sent = fs
    .readdirSync(path.join(s.bin, 'sessions'))
    .map((f) => fs.readFileSync(path.join(s.bin, 'sessions', f), 'utf8'))
    .join('\n');
  expect(sent).toContain('look at `src/thing.ts` and @Claude');
  // the person's own words stay as typed
  expect((await c.read()).turns[0].prompt).toBe('look at @src/thing.ts and @Claude');
});
