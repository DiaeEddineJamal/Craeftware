/* Codex through its own live protocol (D208): its words as they come, a message while it works, a question before a
 * command, nothing written outside its folder, none of the person's own setup; and the older way when it cannot. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { liveArgs, shellLine } from '../server/codex-live.js';
import { CHATS } from '../server/chats.js';
import { removeFolder } from './crash/start.js';
import { serve } from './serve.js';

let open: Awaited<ReturnType<typeof serve>>;
let dir: string;
const start = async (env: Record<string, string> = {}) => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-live-'));
  open = await serve(dir, env);
  return open.scratch(fs.mkdtempSync(path.join(dir, 'app-')));
};
const asLive = () => JSON.parse(fs.readFileSync(path.join(open.bin, 'live.json'), 'utf8'));
/** What a page that opens now is asked. */
const waits = async (pid: string, any = true) => {
  for (let i = 0; i < 200; i++) {
    const page = await fetch(`${open.base}/projects/${pid}/browser/commands`, {
      headers: { authorization: `Bearer ${open.token}` },
    });
    const reader = page.body!.getReader();
    const { value } = await reader.read();
    await reader.cancel();
    const [w] = JSON.parse(new TextDecoder().decode(value).split('\n')[0]!.slice(6)).asks;
    if (w || !any) return w;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('never asked');
};
const reply = (pid: string, id: string, data: object) =>
  open.api(`/projects/${pid}/browser/results/${id}`, { ok: true, data });
const codex = { cli: 'codex' };
afterEach(async () => {
  await open?.close();
  await removeFolder(dir);
});
vi.setConfig({ testTimeout: 120_000, hookTimeout: 60_000 });

it('writes live, and reads a message while it works', async () => {
  const pid = await start();
  const c = await open.conversation(pid);
  const { body } = await c.start('live says, live waits', codex);
  const job = () => open.app.jobs.get(body.job)!;
  await vi.waitFor(() => expect((job() as any).live).toBe('one two three '), 20_000);
  await vi.waitFor(() => expect(job().events).toContainEqual({ type: 'line', text: 'waiting' }), 20_000);
  expect((await open.api(c.at('/steer'), { text: 'and blue' })).body.mode).toBe('live');
  await open.app.jobs.wait(body.job);
  const { turns } = await c.read();
  expect(turns).toHaveLength(1);
  expect(turns[0].said).toEqual(['one two three four five six', 'waiting', 'read: and blue']);
  expect(turns[0].steered).toEqual(['and blue']);
});

it('asks before a command the project does not know, and not again once it is allowed', async () => {
  const pid = await start();
  const c = await open.conversation(pid);
  const run = async (command: string, permission = 'edit') =>
    (await c.start(`live runs ${command}`, { ...codex, permission })).body.job;
  const said = async (job: string) => {
    await open.app.jobs.wait(job);
    return (await c.read()).turns.at(-1).said;
  };
  let job = await run('npm run lint');
  const w = await waits(pid);
  expect(w).toMatchObject({ agent: 'Codex', args: { input: { command: 'npm run lint' }, always: ['npm run lint'] } });
  await reply(pid, w.id, { allow: true, always: true });
  expect(await said(job)).toEqual(['npm run lint: accept']);
  // kept for the project: not asked again
  expect(await said(await run('npm run lint'))).toEqual(['npm run lint: accept']);
  job = await run('git push');
  await reply(pid, (await waits(pid)).id, { allow: false });
  expect(await said(job)).toEqual(['git push: decline']);
  // reading is no question, on Windows, where Codex would ask for it
  if (process.platform === 'win32')
    expect(await said(await run('Get-Content a.txt'))).toEqual(['Get-Content a.txt: accept']);
  // in another folder, what is allowed or only reads is asked, with its folder
  for (const command of ['npm run lint', 'Get-Content a.txt']) {
    job = await run(`${command} @ ..`);
    const q = await waits(pid);
    expect(q.args.input.command).toMatch(/^cd ".*"\n/);
    expect(q.args.always).toBeUndefined();
    await reply(pid, q.id, { allow: false });
    await said(job);
  }
  // stopped while it asks
  job = await run('git push');
  await waits(pid);
  await open.api(c.at('/stop'), {});
  await open.app.jobs.wait(job);
  expect(await waits(pid, false)).toBeUndefined();
});

it('writes in its folder, and nowhere else', async () => {
  const pid = await start();
  const c = await open.conversation(pid);
  await c.ask('live patches inside.txt', codex);
  await c.ask(`live patches ../outside.txt`, codex);
  // what sets git, or Codex itself, would have it run something later
  for (const f of ['.codex/config.toml', '.git', 'sub/.GIT/config']) await c.ask(`live patches ${f}`, codex);
  const { turns } = await c.read();
  expect(turns.map((t: any) => t.said)).toEqual([
    ...[['inside.txt: accept'], ['../outside.txt: decline'], ['.codex/config.toml: decline']],
    ...[['.git: decline'], ['sub/.GIT/config: decline']],
  ]);
  expect(turns[1].files.map((f: any) => f.path)).toEqual(['inside.txt']);
});

it('leaves the person’s own setup out, and asks nothing where nobody is asked', async () => {
  const pid = await start();
  fs.writeFileSync(
    path.join(open.bin, 'codex-config.json'),
    JSON.stringify({
      ...{ model: 'mine', notify: ['x'], mcp_servers: { mine: { command: 'x' } } },
      ...{ plugins: { 'a@b': { enabled: true } }, projects: { 'C:\\app': { trust_level: 'trusted' } } },
    }),
  );
  const c = await open.conversation(pid);
  await c.ask('live says', codex);
  expect(asLive().params).toMatchObject({
    ...{ approvalPolicy: 'untrusted', sandbox: 'workspace-write', model: 'gpt-default', serviceTier: 'default' },
    config: {
      ...{ notify: [], 'mcp_servers.mine.enabled': false, model_reasoning_effort: 'medium' },
      plugins: { 'a@b': { enabled: false } },
    },
  });
  // nor is its folder trusted, which would run what the project sets for Codex
  const { projects } = asLive().params.config;
  expect(projects[asLive().params.cwd]).toEqual({ trust_level: 'untrusted' });
  expect(Object.values(projects)).toEqual([{ trust_level: 'untrusted' }, { trust_level: 'untrusted' }]);
  await c.ask('live says', { ...codex, permission: 'auto' });
  await (await open.conversation(CHATS)).ask('live says', codex);
  expect(asLive().params).toMatchObject({ approvalPolicy: 'never', sandbox: 'workspace-write' });
  expect(asLive().args).toContain('features.shell_tool=false');
});

it('goes the older way when its setup holds what cannot be left out, or it has no such protocol', async () => {
  let pid = await start();
  fs.writeFileSync(path.join(open.bin, 'codex-config.json'), JSON.stringify({ model_providers: { x: {} } }));
  const c = await open.conversation(pid);
  expect(await c.ask('hello', codex)).not.toHaveProperty('error');
  expect((await c.read()).turns[0].said).toEqual(['scratch rules']);
  await open.close();
  await removeFolder(dir);
  pid = await start({ FAKE_CODEX_NO_LIVE: '1' });
  const d = await open.conversation(pid);
  await d.ask('hello', codex);
  await d.ask('hello again', codex);
  expect((await d.read()).turns.map((t: any) => t.outcome)).toEqual(['pending', 'pending']);
});

it('reads a command line of Codex, and what a shell was given', () => {
  expect(
    liveArgs(['--search', 'exec', '--json', '-c', 'service_tier=priority', '-c', 'a.b=1', '-C', 'x', '-']),
  ).toEqual({
    args: ['-C', 'x', 'app-server', '-c', 'web_search=live', '-c', 'a.b=1'],
    params: { cwd: 'x', sandbox: 'read-only', images: [], ephemeral: false, apart: false, tier: 'priority' },
  });
  expect(liveArgs(['exec', '--new-thing'])).toBeNull();
  const ps = '"C:\\\\WINDOWS\\\\System32\\\\WindowsPowerShell\\\\v1.0\\\\powershell.exe" -Command ';
  expect(shellLine(`${ps}'Get-ChildItem -Force'`)).toBe('Get-ChildItem -Force');
  expect(shellLine(`${ps}"node -e \\"x('a')\\""`)).toBe(`node -e "x('a')"`);
  expect(shellLine('/bin/bash -lc "npm test"')).toBe('npm test');
  // two texts side by side, or no shell at all: not said for certain
  expect(shellLine(`${ps}'a' 'b'`)).toBeNull();
  expect(shellLine('npm test')).toBeNull();
  // a program of the project with a shell's name
  expect(shellLine("tools\\bash.exe -lc 'git status'")).toBeNull();
  expect(shellLine(".\\powershell.exe -Command 'git status'")).toBeNull();
});

it('keeps what waits for its end, to send now, take back, or do next (D208)', async () => {
  const pid = await start();
  const c = await open.conversation(pid);
  expect((await open.api(c.at('/queue'), { text: 'too early' })).body.error).toBe('ai_not_running');
  const { body } = await c.start('live waits', codex);
  const add = async (text: string, more: object = {}) => (await open.api(c.at('/queue'), { text, ...more })).body.id;
  const first = await add('live says', { items: [{ id: 'i1', kind: 'file' }] });
  const second = await add('and red');
  const third = await add('never mind');
  expect((await c.read()).queue.map((q: any) => q.text)).toEqual(['live says', 'and red', 'never mind']);
  expect((await open.api(c.at(`/queue/${third}`), undefined, 'DELETE')).body).toEqual({
    text: 'never mind',
    items: [],
  });
  expect((await open.api(c.at(`/queue/${third}`), undefined, 'DELETE')).body.error).toBe('ai_queue_gone');
  expect((await open.api(c.at(`/queue/${second}/send`), {})).body).toEqual({ ok: true });
  await open.app.jobs.wait(body.job);
  // a request of its own, by itself
  const done = async () => {
    await vi.waitFor(async () => {
      const x = await c.read();
      expect([x.job, x.queue, x.launching]).toEqual([undefined, undefined, undefined]);
    }, 20_000);
    return c.read();
  };
  const { turns } = await done();
  expect(turns.map((t: any) => [t.prompt, t.said.at(-1)])).toEqual([
    ['live waits', 'read: and red'],
    ['live says', 'one two three four five six'],
  ]);
  expect(first).toMatch(/^[0-9a-f]{12}$/);
  // with what was picked for it, and one after the other
  const reads = (await c.start('live waits', codex)).body.job;
  await add('live says', { request: { cli: 'codex', prompt: 'live says', permission: 'read' } });
  await add('live says', { request: { cli: 'codex', prompt: 'live says', plan: true } });
  await add('after the plan', { request: { cli: 'codex', prompt: 'after the plan' } });
  // once it listens: sent before, it would wait its turn too
  const said = () => open.app.jobs.get(reads)!.events;
  await vi.waitFor(() => expect(said()).toContainEqual({ type: 'line', text: 'waiting' }), 20_000);
  expect((await open.api(c.at('/steer'), { text: 'go' })).body.mode).toBe('live');
  await open.app.jobs.wait(reads);
  // a plan waits for the person's word: what follows it does not start
  await vi.waitFor(async () => {
    const x = await c.read();
    expect([x.job, x.queue?.length, x.turns.at(-1).plan]).toEqual([undefined, 1, {}]);
  }, 20_000);
  expect(asLive().params.sandbox).toBe('read-only');
  const [left] = (await c.read()).queue;
  await open.api(c.at(`/queue/${left.id}`), undefined, 'DELETE');
  // stopped: what waited stays, to be taken back whole
  const job = (await c.start('live waits', codex)).body.job;
  const id = await add('later', { items: [{ id: 'i1', kind: 'file' }] });
  await open.api(c.at('/stop'), {});
  await open.app.jobs.wait(job);
  expect((await c.read()).queue).toEqual([{ id, text: 'later' }]);
  expect((await open.api(c.at(`/queue/${id}`), undefined, 'DELETE')).body.items).toEqual([{ id: 'i1', kind: 'file' }]);
});
