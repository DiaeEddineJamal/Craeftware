/*
 * The project's tools in a conversation (DECISIONS.md D184), asked for by the fake Claude Code through the real
 * atelier-browser server: a pull reaches the project and the copy, with the AI's work on top; the project runs
 * once the person allowed its command, and goes on after the answer.
 */
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { freePort } from '../server/runner.js';
import { removeFolder, until } from './crash/start.js';
import { serve } from './serve.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-project-tools-'));
const [root, other] = [path.join(dir, 'app'), path.join(dir, 'other')];
const at = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const text = (f: string) => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r/g, '');
const publish = (files: Record<string, string | null>, message: string) => {
  for (const [f, content] of Object.entries(files))
    if (content === null) fs.rmSync(path.join(other, f));
    else fs.writeFileSync(path.join(other, f), content);
  at(other, 'add', '-A');
  at(other, '-c', 'user.name=T', '-c', 'user.email=t@example.test', 'commit', '-qm', message);
  at(other, 'push', '-q', 'origin', 'main');
};
let s: Awaited<ReturnType<typeof serve>>;
let pid = '';
let port = 0;
const lines = (...l: string[]) => l.map((x) => `${x}\n`).join('');
beforeAll(async () => {
  port = await freePort();
  at(dir, 'init', '--quiet', '--bare', '-b', 'main', 'hub.git');
  at(dir, 'clone', '--quiet', 'hub.git', 'other');
  at(other, 'checkout', '-qB', 'main');
  publish(
    {
      'notes.txt': lines('1', '2', '3', '4', '5', '6'),
      'clash.txt': 'start\n',
      'old.txt': 'old\n',
      'package.json': JSON.stringify({ scripts: { dev: 'node dev.cjs' } }),
      'dev.cjs': `require('http').createServer((q, r) => r.end(q.url === '/notes' ? require('fs').readFileSync('notes.txt') : '<h1>Up</h1>')).listen(${port}, () => console.log('Local: http://localhost:${port}/'))`,
    },
    'first',
  );
  at(dir, 'clone', '--quiet', 'hub.git', 'app');
  s = await serve(dir, {
    FAKE_AI_CONNECTORS: [
      'claude.ai Notes: https://notes.example/mcp - ✔ Connected',
      'claude.ai Mail: https://mail.example/mcp - ✔ Connected',
      'local: node local.mjs - ✔ Connected',
    ].join('\n'),
  });
  pid = await s.scratch(root);
});
afterAll(async () => {
  await s.api(`/projects/${pid}/run/stop`, {});
  await s.close();
  await removeFolder(dir);
});
vi.setConfig({ testTimeout: 120_000, hookTimeout: 60_000 });

it('pulls into the project and the copy, and shows only the AI’s work as its own', async () => {
  const c = await s.conversation(pid);
  await c.ask('append mine to notes.txt');
  await c.ask('append mine to clash.txt');
  publish(
    {
      'notes.txt': lines('first', '2', '3', '4', '5', '6'),
      'clash.txt': 'theirs\n',
      'old.txt': null,
      'new.txt': 'new\n',
    },
    'from GitHub',
  );
  await c.ask('use project_pull');
  const { turns, review, run } = await c.read();
  const said = turns[2].said.join('\n');
  expect(said).toContain('Pulled 1 commits into main');
  expect(said).toContain('are as you had them: clash.txt.');
  // the project itself
  expect(text('notes.txt')).toBe(lines('first', '2', '3', '4', '5', '6'));
  expect(fs.existsSync(path.join(root, 'old.txt'))).toBe(false);
  // the copy follows it
  const copy = s.app.ai.copyOf(run)!;
  expect(at(copy, 'log', '-2', '--format=%s').split('\n')[1]).toBe('from GitHub');
  expect(fs.existsSync(path.join(copy, 'old.txt'))).toBe(false);
  expect(fs.readFileSync(path.join(copy, 'new.txt'), 'utf8').trim()).toBe('new');
  // its work alone is to review, on top of what came, and this turn's is not the pull's
  const change = (f: string) => review.changes.find((x: any) => x.path === f);
  expect(review.changes.map((x: any) => x.path)).not.toContain('new.txt');
  expect(review.changes.map((x: any) => x.path)).not.toContain('old.txt');
  expect(change('notes.txt').diff).toContain('+mine');
  expect(change('notes.txt').diff).not.toMatch(/^[+-]first/m);
  if (turns[2].changed) {
    const { diff } = (await s.api(c.at(`/turns/${turns[2].id}/changes`))).body;
    expect(diff).not.toMatch(/^[+-](first|theirs|new|old)/m);
  }
  // what clashes is named when it is applied, never written over
  const no = await s.api(c.at('/apply'), { files: ['notes.txt', 'clash.txt'] });
  expect(no).toMatchObject({ status: 409, body: { files: ['clash.txt'] } });
  expect((await s.api(c.at('/apply'), { files: ['notes.txt'] })).status).toBe(200);
  expect(text('notes.txt')).toBe(lines('first', '2', '3', '4', '5', '6', 'mine'));
  expect(text('clash.txt')).toBe('theirs\n');
});

it('takes a clash the AI has settled as its work on the new version', async () => {
  const c = await s.conversation(pid);
  await c.ask('append mine to clash.txt');
  publish({ 'clash.txt': 'theirs again\n' }, 'again');
  await c.ask('use project_pull');
  const copy = s.app.ai.copyOf((await c.read()).run)!;
  fs.writeFileSync(path.join(copy, 'clash.txt'), 'theirs again\nmine\n');
  await c.ask('use project_pull settled clash.txt');
  const { turns, review } = await c.read();
  expect(turns[2].said.join('\n')).toContain('Your working copy has it all.');
  const { diff } = review.changes.find((x: any) => x.path === 'clash.txt');
  expect(diff).toContain('+mine');
  expect(diff).not.toContain('+theirs');
  expect((await s.api(c.at('/apply'), { files: ['clash.txt'] })).status).toBe(200);
  expect(text('clash.txt')).toBe('theirs again\nmine\n');
  at(root, 'checkout', '--', '.');
});

it('leaves the copy whole when it cannot follow, and what the AI made in its changes', async () => {
  const c = await s.conversation(pid);
  await c.ask('append mine to notes.txt');
  const copy = s.app.ai.copyOf((await c.read()).run)!;
  const inCopy = (f: string) => fs.readFileSync(path.join(copy, f), 'utf8').replace(/\r/g, '');
  fs.mkdirSync(path.join(copy, 'plans'));
  fs.writeFileSync(path.join(copy, 'plans', 'a.md'), 'by the AI\n');
  const head = at(copy, 'rev-parse', 'HEAD');
  // a file where the AI has a folder: only one of them can be there
  publish({ plans: 'a file\n', '.gitignore': 'secret/\n' }, 'a file named plans');
  await c.ask('use project_pull');
  const files = async () => (await c.read()).review.changes.map((x: any) => x.path);
  expect((await c.read()).turns.at(-1).said.join(' ')).toContain('did not follow and is as it was: plans');
  expect(inCopy('plans/a.md')).toBe('by the AI\n');
  expect(at(copy, 'rev-parse', 'HEAD')).toBe(head);
  // gone again, but its folder is now one git does not look at
  publish({ plans: null, '.gitignore': 'secret/\nplans/\n' }, 'plans are not kept');
  await c.ask('use project_pull');
  expect((await c.read()).turns.at(-1).said.join(' ')).toContain('Your working copy has it all.');
  expect(await files()).toEqual(expect.arrayContaining(['notes.txt', 'plans/a.md']));
  expect(await files()).not.toContain('.gitignore');
  await s.api(c.at('/discard'), {});
});

it.runIf(process.platform === 'win32')('puts everything back when a file of the copy is held open', async () => {
  const c = await s.conversation(pid);
  await c.ask('append mine to notes.txt');
  const { run } = await c.read();
  const copy = s.app.ai.copyOf(run)!;
  const before = at(copy, 'status', '--porcelain');
  publish(
    { 'aaa.txt': 'new\n', 'dev.cjs': fs.readFileSync(path.join(other, 'dev.cjs'), 'utf8') + '\n// more\n' },
    'more',
  );
  const held = path.join(copy, 'dev.cjs');
  const holder = spawn('powershell', [
    '-NoProfile',
    '-Command',
    `$f=[IO.File]::Open('${held}','Open','Read','Read'); 'held'; Start-Sleep 60`,
  ]);
  await new Promise((r) => holder.stdout.once('data', r));
  await c.ask('use project_pull');
  holder.kill();
  expect((await c.read()).turns.at(-1).said.join(' ')).toContain('did not follow and is as it was');
  expect(fs.existsSync(path.join(copy, 'aaa.txt'))).toBe(false);
  expect(at(copy, 'status', '--porcelain')).toBe(before);
  // and it follows the next time
  await c.ask('use project_pull');
  expect((await c.read()).turns.at(-1).said.join(' ')).toContain('Your working copy has it all.');
  expect((await c.read()).review.changes.map((x: any) => x.path)).not.toContain('dev.cjs');
  await s.api(c.at('/discard'), {});
});

it('starts the connectors the conversation uses and no other, their tools looked up when needed', async () => {
  await s.api('/connectors', { name: 'crm', kind: 'stdio', command: 'node', args: ['crm.mjs'] });
  const c = await s.conversation(pid);
  const tools = async (more: object) => {
    await c.ask('show tools, show sources', more);
    const said = (await c.read()).turns.at(-1).said as string[];
    const list = said.find((x) => x.startsWith('tools: '))!;
    return { onDemand: list.includes('ToolSearch'), sources: said.find((x) => x.startsWith('sources: ')) };
  };
  expect(await tools({})).toEqual({ onDemand: false, sources: 'sources: project,local | off: none' });
  expect(await tools({ connectors: ['crm'] })).toEqual({
    onDemand: true,
    sources: 'sources: project,local | off: none',
  });
  expect(await tools({ connectors: ['claude.ai:Notes'] })).toEqual({
    onDemand: true,
    sources: 'sources: project,local | off: claude.ai Mail,local',
  });
});

it('reads only when the person says so', async () => {
  const c = await s.conversation(pid);
  await c.ask('use project_pull', { permission: 'read' });
  await c.ask('use project_run', { permission: 'read' });
  const { turns } = await c.read();
  expect(turns.map((t: any) => t.said.join(' '))).toEqual([
    expect.stringContaining('lets you read only'),
    expect.stringContaining('does not let you run commands'),
  ]);
  expect(
    (await s.api(`/projects/${pid}/browser/command`, { action: 'project_pull', conversation: c.cid })).body,
  ).toEqual({
    ok: false,
    error: 'Only a conversation at work can pull.',
  });
});

it('runs the project once its command is allowed, keeps it for next time, and leaves it running', async () => {
  const c = await s.conversation(pid);
  /** Answers the one question that waits, as a page would. */
  const answer = async (body: object) => {
    const gone = new AbortController();
    const r = await fetch(`${s.base}/projects/${pid}/browser/commands`, {
      headers: { authorization: `Bearer ${s.token}` },
      signal: gone.signal,
    });
    const first = Buffer.from((await r.body!.getReader().read()).value!).toString('utf8');
    gone.abort();
    const { asks } = JSON.parse(first.slice(6));
    await s.api(`/projects/${pid}/browser/results/${asks[0].id}`, body);
    return asks[0].args;
  };
  const asking = async () => (await s.api(`/projects/${pid}/conversations`)).body.some((x: any) => x.asking);
  const job = async () => (await c.start('use project_run')).body.job as string;

  let n = await job();
  await until(asking, (x) => x === true, 'the person is asked');
  expect(await answer({ ok: false, error: 'The person denied it.' })).toEqual({
    tool_name: 'Bash',
    input: { command: 'npm run dev' },
    run: true,
  });
  await s.app.jobs.wait(n);
  expect((await c.read()).turns[0].said.join(' ')).toContain('The person denied it.');

  n = await job();
  await until(asking, (x) => x === true, 'the person is asked again');
  await answer({ ok: true, data: { allow: true } });
  await s.app.jobs.wait(n);
  expect((await c.read()).turns[1].said.join(' ')).toContain(`The project runs at http://localhost:${port}/`);
  expect(await (await fetch(`http://localhost:${port}/`)).text()).toBe('<h1>Up</h1>');
  expect((await s.api(`/forge/settings?project=${pid}`)).body.effective).toMatchObject({
    devCommand: 'npm run dev',
    devUrl: `http://localhost:${port}/`,
  });
  // set by now: nobody is asked
  await s.api(`/projects/${pid}/run/stop`, {});
  await c.ask('use project_run');
  expect((await c.read()).turns[2].said.join(' ')).toContain('The project runs at');
});

it('runs the AI’s own version for it to look at, and still knows its work from the server’s (D214)', async () => {
  await s.api(`/projects/${pid}/run/stop`, {});
  const c = await s.conversation(pid);
  await c.ask('append mine to notes.txt');
  // what it wrote would run: the person is asked, once for each message
  const job = (await c.start('use project_try')).body.job as string;
  await until(
    async () => (await s.api(`/projects/${pid}/conversations`)).body.some((x: any) => x.asking),
    (x) => x === true,
    'the person is asked',
  );
  const page = await fetch(`${s.base}/projects/${pid}/browser/commands`, {
    headers: { authorization: `Bearer ${s.token}` },
  });
  const reader = page.body!.getReader();
  const { value } = await reader.read();
  await reader.cancel();
  const [ask] = JSON.parse(new TextDecoder().decode(value).split('\n')[0]!.slice(6)).asks;
  expect(ask.args).toMatchObject({ input: { command: 'npm run dev' }, run: true });
  await s.api(`/projects/${pid}/browser/results/${ask.id}`, { ok: true, data: { allow: true } });
  await s.app.jobs.wait(job);
  const said = async () => (await c.read()).turns.at(-1).said.join(' ');
  expect(await said()).toContain('Your version runs at http://localhost:');
  // what it changed, which the project does not have
  const version = (await s.api(c.at('/version'))).body;
  expect(version.state).toBe('running');
  expect(await (await fetch(`http://localhost:${version.port}/notes`)).text()).toContain('mine');
  expect(text('notes.txt')).not.toContain('mine');
  // what it writes while its version runs is still its own
  await c.ask('append mine to clash.txt');
  expect((await c.read()).review.changes.map((x: any) => x.path)).toEqual(
    expect.arrayContaining(['clash.txt', 'notes.txt']),
  );
  // again, with full access: a new start, with nobody asked, and no word given for the next times
  await c.ask('use project_try', { permission: 'full' });
  expect(await said()).toContain('Your version runs at');
  expect((await s.api(c.at('/version'), {})).body.error).toBe('version_confirm');
  // another conversation's is not ended for it
  const d = await s.conversation(pid);
  await d.ask('use project_try', { permission: 'full' });
  expect((await d.read()).turns.at(-1).said.join(' ')).toContain('another conversation');
  await s.api(c.at('/version'), undefined, 'DELETE');
  await c.ask('use project_try', { permission: 'read' });
  expect(await said()).toContain('does not let you run commands');
});
