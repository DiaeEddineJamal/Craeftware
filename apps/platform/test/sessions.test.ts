/*
 * Follow-ups in each AI's own session (DECISIONS.md D141), with the fake CLIs, which keep every message they
 * were given: a follow-up must send only what that AI has not seen, never the rules or an earlier turn
 * again, and must never leave an AI believing in code that was discarded or undone.
 */
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { create } from '@craeftware/cli';
import { createPlatform } from '../server/app.js';
import { createHome } from '../server/home.js';
import { leftIn } from '../server/ai.js';
import { removeFolder, until } from './crash/start.js';
// @ts-expect-error: a plain .mjs helper, shared with the e2e platform
import { fakeAiEnv } from './fake-cli/bin.mjs';

type Cli = 'claude' | 'codex';
type Saved = { id: string; cli: Cli; cwd: string; messages: string[]; args: string[][] };
const TOKEN = 'sessions-token';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-sessions-'));
let server: Server;
let base: string;
let pid: string;
let bin: string;
let root: string;
const home = path.join(dir, 'home');

const api = async (p: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') => {
  const r = await fetch(`${base}/api${p}`, {
    method,
    headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return (await r.json()) as any;
};
const at = (cid: string, route = '') => `/projects/${pid}/conversations/${cid}${route}`;
const conversation = async () => (await api(`/projects/${pid}/conversations`, {})).id as string;
const turn = async (cid: string, cli: Cli, prompt: string, more: object = {}) => {
  const before = (await api(at(cid))).turns.length;
  const r = await api(at(cid, '/turns'), { cli, prompt, ...more });
  expect(r.error).toBeUndefined();
  const c = await until(
    () => api(at(cid)),
    (x) => x.turns.length > before && !x.job && x.turns.every((t: any) => t.outcome !== 'working'),
    `${cli} ended "${prompt}"`,
  );
  return c.turns.at(-1);
};
/** The sessions the fake CLIs hold whose folder is this conversation's, by CLI, oldest first. */
const sessions = (cid: string, cli: Cli): Saved[] => {
  const folder = path.join(bin, 'sessions');
  return (fs.existsSync(folder) ? fs.readdirSync(folder) : [])
    .map((f) => path.join(folder, f))
    .sort((a, b) => fs.statSync(a).birthtimeMs - fs.statSync(b).birthtimeMs)
    .map((f) => JSON.parse(fs.readFileSync(f, 'utf8')) as Saved)
    .filter((s) => s.cli === cli && path.basename(s.cwd) === cid);
};
const last = (cid: string, cli: Cli) => sessions(cid, cli).at(-1)!.messages.at(-1)!;
const RULES = 'You are changing a Craeftware client project';

beforeAll(async () => {
  root = (await create(path.join(dir, 'client'), { from: 'starter', git: false })).root;
  const fake = fakeAiEnv();
  bin = fake.bin;
  const env = {
    ...fake.env,
    CODEX_HOME: path.join(dir, 'codex-home'),
    CLAUDE_CONFIG_DIR: path.join(dir, 'claude-home'),
  };
  server = createPlatform({ home: createHome(home), token: TOKEN, aiEnv: env }).listen(0, '127.0.0.1');
  server.keepAliveTimeout = 120_000;
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
  pid = (await api('/projects', { path: root })).id;
}, 120_000);
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await removeFolder(dir);
});

// each test starts several programs, slow on a busy computer
vi.setConfig({ testTimeout: 120_000 });

it('gives an AI the picture the other one made, and a file sent to it, once (D175)', async () => {
  const cid = await conversation();
  await turn(cid, 'claude', 'hello');
  // one another conversation's Codex makes at the same time is not this one's (D202)
  const made = path.join(dir, 'codex-home', 'generated_images', 'another-thread');
  fs.mkdirSync(made, { recursive: true });
  fs.writeFileSync(path.join(made, 'secret.png'), 'another client');
  const soon = new Date(Date.now() + 20_000);
  fs.utimesSync(path.join(made, 'secret.png'), soon, soon);
  expect((await turn(cid, 'codex', 'draw a camel')).images).toHaveLength(1);
  fs.rmSync(made, { recursive: true });

  await turn(cid, 'claude', 'what do you think of it');
  const sent = last(cid, 'claude');
  expect(sent).toContain('- .atelier/camel.png (picture made by Codex CLI for "draw a camel")');
  const copy = sessions(cid, 'claude').at(-1)!.cwd;
  expect(fs.readFileSync(path.join(copy, '.atelier', 'camel.png'), 'utf8')).toBe('a camel');
  await turn(cid, 'claude', 'thanks');
  expect(last(cid, 'claude')).toBe('thanks');
  // still there in a fresh copy, where it knows it to be
  await api(at(cid, '/discard'), {});
  await turn(cid, 'claude', 'again');
  expect(fs.existsSync(path.join(copy, '.atelier', 'camel.png'))).toBe(true);
});

describe('a command left in the background (D187)', () => {
  it('ends the turn with the answer when it is a server', async () => {
    const cid = await conversation();
    const began = Date.now();
    const t = await turn(cid, 'claude', 'leave a server');
    // the pretend one goes on for a minute
    expect(Date.now() - began).toBeLessThan(40_000);
    expect(t).toMatchObject({ outcome: 'pending' });
    expect(t.files.length).toBeGreaterThan(0);
    expect(t.said.join()).not.toContain('The job ended well.');
    // the session is there for what comes next
    await turn(cid, 'claude', 'and then');
    expect(sessions(cid, 'claude')).toHaveLength(1);
  });
  it('waits for one that ends, and for what the AI says of it', async () => {
    const t = await turn(await conversation(), 'claude', 'leave a job');
    expect(t).toMatchObject({ outcome: 'pending' });
    expect(t.said.at(-1)).toBe('The job ended well.');
  });
  it('is read from what Claude Code says', () => {
    const said = (content: unknown) =>
      JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', content }] } });
    const text = 'Command running in background with ID: b7. Output is being written to: C:\\a b\\b7.output. You will';
    const file = { id: 'b7', path: 'C:\\a b\\b7.output' };
    expect(leftIn(said(text))).toEqual({ file });
    expect(leftIn(said([{ type: 'text', text }]))).toEqual({ file });
    expect(leftIn(said('The report is written to: x.output'))).toBeNull();
    const tasks = [{ task_id: 'b7' }, { task_id: 'a1' }];
    expect(leftIn(JSON.stringify({ type: 'system', subtype: 'background_tasks_changed', tasks }))).toEqual({
      tasks: ['b7', 'a1'],
    });
  });
});

it('shows a tool it does not know as a step, never as words of the answer (D187)', async () => {
  const t = await turn(await conversation(), 'claude', 'use a new tool');
  expect(t.actions).toEqual(expect.arrayContaining(['MCP Teleport', 'Task Look around']));
  expect(t.said.join()).not.toMatch(/Teleport|Agent/);
});

describe.each(['claude', 'codex'] as Cli[])('a follow-up to %s', (cli) => {
  it('sends the new request and nothing else', async () => {
    const cid = await conversation();
    await turn(cid, cli, 'first thing');
    await turn(cid, cli, 'second thing');
    await turn(cid, cli, 'third thing');
    const [s, ...others] = sessions(cid, cli);
    expect(others).toEqual([]);
    expect(s!.messages[0]).toContain(RULES);
    expect(s!.messages.slice(1)).toEqual(['second thing', 'third thing']);
  });

  it('reports what the turn used, not the session', async () => {
    const cid = await conversation();
    const uses = [];
    for (const p of ['one', 'two', 'three']) uses.push((await turn(cid, cli, p)).usage);
    if (cli === 'claude')
      for (const u of uses) {
        expect(u).toMatchObject({ input: 120, output: 30, model: 'fake-model', window: 200000 });
        expect(u.cost).toBeCloseTo(0.002, 6);
      }
    // Codex's context is its last call's, from its own session file, not the sum it reports
    else
      expect(uses).toEqual([
        { input: 1000, output: 10, context: 701 },
        { input: 1000, output: 10, context: 702 },
        { input: 1000, output: 10, context: 703 },
      ]);
  });

  it('after Discard, says the changes are gone and the folder is fresh', async () => {
    const cid = await conversation();
    await turn(cid, cli, 'paint the hall');
    await api(at(cid, '/discard'), {});
    await turn(cid, cli, 'paint the kitchen');
    const sent = last(cid, cli);
    expect(sent).toContain('"paint the hall": discarded by the person, not in the project.');
    expect(sent).toContain('a fresh copy of the project');
    expect(sent).not.toContain(RULES);
    expect(sent.endsWith('The request:\npaint the kitchen')).toBe(true);
    // said once
    await turn(cid, cli, 'and the door');
    expect(last(cid, cli)).toBe('and the door');
    await api(at(cid, '/discard'), {});
  });

  it('after Apply, says what was applied and what was left out; after Undo, that it is gone', async () => {
    const cid = await conversation();
    const done = await turn(cid, cli, 'paint the hall');
    const files = done.files.map((f: any) => f.path) as string[];
    const chosen = files.find((f) => f.startsWith('custom/'))!;
    await api(at(cid, '/apply'), { files: [chosen] });
    await turn(cid, cli, 'next');
    expect(last(cid, cli)).toContain(`"paint the hall": applied to the project: ${chosen}`);
    for (const f of files.filter((x) => x !== chosen)) expect(last(cid, cli)).toMatch(new RegExp(`left out.*${f}`));
    await api(at(cid, '/discard'), {});
    await api(at(cid, '/undo'), {});
    await turn(cid, cli, 'again');
    expect(last(cid, cli)).toMatch(
      /"paint the hall": applied .* then undone by the person: not in the project any more/,
    );
    expect(last(cid, cli)).toContain('"next": discarded');
    await api(at(cid, '/discard'), {});
  });

  it('after Compact, starts from the summary: Claude in its own session, compacted; Codex in a new one', async () => {
    const cid = await conversation();
    await turn(cid, cli, 'first thing');
    const { summary } = await api(at(cid, '/compact'), { cli });
    if (cli === 'claude') {
      // with all it read and did, not only what was said (D202)
      expect(summary).toBe("Claude's own summary of 1 message(s).");
      await turn(cid, cli, 'go on');
      expect(sessions(cid, cli)).toHaveLength(1);
      expect(last(cid, cli)).toContain(RULES);
      expect(last(cid, cli)).not.toContain('first thing');
      // the other AI is given that summary
      await turn(cid, 'codex', 'and you');
      expect(last(cid, 'codex')).toContain("Claude's own summary");
      return;
    }
    await turn(cid, cli, 'go on');
    expect(sessions(cid, cli)).toHaveLength(2);
    expect(last(cid, cli)).toContain(RULES);
    expect(last(cid, cli)).toContain('A summary of the conversation before (compacted)');
    expect(last(cid, cli)).not.toContain('first thing');
    await turn(cid, cli, 'and on');
    expect(last(cid, cli)).toBe('and on');
  });

  it('Compact can be stopped, and then nothing of the conversation changed (D205)', async () => {
    const cid = await conversation();
    await turn(cid, cli, 'much to sum up');
    // Codex's conversation is summed up by Claude here
    const compact = api(at(cid, '/compact'), { cli: 'claude' });
    await until(
      () => api(at(cid)),
      (c) => c.compacting,
      'compacting',
    );
    await new Promise((r) => setTimeout(r, 1500));
    await api(at(cid, '/stop'), {});
    expect((await compact).error).toBe('ai_stopped');
    const c = await api(at(cid));
    expect([c.summary, c.compactedAt, c.compacting]).toEqual([undefined, undefined, undefined]);
    await turn(cid, cli, 'go on');
    expect(sessions(cid, cli)).toHaveLength(1);
  });

  it.runIf(cli === 'claude')('keeps the file tools in the copy, but for full access (D202)', async () => {
    const cid = await conversation();
    const settingsOf = () => {
      const args = sessions(cid, cli).at(-1)!.args.at(-1)!;
      expect(args[args.indexOf('--allowedTools') + 1]).not.toMatch(/\b(Read|Edit|Write|Glob|Grep)\b/);
      const at = args.indexOf('--settings');
      return at < 0 ? {} : JSON.parse(fs.readFileSync(args[at + 1]!, 'utf8'));
    };
    await turn(cid, cli, 'first thing');
    expect(settingsOf().permissions.blockWritesOutsideWorkingDirectories).toBe(true);
    for (const rule of settingsOf().permissions.allow)
      expect(rule).toMatch(/^Read\(\/\/.+\/(skills|plugins)(\/.*)?\)$/);
    await turn(cid, cli, 'second thing', { permission: 'full' });
    expect(settingsOf().permissions).toBeUndefined();
    await api(at(cid, '/discard'), {});
  });

  it.runIf(cli === 'claude')('tells the other AI what became of the changes before Compact (D202)', async () => {
    const cid = await conversation();
    await turn(cid, cli, 'paint the hall');
    await api(at(cid, '/discard'), {});
    await api(at(cid, '/compact'), { cli });
    await turn(cid, 'codex', 'and you');
    expect(last(cid, 'codex')).toMatch(/Claude's own summary[\s\S]*"paint the hall": discarded by the person/);
    await api(at(cid, '/discard'), {});
  });

  it('compacts what the other AI said too, from the very beginning (D202)', async () => {
    const cid = await conversation();
    await turn(cid, cli, 'first thing');
    await turn(cid, cli === 'claude' ? 'codex' : 'claude', 'second thing');
    const { summary } = await api(at(cid, '/compact'), { cli });
    // Claude's session did not see the other's turn, so its own summary is not the conversation's
    if (cli === 'claude') expect(summary).toBe('A summary.');
    expect((await api(at(cid))).summaryUpTo).toBe(2);
    await api(at(cid, '/discard'), {});
  });

  it('when its session is gone, gets the conversation as text, in the same turn', async () => {
    const cid = await conversation();
    await turn(cid, cli, 'first thing');
    fs.rmSync(path.join(bin, 'sessions', `${sessions(cid, cli)[0]!.id}.json`));
    const t = await turn(cid, cli, 'go on');
    expect(t.outcome).toBe('pending');
    // what the missing session made the CLI say stays out of the reply
    expect(t.said.join('\n')).not.toMatch(/No conversation found|no rollout found/);
    expect(last(cid, cli)).toContain(RULES);
    expect(last(cid, cli)).toContain(': first thing');
    await turn(cid, cli, 'and on');
    expect(last(cid, cli)).toBe('and on');
  });

  it('is told of changed instructions, memory and rules, once', async () => {
    const cid = await conversation();
    await turn(cid, cli, 'first thing');
    await api(`/projects/${pid}/atelier/instructions`, { instructions: 'Use lime plaster.' }, 'PUT');
    const note = await api(`/projects/${pid}/atelier/memory`, { text: 'The hall faces north.' });
    await turn(cid, cli, 'two');
    expect(last(cid, cli)).toContain('They are now:\nUse lime plaster.');
    expect(last(cid, cli)).toContain('New in your memory of this project and the person:\n- The hall faces north.');
    expect(last(cid, cli)).not.toContain(RULES);
    await turn(cid, cli, 'three');
    expect(last(cid, cli)).toBe('three');
    await api(`/projects/${pid}/atelier/memory/${note.id}`, undefined, 'DELETE');
    await api('/forge/settings', { scope: pid, values: { commands: false } }, 'PUT');
    await turn(cid, cli, 'four');
    expect(last(cid, cli)).toContain('memory of this project and the person was');
    expect(last(cid, cli)).toContain('These rules replace the ones you were given before.');
    expect(last(cid, cli)).toContain("don't run commands");
    await api('/forge/settings', { scope: pid, values: { commands: null } }, 'PUT');
    await api(`/projects/${pid}/atelier/instructions`, { instructions: '' }, 'PUT');
  });

  it('keeps the permission picked, on every turn', async () => {
    const cid = await conversation();
    await turn(cid, cli, 'first thing', { permission: 'full' });
    await turn(cid, cli, 'look only', { permission: 'read' });
    const args = sessions(cid, cli)[0]!.args;
    const of = (a: string[]) => a[a.indexOf(cli === 'claude' ? '--permission-mode' : '--sandbox') + 1];
    expect(args.map(of)).toEqual(
      cli === 'claude' ? ['bypassPermissions', 'plan'] : ['danger-full-access', 'read-only'],
    );
  });
});

describe('a follow-up to Codex', () => {
  it('names its folder and its sandbox before `resume`, so it never works in another folder', async () => {
    const cid = await conversation();
    await turn(cid, 'codex', 'first thing');
    // the folder of the first copy is still held: the next copy is made beside it
    const first = path.join(home, 'worktrees', cid);
    await api(at(cid, '/discard'), {});
    fs.mkdirSync(first, { recursive: true });
    const held = fs.openSync(path.join(first, 'held.txt'), 'w');
    fs.writeFileSync(
      path.join(home, 'runs', 'ffffffffffffffff.json'),
      JSON.stringify({ id: 'ffffffffffffffff', root, copy: first, ignore: `${first}.ignore`, working: false, pid: 1 }),
    );
    const t = await turn(cid, 'codex', 'second thing');
    fs.closeSync(held);
    expect(t.files.map((f: any) => f.path)).toContain('custom/routes.ts');
    expect(fs.readdirSync(first)).toEqual(['held.txt']);
    const args = sessions(cid, 'codex')[0]!.args[1]!;
    const resume = args.indexOf('resume');
    expect(resume).toBeGreaterThan(0);
    for (const flag of ['-C', '--sandbox', '--skip-git-repo-check']) {
      expect(args.indexOf(flag)).toBeGreaterThan(0);
      expect(args.indexOf(flag)).toBeLessThan(resume);
    }
    expect(args).not.toContain('--ephemeral');
    fs.rmSync(path.join(home, 'runs', 'ffffffffffffffff.json'));
  });
});

describe('two AIs in one conversation', () => {
  it('each gets the other’s turns once, as text, and its own never again', async () => {
    const cid = await conversation();
    await turn(cid, 'claude', 'one for Claude');
    await turn(cid, 'codex', 'two for Codex');
    // Codex is new to the conversation: everything, as before
    expect(last(cid, 'codex')).toContain(RULES);
    expect(last(cid, 'codex')).toContain('Request (answered by Claude Code): one for Claude');
    await turn(cid, 'claude', 'three for Claude');
    const third = last(cid, 'claude');
    expect(third).toContain('Since your last answer in this conversation:');
    expect(third).toContain('Request (answered by Codex CLI): two for Codex');
    expect(third).not.toContain('one for Claude');
    expect(third).not.toContain(RULES);
    await turn(cid, 'codex', 'four for Codex');
    const fourth = last(cid, 'codex');
    expect(fourth).toContain('three for Claude');
    expect(fourth).not.toMatch(/one for Claude|two for Codex/);
    await turn(cid, 'codex', 'five for Codex');
    expect(last(cid, 'codex')).toBe('five for Codex');
  });
});

describe('a long message (D152)', () => {
  it('goes whole to the AI asked, and shortened when the other AI is told of it', async () => {
    const cid = await conversation();
    const long = `long one ${'z'.repeat(15_000)} FINIS`;
    await turn(cid, 'claude', long);
    expect(last(cid, 'claude')).toContain('FINIS');
    await turn(cid, 'codex', 'next');
    expect(last(cid, 'codex')).toContain('zzz… (cut here)');
    expect(last(cid, 'codex')).not.toContain('FINIS');
    expect((await api(at(cid, '/turns'), { cli: 'claude', prompt: 'z'.repeat(20_001) })).error).toBe('ai_prompt');
  });
});

describe('a turn that did not end well', () => {
  it('stopped: its session goes on, told that it was stopped and what is left of its work', async () => {
    const cid = await conversation();
    await turn(cid, 'claude', 'first thing');
    await api(at(cid, '/turns'), { cli: 'claude', prompt: 'edit then wait' });
    const c = await until(
      () => api(at(cid)),
      (x) => !!x.run && sessions(cid, 'claude')[0]!.messages.length === 2,
      'at work',
    );
    await until(
      async () => fs.readFileSync(path.join(home, 'worktrees', cid, 'custom', 'hooks.ts'), 'utf8'),
      (x) => x.includes('half-done'),
      'half done',
    );
    await api(`/projects/${pid}/ai/${c.run}/cancel`, {});
    await until(
      () => api(at(cid)),
      (x) => x.turns.at(-1).outcome === 'stopped',
      'stopped',
    );
    await turn(cid, 'claude', 'carry on');
    expect(sessions(cid, 'claude')).toHaveLength(1);
    expect(last(cid, 'claude')).toContain(
      '"edit then wait": stopped before it finished; what it changed is on the working copy you are in now',
    );
    expect(last(cid, 'claude')).not.toContain(RULES);
  });

  it('failed: the next one goes on in its session, and only a second failure in a row starts a new one (D205)', async () => {
    const cid = await conversation();
    await turn(cid, 'claude', 'first thing');
    expect((await turn(cid, 'claude', 'please fail')).outcome).toBe('failed');
    // it failed at once in its own session, so it was tried again in a new one, which failed too
    expect(sessions(cid, 'claude')).toHaveLength(2);
    await turn(cid, 'claude', 'try again');
    expect(sessions(cid, 'claude')).toHaveLength(2);
    expect(last(cid, 'claude')).not.toContain(RULES);
    expect(last(cid, 'claude')).toContain('please fail');
    await turn(cid, 'claude', 'please fail');
    const before = sessions(cid, 'claude').length;
    await turn(cid, 'claude', 'please fail');
    await turn(cid, 'claude', 'once more');
    expect(sessions(cid, 'claude').length).toBeGreaterThan(before);
    expect(last(cid, 'claude')).toContain(RULES);
  });

  it('a network lost: the same session, once; a conversation too long for it: a new one (D205)', async () => {
    const cid = await conversation();
    await turn(cid, 'claude', 'first thing');
    await turn(cid, 'claude', 'break with "Unable to connect to API"');
    await turn(cid, 'claude', 'go on');
    expect(sessions(cid, 'claude')).toHaveLength(1);
    expect(sessions(cid, 'claude')[0]!.messages.filter((m) => /^(.*\n)*break with/.test(m))).toHaveLength(1);
    // tried again at once in a new one, which is too long as well: neither is kept
    await turn(cid, 'claude', 'break with "Prompt is too long"');
    const before = sessions(cid, 'claude').length;
    await turn(cid, 'claude', 'go on');
    expect(sessions(cid, 'claude')).toHaveLength(before + 1);
    expect(last(cid, 'claude')).toContain(RULES);
  });

  it('summed up by its own CLI: the rules and the instructions go again', async () => {
    const cid = await conversation();
    await api(`/projects/${pid}/atelier/instructions`, { instructions: 'Use lime plaster.' }, 'PUT');
    await turn(cid, 'claude', 'first thing');
    await turn(cid, 'claude', 'compact yourself');
    await turn(cid, 'claude', 'go on');
    expect(last(cid, 'claude')).toContain(RULES);
    expect(last(cid, 'claude')).toContain('Use lime plaster.');
    expect(last(cid, 'claude')).not.toContain('first thing');
    await turn(cid, 'claude', 'and on');
    expect(last(cid, 'claude')).toBe('and on');
    await api(`/projects/${pid}/atelier/instructions`, { instructions: '' }, 'PUT');
  });
});
