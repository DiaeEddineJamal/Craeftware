/*
 * Optional AI on the platform's server (DECISIONS.md D65–D69), with fake CLIs on a PATH that has no
 * real one: detection, a run in a copy of the project with its activity, the changes with what the
 * rules refuse, applying only what is allowed and chosen, a failed and a cancelled run.
 */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net, { type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { create } from '@frescokit/cli';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createPlatform } from '../server/app.js';
import { BROWSER_RULE, BROWSER_RULE_SCRATCH, RULES, rulesFor, SCRATCH_RULES } from '../server/ai.js';
import { createHome } from '../server/home.js';
// @ts-expect-error: a plain .mjs helper, shared with the e2e platform
import { fakeAiEnv } from './fake-cli/bin.mjs';

const TOKEN = crypto.randomBytes(16).toString('hex');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frescokit-ai-'));
const servers: Server[] = [];
let root: string;
afterAll(async () => {
  for (const s of servers) await new Promise((r) => s.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

async function platform(env: NodeJS.ProcessEnv) {
  const home = createHome(path.join(dir, `home-${servers.length}`));
  const server = createPlatform({ home, token: TOKEN, aiEnv: env }).listen(0, '127.0.0.1');
  // as in serve.ts: long git calls on the shared thread must not end a connection
  server.keepAliveTimeout = 120_000;
  servers.push(server);
  await new Promise((r) => server.once('listening', r));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  const api = async (p: string, init: { method?: string; body?: unknown } = {}) => {
    const r = await fetch(base + p, {
      method: init.method ?? 'GET',
      headers: { authorization: `Bearer ${TOKEN}`, ...(init.body ? { 'content-type': 'application/json' } : {}) },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
    const text = await r.text();
    let body: any = text;
    try {
      body = JSON.parse(text);
    } catch {
      /* server-sent events */
    }
    return { status: r.status, body };
  };
  const id = (await api('/api/projects', { method: 'POST', body: { path: root } })).body.id as string;
  /** The job's events, once it ended. */
  const follow = async (job: string) =>
    (await api(`/api/jobs/${job}/events`)).body
      .split('\n\n')
      .filter(Boolean)
      .map((l: string) => JSON.parse(l.replace(/^data: /, '')));
  /** A plain request: headers and bytes. */
  const raw = (p: string) => fetch(base + p, { headers: { authorization: `Bearer ${TOKEN}` } });
  return { api, id, follow, raw, home, base };
}

beforeAll(async () => {
  root = (await create(path.join(dir, 'client'), { from: 'starter', git: false })).root;
}, 120_000);

// many git and CLI starts each, slow on a busy computer
vi.setConfig({ testTimeout: 120_000 });

describe('the AI CLIs', () => {
  it('are found when installed and signed in, with their sign-in method and never a key', async () => {
    const { api } = await platform(fakeAiEnv().env);
    const clis = (await api('/api/ai')).body;
    expect(clis).toEqual([
      { name: 'claude', label: 'Claude Code', version: '9.9.9', signedIn: true, method: 'claude.ai' },
      { name: 'codex', label: 'Codex CLI', version: '9.9.9', signedIn: true, method: 'Logged in using ChatGPT' },
    ]);
  });

  it('are not offered when missing or signed out', async () => {
    expect((await (await platform(fakeAiEnv([]).env)).api('/api/ai')).body).toEqual([]);
    const { api, id } = await platform({ ...fakeAiEnv().env, FAKE_AI_SIGNED_OUT: '1' });
    expect((await api('/api/ai')).body.map((c: any) => c.signedIn)).toEqual([false, false]);
    const r = await api(`/api/projects/${id}/ai`, { method: 'POST', body: { cli: 'claude', prompt: 'add a hook' } });
    expect(r).toMatchObject({ status: 400, body: { error: 'ai_unavailable' } });
  });
});

describe('a run', () => {
  let p: Awaited<ReturnType<typeof platform>>;
  beforeAll(async () => {
    // the person's own Claude and Codex folders, made up: a skill installed, no models cached (D115)
    const claudeDir = path.join(dir, 'claude-home');
    fs.mkdirSync(path.join(claudeDir, 'skills', 'frescokit-test-skill'), { recursive: true });
    fs.writeFileSync(
      path.join(claudeDir, 'skills', 'frescokit-test-skill', 'SKILL.md'),
      '---\nname: frescokit-test-skill\ndescription: A skill for the tests.\n---\nDo the thing.\n',
    );
    const codexDir = path.join(dir, 'codex-home');
    fs.mkdirSync(codexDir, { recursive: true });
    p = await platform({ ...fakeAiEnv().env, CLAUDE_CONFIG_DIR: claudeDir, CODEX_HOME: codexDir });
  });

  it('works in a copy, shows what it does, and returns its changes with what the rules refuse', async () => {
    const before = fs.readFileSync(path.join(root, 'custom/hooks.ts'), 'utf8');
    const r = await p.api(`/api/projects/${p.id}/ai`, {
      method: 'POST',
      body: { cli: 'claude', prompt: 'add a hook' },
    });
    expect(r.status).toBe(200);
    const events = await p.follow(r.body.job);
    const lines = events.filter((e: any) => e.type === 'line').map((e: any) => e.text);
    expect(lines).toContain('Looking at the hooks.');
    expect(lines).toContain('Edit custom/hooks.ts');
    // the web stays off unless asked for (D104)
    expect(lines.some((l: string) => l.startsWith('Web'))).toBe(false);
    const done = events.at(-1);
    expect(done.type).toBe('done');
    const changes = done.result.changes as any[];
    expect(changes.map((c) => [c.path, c.kind, c.allowed, c.reason ?? null]).sort()).toEqual(
      [
        // the Atelier may change the whole project (D116): core is allowed, with its warning
        ['AI.md', 'added', true, null],
        ['core/server.ts', 'changed', true, 'file_core'],
        ['custom/hooks.ts', 'changed', true, null],
        ['custom/notes/ai.md', 'added', true, null],
      ].sort(),
    );
    expect(changes.find((c) => c.path === 'custom/hooks.ts').diff).toContain(
      '+// written by the fake Claude Code: add a hook',
    );
    // the project is untouched until it is applied
    expect(fs.readFileSync(path.join(root, 'custom/hooks.ts'), 'utf8')).toBe(before);
    expect(fs.existsSync(path.join(root, 'AI.md'))).toBe(false);

    // apply: only what is chosen
    const applied = await p.api(`/api/projects/${p.id}/ai/${done.result.run}/apply`, {
      method: 'POST',
      body: { files: ['custom/hooks.ts', 'AI.md'] },
    });
    expect(applied.body.applied.sort()).toEqual(['AI.md', 'custom/hooks.ts']);
    fs.rmSync(path.join(root, 'AI.md'));
    expect(fs.readFileSync(path.join(root, 'custom/hooks.ts'), 'utf8')).toContain('written by the fake Claude Code');
    expect(fs.readFileSync(path.join(root, 'core/server.ts'), 'utf8')).not.toContain('a quick fix in core');
    expect(fs.existsSync(path.join(root, 'custom/notes/ai.md'))).toBe(false);
    // the run is gone once applied
    expect(
      (await p.api(`/api/projects/${p.id}/ai/${done.result.run}/apply`, { method: 'POST', body: { files: [] } }))
        .status,
    ).toBe(404);
  });

  it('runs Codex the same way', async () => {
    const r = await p.api(`/api/projects/${p.id}/ai`, {
      method: 'POST',
      body: { cli: 'codex', prompt: 'add a route' },
    });
    const done = (await p.follow(r.body.job)).at(-1);
    expect(done.result.changes.map((c: any) => [c.path, c.allowed])).toEqual([['custom/routes.ts', true]]);
    await p.api(`/api/projects/${p.id}/ai/${done.result.run}`, { method: 'DELETE' });
  });

  it('keeps Codex’s own setup and diagnostics out of the reply (D114)', async () => {
    const r = await p.api(`/api/projects/${p.id}/ai`, { method: 'POST', body: { cli: 'codex', prompt: 'hi' } });
    const events = await p.follow(r.body.job);
    const lines = events.filter((e: any) => e.type === 'line').map((e: any) => e.text);
    expect(lines.some((l: string) => /WARNING|ERROR codex_mcp/.test(l))).toBe(false);
    expect(events.at(-1).type).toBe('done');
    await p.api(`/api/projects/${p.id}/ai/${events.at(-1).result.run}`, { method: 'DELETE' });
  });

  it('shows an image an AI made, and only images inside the project (D114)', async () => {
    const r = await p.api(`/api/projects/${p.id}/ai`, {
      method: 'POST',
      body: { cli: 'codex', prompt: 'make a hero image' },
    });
    const done = (await p.follow(r.body.job)).at(-1);
    expect(done.result.changes.map((c: any) => c.path)).toContain('custom/assets/hero.png');
    const base = `/api/projects/${p.id}/ai/image?run=${done.result.run}&path=`;
    const image = await p.raw(base + 'custom/assets/hero.png');
    expect(image.status).toBe(200);
    expect(image.headers.get('content-type')).toBe('image/png');
    expect((await p.raw(base + 'custom/routes.ts')).status).toBe(404);
    expect((await p.raw(base + encodeURIComponent('../../etc/passwd.png'))).status).toBe(404);
    await p.api(`/api/projects/${p.id}/ai/${done.result.run}`, { method: 'DELETE' });
  });

  it('searches the web only when asked, and says what it looked up (D104)', async () => {
    const r = await p.api(`/api/projects/${p.id}/ai`, {
      method: 'POST',
      body: { cli: 'claude', prompt: 'an events hook', web: true },
    });
    const events = await p.follow(r.body.job);
    const lines = events.filter((e: any) => e.type === 'line').map((e: any) => e.text);
    expect(lines).toContain('WebSearch an events hook');
    expect(lines).toContain('WebFetch https://docs.nestjs.com/techniques/events');
    await p.api(`/api/projects/${p.id}/ai/${events.at(-1).result.run}`, { method: 'DELETE' });
  });

  it('lets Codex search the web too when asked (D114)', async () => {
    const r = await p.api(`/api/projects/${p.id}/ai`, {
      method: 'POST',
      body: { cli: 'codex', prompt: 'an events hook', web: true },
    });
    const events = await p.follow(r.body.job);
    const lines = events.filter((e: any) => e.type === 'line').map((e: any) => e.text);
    expect(lines).toContain('WebSearch nest events');
    expect(lines).toContain('WebFetch https://docs.nestjs.com/techniques/events');
    await p.api(`/api/projects/${p.id}/ai/${events.at(-1).result.run}`, { method: 'DELETE' });
  });

  it("lists each CLI's models and the skills installed (D115)", async () => {
    const models = (await p.api('/api/ai/models')).body;
    expect(models.claude.map((m: any) => m.id)).toEqual(['fable', 'opus', 'sonnet', 'haiku']);
    expect(models.codex.map((m: any) => m.id)).toEqual(['default']);
    const skills = (await p.api(`/api/projects/${p.id}/ai/skills`)).body;
    expect(skills.claude).toEqual([{ name: 'frescokit-test-skill', description: 'A skill for the tests.' }]);
  });

  it('passes Fast and the permission picked to the command line (D116)', async () => {
    const r = await p.api(`/api/projects/${p.id}/ai`, {
      method: 'POST',
      body: { cli: 'claude', prompt: 'show choices', model: 'opus', speed: 'fast', permission: 'read' },
    });
    const lines = (await p.follow(r.body.job)).filter((e: any) => e.type === 'line').map((e: any) => e.text);
    expect(
      lines.some((l: string) =>
        /^--model opus \| --permission-mode plan \| --settings .*frescokit-fast-mode-\w+\.json \| no skill$/.test(l),
      ),
    ).toBe(true);
  });

  it('passes ultracode at the effort picked, in the same settings as Fast, and Codex its helper agents (D120)', async () => {
    const run = async (body: Record<string, unknown>) => {
      const r = await p.api(`/api/projects/${p.id}/ai`, { method: 'POST', body });
      return (await p.follow(r.body.job)).filter((e: any) => e.type === 'line').map((e: any) => e.text);
    };
    const claude = (extra: Record<string, unknown>) =>
      run({ cli: 'claude', prompt: 'show choices and show settings', model: 'opus', effort: 'medium', ...extra });
    const alone = await claude({ ultracode: true });
    /** Its one settings file, without what keeps its file tools in the copy (D202, sessions.test.ts). */
    const settings = (lines: string[]) => {
      const [, count, json] = /^settings x(\d): (.*)$/.exec(lines.find((l) => l.startsWith('settings x'))!)!;
      expect(count).toBe('1');
      const { permissions, ...rest } = JSON.parse(json!);
      expect(permissions.blockWritesOutsideWorkingDirectories).toBe(true);
      return rest;
    };
    expect(settings(alone)).toEqual({ ultracode: true });
    expect(
      alone.some((l: string) => /^--model opus \| --effort medium \| .*frescokit-ultracode-\w+\.json/.test(l)),
    ).toBe(true);
    // one --settings carries both
    expect(settings(await claude({ ultracode: true, speed: 'fast' }))).toEqual({ fastMode: true, ultracode: true });
    // only a real boolean turns it on (the others are in harness.test.ts)
    expect(settings(await claude({ ultracode: 'true' }))).toEqual({});
    // ultracode orchestrates through the Workflow tool: defined and allowed only when it is on
    const tools = async (extra: Record<string, unknown>) =>
      (await run({ cli: 'claude', prompt: 'show tools', ...extra })).find((l: string) => l.startsWith('tools: '))!;
    const [toolsList, allowedList] = (await tools({ ultracode: true })).slice(7).split(' | allowed: ');
    expect(toolsList.split(',')).toContain('Workflow');
    expect(allowedList.split(',')).toContain('Workflow');
    expect(await tools({})).not.toContain('Workflow');
    const codex = (extra: Record<string, unknown>) => run({ cli: 'codex', prompt: 'show features', ...extra });
    expect(await codex({ ultracode: true })).toContain('features: features.multi_agent_v2=true,features.plugins=false');
    expect(await codex({ ultracode: 'yes' })).toContain('features: features.plugins=false');
    // an @mention runs the other AI with its own pick
    const c = (await p.api(`/api/projects/${p.id}/conversations`, { method: 'POST', body: {} })).body;
    const r = await p.api(`/api/projects/${p.id}/conversations/${c.id}/turns`, {
      method: 'POST',
      body: { cli: 'claude', prompt: '@Codex show features', choices: { codex: { ultracode: true } } },
    });
    const lines = (await p.follow(r.body.job)).filter((e: any) => e.type === 'line').map((e: any) => e.text);
    expect(lines).toContain('features: features.multi_agent_v2=true,features.plugins=false');
  }, 90_000);

  /** What was picked, as the CLI got it, without the settings file every run has (D202). */
  const linesOf = (events: any[]): string[] =>
    events.filter((e) => e.type === 'line').map((e) => e.text.replace(/ \| --settings \S+\.json(?= \|)/, ''));

  it('passes a Claude version Claude Code caches, and refuses one it does not (D119)', async () => {
    const state = path.join(dir, 'claude-home', '.claude.json');
    fs.writeFileSync(state, JSON.stringify({ additionalModelCostsCache: { 'claude-opus-5-5': { inputTokens: 5 } } }));
    try {
      const models = (await p.api('/api/ai/models')).body;
      expect(models.claude.map((m: any) => m.label)).toEqual(['Fable', 'Opus 5.5', 'Sonnet', 'Haiku']);
      const run = async (model: string) => {
        const r = await p.api(`/api/projects/${p.id}/ai`, {
          method: 'POST',
          body: { cli: 'claude', prompt: 'show choices', model, effort: 'high' },
        });
        return linesOf(await p.follow(r.body.job));
      };
      expect(await run('claude-opus-5-5')).toContain(
        '--model claude-opus-5-5 | --effort high | --permission-mode acceptEdits | no skill',
      );
      expect(await run('claude-opus-9-9')).toContain('--effort high | --permission-mode acceptEdits | no skill');
    } finally {
      fs.rmSync(state, { force: true });
    }
  });

  it('shows a model that needs a newer Claude Code, and offers it once updated (D176)', async () => {
    const state = path.join(dir, 'claude-home', '.claude.json');
    const option = {
      ...{ value: 'cc-update-required-1', label: 'Opus 5.6 (disabled)', disabled: true },
      description: 'Update to 9.9.10+ to use Opus 5.6',
    };
    fs.writeFileSync(state, JSON.stringify({ additionalModelOptionsCache: [option] }));
    const opus = async () =>
      (await p.api('/api/ai/models')).body.claude.find((m: any) => m.id === 'claude-opus-5-6') as { needs?: string };
    try {
      expect(await opus()).toMatchObject({ label: 'Opus 5.6', needs: '9.9.10' });
      const r = await p.api('/api/ai/claude/update', { method: 'POST', body: {} });
      expect((await p.follow(r.body.job)).at(-1)).toMatchObject({ type: 'done', result: { version: '9.9.10' } });
      const now = await opus();
      expect(now).toMatchObject({ label: 'Opus 5.6', alias: 'opus' });
      expect(now.needs).toBeUndefined();
    } finally {
      fs.rmSync(state, { force: true });
    }
  });

  it('passes the model, effort and skill picked, and only those the CLI offers (D115)', async () => {
    const r = await p.api(`/api/projects/${p.id}/ai`, {
      method: 'POST',
      body: { cli: 'claude', prompt: 'show choices', model: 'opus', effort: 'high', skill: 'frescokit-test-skill' },
    });
    const lines = linesOf(await p.follow(r.body.job));
    expect(lines).toContain('--model opus | --effort high | --permission-mode acceptEdits | /frescokit-test-skill');
    const bad = await p.api(`/api/projects/${p.id}/ai`, {
      method: 'POST',
      body: { cli: 'claude', prompt: 'show choices', model: 'opus; rm -rf', effort: 'huge', skill: 'not-installed' },
    });
    const plain = linesOf(await p.follow(bad.body.job));
    expect(plain).toContain('--permission-mode acceptEdits | no skill');
  });

  it('gives both CLIs the connectors switched on, and only saved ones (D115)', async () => {
    const saved = await p.api('/api/connectors', {
      method: 'POST',
      body: { name: 'pinger', kind: 'stdio', command: 'node', args: ['server.mjs'], env: { PING_TOKEN: 'secret' } },
    });
    expect(saved.body.env).toEqual({ PING_TOKEN: '••••••' });
    const lines = async (cli: string) =>
      (
        await p.follow(
          (
            await p.api(`/api/projects/${p.id}/ai`, {
              method: 'POST',
              body: { cli, prompt: 'show connectors', connectors: ['pinger', 'unknown'] },
            })
          ).body.job,
        )
      )
        .filter((e: any) => e.type === 'line')
        .map((e: any) => e.text);
    expect(await lines('claude')).toContain('connectors: pinger allowed: mcp__pinger');
    expect(await lines('codex')).toContain('connectors: pinger approved: 1');
    expect(
      (await p.api('/api/connectors', { method: 'POST', body: { name: 'bad', command: 'node && calc' } })).status,
    ).toBe(400);
    await p.api('/api/connectors/pinger', { method: 'DELETE' });
  });

  it('fails cleanly, and can be stopped', async () => {
    const failed = await p.api(`/api/projects/${p.id}/ai`, {
      method: 'POST',
      body: { cli: 'claude', prompt: 'please fail' },
    });
    expect((await p.follow(failed.body.job)).at(-1)).toMatchObject({ type: 'failed', error: 'ai_failed' });

    const slow = await p.api(`/api/projects/${p.id}/ai`, {
      method: 'POST',
      body: { cli: 'claude', prompt: 'be slow' },
    });
    // one run per project at a time
    const second = await p.api(`/api/projects/${p.id}/ai`, {
      method: 'POST',
      body: { cli: 'claude', prompt: 'another' },
    });
    expect(second).toMatchObject({ status: 409, body: { error: 'ai_busy' } });
    let run = '';
    for (let i = 0; i < 50 && !run; i++) {
      await new Promise((r) => setTimeout(r, 100));
      const events = (await eventsSoFar(slow.body.job)) as any[];
      run = events.find((e) => e.type === 'line' && e.text.startsWith('run '))?.text.slice(4) ?? '';
    }
    expect(run).toBeTruthy();
    await p.api(`/api/projects/${p.id}/ai/${run}/cancel`, { method: 'POST' });
    expect((await p.follow(slow.body.job)).at(-1)).toMatchObject({ type: 'failed', error: 'ai_stopped' });
  }, 30_000);

  it('refuses an empty or unknown request', async () => {
    expect(
      (await p.api(`/api/projects/${p.id}/ai`, { method: 'POST', body: { cli: 'claude', prompt: ' ' } })).body.error,
    ).toBe('ai_prompt');
    expect(
      (await p.api(`/api/projects/${p.id}/ai`, { method: 'POST', body: { cli: 'gpt', prompt: 'x' } })).body.error,
    ).toBe('ai_unknown');
  });
});

/** The events of a running job so far (its stream's first chunk). */
async function eventsSoFar(job: string) {
  const base = servers.at(-1)!.address() as AddressInfo;
  const res = await fetch(`http://localhost:${base.port}/api/jobs/${job}/events`, {
    headers: { authorization: `Bearer ${TOKEN}` },
  });
  const reader = res.body!.getReader();
  const { value } = await reader.read();
  void reader.cancel();
  return new TextDecoder()
    .decode(value)
    .split('\n\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l.replace(/^data: /, '')));
}

describe("the Atelier's instructions and memory (D115)", () => {
  let p: Awaited<ReturnType<typeof platform>>;
  beforeAll(async () => {
    p = await platform(fakeAiEnv().env);
  });

  it('keeps the choice a reply ends with, apart from its words (D180)', async () => {
    const c = (await p.api(`/api/projects/${p.id}/conversations`, { method: 'POST', body: {} })).body;
    const at = `/api/projects/${p.id}/conversations/${c.id}`;
    const ask = async (prompt: string) => {
      const r = await p.api(`${at}/turns`, { method: 'POST', body: { cli: 'claude', prompt: `${prompt}, read only` } });
      await p.follow(r.body.job);
      return (await p.api(at)).body.turns.at(-1);
    };
    const turn = await ask('offer a choice');
    expect(turn.said.join('\n')).toContain('Two ways are open.');
    expect(turn.said.join('\n')).not.toContain('NEXT:');
    // said before more work, it is no longer the question
    expect([undefined, 'Which one?']).toContain(turn.next?.ask);
  });

  it('saves what the AI chose to remember, and gives it and the instructions to every later request', async () => {
    const c = (await p.api(`/api/projects/${p.id}/conversations`, { method: 'POST', body: {} })).body;
    const first = await p.api(`/api/projects/${p.id}/conversations/${c.id}/turns`, {
      method: 'POST',
      body: { cli: 'claude', prompt: 'remember this' },
    });
    await p.follow(first.body.job);
    const saved = (await p.api(`/api/projects/${p.id}/atelier/context`)).body;
    expect(saved.memory.map((n: any) => [n.text, n.by])).toEqual([['The client prefers dark mode.', 'ai']]);
    const turn = (await p.api(`/api/projects/${p.id}/conversations/${c.id}`)).body.turns[0];
    // the memory line is saved, not shown; the usage is kept
    expect(turn.said.join('\n')).not.toContain('MEMORY:');
    expect(turn.memory).toEqual(['The client prefers dark mode.']);
    expect(turn.usage).toMatchObject({ input: 120, output: 30, cost: 0.002 });

    await p.api(`/api/projects/${p.id}/atelier/instructions`, {
      method: 'PUT',
      body: { instructions: 'Keep texts short.' },
    });
    // a new conversation gets both; one going on is told only what changed (D141, sessions.test.ts)
    const next = (await p.api(`/api/projects/${p.id}/conversations`, { method: 'POST', body: {} })).body;
    const second = await p.api(`/api/projects/${p.id}/conversations/${next.id}/turns`, {
      method: 'POST',
      body: { cli: 'claude', prompt: 'and now' },
    });
    const lines = (await p.follow(second.body.job)).filter((e: any) => e.type === 'line').map((e: any) => e.text);
    expect(lines).toContain('I remember: - The client prefers dark mode.');
    expect(lines).toContain('I have your instructions.');
  });

  it('gives the AI a note before the request, but keeps only the person’s words as the request (D128)', async () => {
    const c = (await p.api(`/api/projects/${p.id}/conversations`, { method: 'POST', body: {} })).body;
    const r = await p.api(`/api/projects/${p.id}/conversations/${c.id}/turns`, {
      method: 'POST',
      body: { cli: 'claude', prompt: 'echo request: warmer colours', note: 'The person marked part of hero.png.\n\n' },
    });
    const lines = (await p.follow(r.body.job)).filter((e: any) => e.type === 'line').map((e: any) => e.text);
    expect(lines).toContain('request: The person marked part of hero.png. | echo request: warmer colours');
    const turn = (await p.api(`/api/projects/${p.id}/conversations/${c.id}`)).body.turns[0];
    expect(turn.prompt).toBe('echo request: warmer colours');
  });

  it('lets the person add, edit and delete notes', async () => {
    const note = (
      await p.api(`/api/projects/${p.id}/atelier/memory`, { method: 'POST', body: { text: 'Uses Moroccan dirham.' } })
    ).body;
    expect(note.by).toBe('you');
    expect(
      (await p.api(`/api/projects/${p.id}/atelier/memory`, { method: 'POST', body: { text: 'uses moroccan dirham.' } }))
        .body,
    ).toEqual({ duplicate: true });
    await p.api(`/api/projects/${p.id}/atelier/memory/${note.id}`, { method: 'PUT', body: { text: 'Prices in MAD.' } });
    expect((await p.api(`/api/projects/${p.id}/atelier/context`)).body.memory.map((n: any) => n.text)).toContain(
      'Prices in MAD.',
    );
    await p.api(`/api/projects/${p.id}/atelier/memory/${note.id}`, { method: 'DELETE' });
    expect((await p.api(`/api/projects/${p.id}/atelier/context`)).body.memory.map((n: any) => n.text)).not.toContain(
      'Prices in MAD.',
    );
    expect((await p.api(`/api/projects/${p.id}/atelier/memory`, { method: 'POST', body: { text: '  ' } })).status).toBe(
      400,
    );
  });
});

describe('two AIs in one conversation (D116)', () => {
  let p: Awaited<ReturnType<typeof platform>>;
  beforeAll(async () => {
    p = await platform({ ...fakeAiEnv().env, FAKE_AI_IMAGE_MS: '2500' });
  });

  it('ends when a message sent meanwhile was taken into the same answer', async () => {
    const c = (await p.api(`/api/projects/${p.id}/conversations`, { method: 'POST', body: {} })).body;
    const at = `/api/projects/${p.id}/conversations/${c.id}`;
    const body = { cli: 'claude', prompt: 'take a moment, and take in what comes' };
    const { job } = (await p.api(`${at}/turns`, { method: 'POST', body })).body;
    await new Promise((ok) => setTimeout(ok, 700));
    expect((await p.api(`${at}/steer`, { method: 'POST', body: { text: 'a word more' } })).body.mode).toBe('live');
    const from = Date.now();
    await p.follow(job);
    // it waited for a second answer, until its silence had it stopped a quarter of an hour later
    expect(Date.now() - from).toBeLessThan(20_000);
    const turn = (await p.api(at)).body.turns[0];
    expect(turn.outcome).toBe('pending');
    expect(turn.said.join()).toContain('Taken in: a word more');
  });

  it('takes a message while Claude Code works, without stopping it (steering)', async () => {
    const c = (await p.api(`/api/projects/${p.id}/conversations`, { method: 'POST', body: {} })).body;
    const r = await p.api(`/api/projects/${p.id}/conversations/${c.id}/turns`, {
      method: 'POST',
      body: { cli: 'claude', prompt: 'take a moment, add a hook' },
    });
    await new Promise((ok) => setTimeout(ok, 700));
    const steer = await p.api(`/api/projects/${p.id}/conversations/${c.id}/steer`, {
      method: 'POST',
      body: { text: 'also add a note' },
    });
    expect(steer.body).toMatchObject({ mode: 'live' });
    const lines = (await p.follow(r.body.job)).filter((e: any) => e.type === 'line').map((e: any) => e.text);
    expect(lines).toContain('Noted while working: also add a note');
    const turn = (await p.api(`/api/projects/${p.id}/conversations/${c.id}`)).body.turns[0];
    expect(turn.steered).toEqual(['also add a note']);
    expect(
      (await p.api(`/api/projects/${p.id}/conversations/${c.id}/steer`, { method: 'POST', body: { text: 'late' } }))
        .status,
    ).toBe(409);
  });

  it('takes the files attached with a message sent meanwhile, at once or in its turn (D140)', async () => {
    const up = async (name: string, text: string) => {
      const f = await fetch(`${p.base}/api/projects/${p.id}/atelier/uploads?name=${name}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${TOKEN}` },
        body: text,
      });
      return ((await f.json()) as { upload: string }).upload;
    };
    const send = (id: string, route: string, body: object) =>
      p.api(`/api/projects/${p.id}/conversations/${id}/${route}`, { method: 'POST', body });
    const files = async (text: string) => {
      const upload = await up('shade.txt', text);
      return { files: [upload], attachments: [{ upload, name: 'shade.txt', size: text.length }] };
    };
    const start = async (cli: string, prompt: string) => {
      const c = (await p.api(`/api/projects/${p.id}/conversations`, { method: 'POST', body: {} })).body;
      const r = await send(c.id, 'turns', { cli, prompt, ...(await files('the first')) });
      await new Promise((ok) => setTimeout(ok, 700));
      return { id: c.id as string, job: r.body.job as string };
    };
    const read = async (id: string) => (await p.api(`/api/projects/${p.id}/conversations/${id}`)).body;

    // Claude Code gets it at once; the file beside the first one of the same name, both kept
    const a = await start('claude', 'take a moment, add a hook');
    expect((await send(a.id, 'steer', { text: 'use this one', ...(await files('the second')) })).body.mode).toBe(
      'live',
    );
    const lines = (await p.follow(a.job)).map((e: any) => e.text ?? '');
    expect(lines.join('\n')).toMatch(/Noted while working: The person attached these files.*\.atelier\/2-shade\.txt/);
    const kept = path.join(p.home.dir, 'worktrees', a.id, '.atelier');
    expect(fs.readFileSync(path.join(kept, 'shade.txt'), 'utf8')).toBe('the first');
    expect(fs.readFileSync(path.join(kept, '2-shade.txt'), 'utf8')).toBe('the second');
    expect((await read(a.id)).turns[0].steered).toMatchObject([
      { text: 'use this one', attached: [{ name: 'shade.txt' }] },
    ]);

    // Codex reads them after its step, in the order they were sent, each with its own files
    const b = await start('codex', 'an image of the wall');
    expect((await send(b.id, 'steer', { text: 'second' })).body.mode).toBe('queued');
    expect((await send(b.id, 'steer', { text: 'third', ...(await files('the third')) })).body.mode).toBe('queued');
    await p.follow(b.job);
    const turns = (await read(b.id)).turns;
    expect(turns.map((t: any) => [t.prompt, t.attached?.length ?? 0])).toEqual([
      ['an image of the wall', 1],
      ['second', 0],
      ['third', 1],
    ]);

    // a file no longer kept is said, never left out in silence
    expect(await send(b.id, 'turns', { cli: 'codex', prompt: 'x', files: ['00000000-gone.txt'] })).toMatchObject({
      status: 400,
      body: { error: 'upload_missing' },
    });
  }, 60_000);

  it('runs the AI mentioned, then the one it hands over to, on the same copy', async () => {
    const c = (await p.api(`/api/projects/${p.id}/conversations`, { method: 'POST', body: {} })).body;
    const r = await p.api(`/api/projects/${p.id}/conversations/${c.id}/turns`, {
      method: 'POST',
      body: { cli: 'codex', prompt: '@Claude add a hook, then hand over' },
    });
    const events = await p.follow(r.body.job);
    expect(events.at(-1).type).toBe('done');
    const turns = (await p.api(`/api/projects/${p.id}/conversations/${c.id}`)).body.turns;
    expect(turns.map((t: any) => [t.cli, t.prompt, t.outcome])).toEqual([
      ['claude', '@Claude add a hook, then hand over', 'pending'],
      ['codex', 'add a route for the essais', 'pending'],
    ]);
    // Codex built on Claude's copy: both changes are there
    expect(turns[1].files.map((f: any) => f.path)).toEqual(
      expect.arrayContaining(['custom/hooks.ts', 'custom/routes.ts']),
    );
  });

  it('makes a second AI mentioned wait for the first one, and run only what it is handed (D121)', async () => {
    const turnsOf = async (prompt: string) => {
      const c = (await p.api(`/api/projects/${p.id}/conversations`, { method: 'POST', body: {} })).body;
      const r = await p.api(`/api/projects/${p.id}/conversations/${c.id}/turns`, {
        method: 'POST',
        body: { cli: 'claude', prompt },
      });
      expect((await p.follow(r.body.job)).at(-1).type).toBe('done');
      return (await p.api(`/api/projects/${p.id}/conversations/${c.id}`)).body.turns.map((t: any) => [t.cli, t.prompt]);
    };
    // Claude hands over: Codex runs Claude's prompt only, once, not the person's message
    expect(await turnsOf('@Claude add a hook, then hand over to @Codex')).toEqual([
      ['claude', '@Claude add a hook, then hand over to @Codex'],
      ['codex', 'add a route for the essais'],
    ]);
    // Claude does not hand over: Codex runs the person's message, after Claude
    expect(await turnsOf('@Claude add a hook, and @Codex add a route')).toEqual([
      ['claude', '@Claude add a hook, and @Codex add a route'],
      [
        'codex',
        '@Claude add a hook, and @Codex add a route\n\n(You are mentioned too: do your part, building on the turn just before.)',
      ],
    ]);
    // only the other AI named, Claude picked: Claude writes the prompt first, Codex gets all of it
    expect(await turnsOf('give @Codex a detailed hand-over for a cinematic image')).toEqual([
      ['claude', 'give @Codex a detailed hand-over for a cinematic image'],
      ['codex', 'Cinematic image:\n- a lighthouse at dusk\n- wide lens, 35 mm'],
    ]);
  }, 120_000);
});

describe('conversations (D105)', () => {
  let p: Awaited<ReturnType<typeof platform>>;
  beforeAll(async () => {
    p = await platform(fakeAiEnv().env);
  });
  const turn = async (cid: string, cli: string, prompt: string) => {
    const r = await p.api(`/api/projects/${p.id}/conversations/${cid}/turns`, {
      method: 'POST',
      body: { cli, prompt },
    });
    expect(r.status).toBe(200);
    const events = await p.follow(r.body.job);
    return {
      lines: events.filter((e: any) => e.type === 'line').map((e: any) => e.text) as string[],
      end: events.at(-1),
    };
  };

  it('keeps one context for both CLIs, and follow-ups build on the same working copy', async () => {
    const c = (await p.api(`/api/projects/${p.id}/conversations`, { method: 'POST', body: {} })).body;
    expect(c.turns).toEqual([]);

    const first = await turn(c.id, 'claude', 'a hook for test drives\nwith an e-mail');
    expect(first.lines).not.toContain('I can see 1 earlier requests.');
    const run = first.end.result.run;

    // Codex takes the next turn: it is given what Claude Code did, and carries on its copy
    const second = await turn(c.id, 'codex', 'now a route for them');
    expect(second.lines).toContain('I can see 1 earlier requests.');
    expect(second.end.result.run).toBe(run);
    expect(second.end.result.changes.map((x: any) => x.path)).toEqual(
      expect.arrayContaining(['custom/hooks.ts', 'custom/routes.ts']),
    );

    const saved = (await p.api(`/api/projects/${p.id}/conversations/${c.id}`)).body;
    expect(saved.title).toBe('a hook for test drives');
    expect(saved.turns.map((t: any) => [t.cli, t.outcome])).toEqual([
      ['claude', 'pending'],
      ['codex', 'pending'],
    ]);
    expect(saved.turns[0].said).toContain('Looking at the hooks.');
    expect(saved.turns[0].actions).toContain('Edit custom/hooks.ts');
    expect(saved.review.run).toBe(run);

    // applying settles both turns, and the next request starts on a fresh copy
    const applied = await p.api(`/api/projects/${p.id}/conversations/${c.id}/apply`, {
      method: 'POST',
      body: { files: ['custom/routes.ts'] },
    });
    expect(applied.body.applied).toEqual(['custom/routes.ts']);
    const after = (await p.api(`/api/projects/${p.id}/conversations/${c.id}`)).body;
    expect(after.run).toBeNull();
    expect(after.turns.map((t: any) => t.outcome)).toEqual(['applied', 'applied']);
    expect(after.turns[1].applied).toEqual(['custom/routes.ts']);

    const third = await turn(c.id, 'claude', 'and a test');
    // Claude Code goes on in its own session: only Codex's turn is new to it (D141)
    expect(third.lines).toContain('I can see 1 earlier requests.');
    expect(third.end.result.run).not.toBe(run);
    await p.api(`/api/projects/${p.id}/conversations/${c.id}/discard`, { method: 'POST', body: {} });
    expect((await p.api(`/api/projects/${p.id}/conversations/${c.id}`)).body.turns[2].outcome).toBe('discarded');
  });

  it('lists, renames and deletes conversations', async () => {
    const a = (await p.api(`/api/projects/${p.id}/conversations`, { method: 'POST', body: { title: 'Hooks' } })).body;
    const b = (await p.api(`/api/projects/${p.id}/conversations`, { method: 'POST', body: {} })).body;
    await p.api(`/api/projects/${p.id}/conversations/${b.id}`, { method: 'PATCH', body: { title: 'Routes' } });
    const list = (await p.api(`/api/projects/${p.id}/conversations`)).body;
    expect(list.map((c: any) => c.title)).toEqual(expect.arrayContaining(['Hooks', 'Routes']));
    expect(list[0].id).toBe(b.id);

    expect(
      (await p.api(`/api/projects/${p.id}/conversations/${a.id}`, { method: 'PATCH', body: { title: ' ' } })).status,
    ).toBe(400);
    await p.api(`/api/projects/${p.id}/conversations/${a.id}`, { method: 'DELETE' });
    expect((await p.api(`/api/projects/${p.id}/conversations/${a.id}`)).status).toBe(404);
    expect((await p.api(`/api/projects/${p.id}/conversations/not-an-id`)).status).toBe(404);
  });
});

describe('projects from scratch (D126)', () => {
  let p: Awaited<ReturnType<typeof platform>>;
  let folder: string;
  let sid: string;
  beforeAll(async () => {
    p = await platform(fakeAiEnv().env);
    folder = path.join(dir, 'scratch-app');
    fs.mkdirSync(path.join(folder, 'src'), { recursive: true });
    fs.writeFileSync(path.join(folder, 'src', 'main.py'), 'print(1)\n');
    // heavy folders the working copy leaves out
    fs.mkdirSync(path.join(folder, '.venv', 'lib'), { recursive: true });
    fs.writeFileSync(path.join(folder, '.venv', 'lib', 'x.py'), '');
    fs.mkdirSync(path.join(folder, 'target'));
    fs.writeFileSync(path.join(folder, 'target', 'app.jar'), '');
    const r = await p.api('/api/projects/scratch', { method: 'POST', body: { name: 'Scratch app', path: folder } });
    expect(r.status).toBe(200);
    sid = r.body.id;
    folder = r.body.path;
  });
  const turn = async (id: string, cli: string, prompt: string) => {
    const c = (await p.api(`/api/projects/${id}/conversations`, { method: 'POST', body: {} })).body;
    const r = await p.api(`/api/projects/${id}/conversations/${c.id}/turns`, { method: 'POST', body: { cli, prompt } });
    expect(r.status).toBe(200);
    const events = await p.follow(r.body.job);
    return {
      cid: c.id,
      lines: events.filter((e: any) => e.type === 'line').map((e: any) => e.text),
      end: events.at(-1),
    };
  };

  it('has neutral rules that keep the commands swap', () => {
    expect(SCRATCH_RULES).not.toContain('FrescoKit client project');
    expect(SCRATCH_RULES).not.toContain('French, English and Arabic');
    expect(SCRATCH_RULES).toContain("- Only edit files; don't run commands.\n");
    expect(rulesFor(true, false)).toContain('You may run commands');
    expect(rulesFor(true, false)).not.toContain('Only edit files');
    expect(rulesFor(false, false)).toBe(SCRATCH_RULES);
    expect(rulesFor()).toBe(RULES);
    expect(BROWSER_RULE_SCRATCH).not.toContain('"backoffice"');
    expect(BROWSER_RULE).toContain('"backoffice"');
  });

  it('runs Claude Code with the neutral rules on a copy without the heavy folders, and applies a core/ file of its own', async () => {
    const { cid, lines, end } = await turn(sid, 'claude', 'make a core module');
    expect(end.type).toBe('done');
    expect(lines).toContain('scratch rules, no backoffice, no languages, src');
    const change = end.result.changes.find((c: any) => c.path === 'core/x.ts');
    expect(change).toMatchObject({ kind: 'added', allowed: true });
    expect(change.reason).toBeUndefined();
    const applied = await p.api(`/api/projects/${sid}/conversations/${cid}/apply`, {
      method: 'POST',
      body: { files: ['core/x.ts'] },
    });
    expect(applied.body.applied).toEqual(['core/x.ts']);
    expect(fs.readFileSync(path.join(folder, 'core', 'x.ts'), 'utf8')).toBe('export const x = 1;\n');
    // no modules index written into a folder that is not a template
    expect(fs.existsSync(path.join(folder, 'custom'))).toBe(false);
  });

  it('runs Codex on it too', async () => {
    const { end } = await turn(sid, 'codex', 'a file');
    expect(end.type).toBe('done');
    expect(end.result.changes.map((c: any) => c.path)).toContain('codex.txt');
  });

  it('keeps the template rules and the back office for a template project', async () => {
    const { lines, end } = await turn(p.id, 'claude', 'show browser rule');
    expect(end.type).toBe('done');
    expect(lines).toContain('backoffice');
  });
});

describe('protecting the work (D129)', () => {
  let p: Awaited<ReturnType<typeof platform>>;
  beforeAll(async () => {
    // a short silence limit, so a stalled run can be seen in a test
    p = await platform({ ...fakeAiEnv().env, FRESCOKIT_AI_IDLE_MS: '2500' });
  });
  const conversation = async () =>
    (await p.api(`/api/projects/${p.id}/conversations`, { method: 'POST', body: {} })).body.id as string;
  const turn = async (cid: string, prompt: string) => {
    const r = await p.api(`/api/projects/${p.id}/conversations/${cid}/turns`, {
      method: 'POST',
      body: { cli: 'claude', prompt },
    });
    return { job: r.body.job as string };
  };
  const saved = async (cid: string) => (await p.api(`/api/projects/${p.id}/conversations/${cid}`)).body;
  const hooks = () => path.join(root, 'custom/hooks.ts');
  /** Waits until the running job has said this line, and returns its run. */
  const until = async (job: string, line: string) => {
    for (let i = 0; i < 80; i++) {
      const events = (await eventsSoFar(job)) as any[];
      const run = events.find((e) => e.type === 'line' && e.text.startsWith('run '))?.text.slice(4);
      if (run && events.some((e) => e.type === 'line' && e.text === line)) return run as string;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`never said: ${line}`);
  };

  it('keeps what a stopped first turn did, for review and Apply', async () => {
    const cid = await conversation();
    const { job } = await turn(cid, 'edit then wait');
    const run = await until(job, 'Started on the hooks.');
    await p.api(`/api/projects/${p.id}/ai/${run}/cancel`, { method: 'POST' });
    expect((await p.follow(job)).at(-1)).toMatchObject({ type: 'failed', error: 'ai_stopped' });
    const c = await saved(cid);
    expect(c.turns[0]).toMatchObject({ outcome: 'stopped', kept: true });
    expect(c.turns[0].files.map((f: any) => f.path)).toContain('custom/hooks.ts');
    expect(c.review.changes.find((x: any) => x.path === 'custom/hooks.ts').diff).toContain('half-done');
    const applied = await p.api(`/api/projects/${p.id}/conversations/${cid}/apply`, {
      method: 'POST',
      body: { files: ['custom/hooks.ts'] },
    });
    expect(applied.body.applied).toEqual(['custom/hooks.ts']);
    expect(fs.readFileSync(hooks(), 'utf8')).toContain('half-done by the fake Claude Code');
    const after = await saved(cid);
    expect(after.turns[0]).toMatchObject({ outcome: 'stopped', kept: false, applied: ['custom/hooks.ts'] });
  }, 30_000);

  it('stops a run that stays silent, and keeps its work too', async () => {
    const cid = await conversation();
    const { job } = await turn(cid, 'edit then wait');
    expect((await p.follow(job)).at(-1)).toMatchObject({ type: 'failed', error: 'ai_stalled' });
    const c = await saved(cid);
    expect(c.turns[0]).toMatchObject({ outcome: 'stopped', kept: true });
    expect(c.review.changes.map((x: any) => x.path)).toContain('custom/hooks.ts');
    await p.api(`/api/projects/${p.id}/conversations/${cid}/discard`, { method: 'POST', body: {} });
    expect((await saved(cid)).turns[0].kept).toBe(false);
  }, 30_000);

  it('merges a file the project changed meanwhile, and names the ones that clash', async () => {
    // the person changes the top of the file while the AI adds at its end: both are kept
    const cid = await conversation();
    await p.follow((await turn(cid, 'a merge test')).job);
    fs.writeFileSync(hooks(), `// edited by the person\n${fs.readFileSync(hooks(), 'utf8')}`);
    const merged = await p.api(`/api/projects/${p.id}/conversations/${cid}/apply`, {
      method: 'POST',
      body: { files: ['custom/hooks.ts'] },
    });
    expect(merged.body).toMatchObject({ applied: ['custom/hooks.ts'], merged: ['custom/hooks.ts'] });
    const text = fs.readFileSync(hooks(), 'utf8');
    expect(text).toContain('// edited by the person');
    expect(text).toContain('written by the fake Claude Code: a merge test');

    // the person adds at the same place, and makes AI.md the AI also makes: nothing is written
    const other = await conversation();
    await p.follow((await turn(other, 'a clash test')).job);
    fs.appendFileSync(hooks(), '\n// the person’s own last line\n');
    fs.writeFileSync(path.join(root, 'AI.md'), '# the person’s own\n');
    const before = fs.readFileSync(hooks(), 'utf8');
    const refused = await p.api(`/api/projects/${p.id}/conversations/${other}/apply`, {
      method: 'POST',
      body: { files: ['custom/hooks.ts', 'AI.md'] },
    });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toBe('ai_apply_conflict');
    expect(refused.body.files.sort()).toEqual(['AI.md', 'custom/hooks.ts']);
    expect(fs.readFileSync(hooks(), 'utf8')).toBe(before);
    expect(fs.readFileSync(path.join(root, 'AI.md'), 'utf8')).toBe('# the person’s own\n');

    // written over when the person says so, and then undone: both files back as the person left them
    const forced = await p.api(`/api/projects/${p.id}/conversations/${other}/apply`, {
      method: 'POST',
      body: { files: ['custom/hooks.ts', 'AI.md'], force: true },
    });
    expect(forced.body.applied.sort()).toEqual(['AI.md', 'custom/hooks.ts']);
    expect(fs.readFileSync(hooks(), 'utf8')).toContain('a clash test');
    expect(fs.readFileSync(hooks(), 'utf8')).not.toContain('the person’s own last line');
    expect((await saved(other)).undo.files.sort()).toEqual(['AI.md', 'custom/hooks.ts']);
    const undone = await p.api(`/api/projects/${p.id}/conversations/${other}/undo`, { method: 'POST', body: {} });
    expect(undone.body.restored.sort()).toEqual(['AI.md', 'custom/hooks.ts']);
    expect(fs.readFileSync(hooks(), 'utf8')).toBe(before);
    expect(fs.readFileSync(path.join(root, 'AI.md'), 'utf8')).toBe('# the person’s own\n');
    const after = await saved(other);
    expect(after.undo).toBeNull();
    expect(after.turns[0]).toMatchObject({ outcome: 'applied', undone: true });
    expect(
      (await p.api(`/api/projects/${p.id}/conversations/${other}/undo`, { method: 'POST', body: {} })).body.error,
    ).toBe('ai_undo_none');
    fs.rmSync(path.join(root, 'AI.md'));
  }, 60_000);

  it('removes a file Apply added, and refuses to undo over a file changed since', async () => {
    const cid = await conversation();
    await p.follow((await turn(cid, 'an undo test')).job);
    await p.api(`/api/projects/${p.id}/conversations/${cid}/apply`, {
      method: 'POST',
      body: { files: ['custom/hooks.ts', 'AI.md'] },
    });
    expect(fs.existsSync(path.join(root, 'AI.md'))).toBe(true);
    fs.appendFileSync(hooks(), '\n// changed after the Apply\n');
    const refused = await p.api(`/api/projects/${p.id}/conversations/${cid}/undo`, { method: 'POST', body: {} });
    expect(refused).toMatchObject({ status: 409, body: { error: 'ai_undo_changed', files: ['custom/hooks.ts'] } });
    // nothing was undone: the added file is still there
    expect(fs.existsSync(path.join(root, 'AI.md'))).toBe(true);
    fs.rmSync(path.join(root, 'AI.md'));
  }, 60_000);

  it('gives the AI the module format the rules point at, outside its changes', async () => {
    const cid = await conversation();
    const events = await p.follow((await turn(cid, 'show atelier')).job);
    expect(events.filter((e: any) => e.type === 'line').map((e: any) => e.text)).toContain('module types: true');
    expect(events.at(-1).result.changes.some((x: any) => x.path.startsWith('.atelier'))).toBe(false);
    await p.api(`/api/projects/${p.id}/conversations/${cid}/discard`, { method: 'POST', body: {} });
  });
});

describe('worktrees and several runs at once (D130)', () => {
  let p: Awaited<ReturnType<typeof platform>>;
  let pid: string;
  let folder: string;
  const git = (...args: string[]) => execFileSync('git', args, { cwd: folder, encoding: 'utf8' }).trim();
  beforeAll(async () => {
    // one run at a time across the platform, so the queue can be seen
    p = await platform({ ...fakeAiEnv().env, FRESCOKIT_AI_MAX_RUNS: '1' });
    folder = path.join(dir, 'git-app');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'README.md'), '# app\n');
    fs.writeFileSync(path.join(folder, '.gitignore'), 'node_modules/\n');
    git('init', '--quiet');
    git('add', '-A');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '--quiet', '-m', 'start');
    // what the person has not committed yet: a draft (in the run's copy) and a .env (never in it)
    fs.writeFileSync(path.join(folder, 'draft.md'), 'my draft\n');
    fs.writeFileSync(path.join(folder, '.env'), 'SECRET=1\n');
    // a heavy environment its .gitignore forgot: left out like a copy leaves it out (D126)
    fs.mkdirSync(path.join(folder, '.venv', 'lib'), { recursive: true });
    fs.writeFileSync(path.join(folder, '.venv', 'lib', 'big.py'), '# big\n');
    pid = (await p.api('/api/projects/scratch', { method: 'POST', body: { name: 'Git app', path: folder } })).body.id;
  });
  const conversation = async () =>
    (await p.api(`/api/projects/${pid}/conversations`, { method: 'POST', body: {} })).body.id as string;
  const turn = (cid: string, prompt: string) =>
    p.api(`/api/projects/${pid}/conversations/${cid}/turns`, { method: 'POST', body: { cli: 'claude', prompt } });

  it('works in a git worktree of the project, uncommitted work in and .env out, the person’s git untouched', async () => {
    const status = git('status', '--porcelain');
    const head = git('rev-parse', 'HEAD');
    const cid = await conversation();
    const events = await p.follow((await turn(cid, 'show copy')).body.job);
    const lines = events.filter((e: any) => e.type === 'line').map((e: any) => e.text);
    expect(lines).toContain('copy: env=false draft=my draft worktree=true');
    expect(lines).toContain('scratch rules, no backoffice, no languages, nothing');
    expect(events.at(-1).result.changes.map((x: any) => x.path)).toEqual(['core/x.ts']);
    // registered as a worktree of the project's repository while its changes wait
    expect(git('worktree', 'list').split('\n')).toHaveLength(2);
    // the person's branch, index and files are as they were
    expect(git('status', '--porcelain')).toBe(status);
    expect(git('rev-parse', 'HEAD')).toBe(head);
    expect(fs.existsSync(path.join(folder, 'core'))).toBe(false);
    // applied like a copy's change; then the worktree is gone from the repository too
    const applied = await p.api(`/api/projects/${pid}/conversations/${cid}/apply`, {
      method: 'POST',
      body: { files: ['core/x.ts'] },
    });
    expect(applied.body.applied).toEqual(['core/x.ts']);
    expect(fs.readFileSync(path.join(folder, 'core', 'x.ts'), 'utf8')).toBe('export const x = 1;\n');
    expect(git('worktree', 'list').split('\n')).toHaveLength(1);
    fs.rmSync(path.join(folder, 'core'), { recursive: true });
  }, 60_000);

  it('runs two conversations on one project side by side, one request at a time in each', async () => {
    const a = await conversation();
    const b = await conversation();
    const first = await turn(a, 'take a moment');
    expect(first.status).toBe(200);
    // the same conversation is busy; another one is not
    expect(await turn(a, 'again')).toMatchObject({ status: 409, body: { error: 'ai_busy' } });
    const second = await turn(b, 'take a moment');
    expect(second.status).toBe(200);
    // the list says which one runs
    const list = (await p.api(`/api/projects/${pid}/conversations`)).body as any[];
    expect(list.find((c) => c.id === a)).toMatchObject({ running: true });
    const [ea, eb] = await Promise.all([p.follow(first.body.job), p.follow(second.body.job)]);
    expect(ea.at(-1).type).toBe('done');
    expect(eb.at(-1).type).toBe('done');
    // with one run allowed at a time, the second waited for the first
    expect(eb.filter((e: any) => e.type === 'line').map((e: any) => e.text)).toContain('queued');
    expect(ea.at(-1).result.run).not.toBe(eb.at(-1).result.run);
    const after = (await p.api(`/api/projects/${pid}/conversations`)).body as any[];
    expect(after.find((c) => c.id === a)).toMatchObject({ running: false, review: true });
    expect(after.find((c) => c.id === b)).toMatchObject({ running: false, review: true });
    // the waiting line is a state, not something the AI said
    const saved = (await p.api(`/api/projects/${pid}/conversations/${b}`)).body;
    expect(saved.turns[0].said.join('\n')).not.toContain('queued');
    for (const c of [a, b])
      await p.api(`/api/projects/${pid}/conversations/${c}/discard`, { method: 'POST', body: {} });
    expect(git('worktree', 'list').split('\n')).toHaveLength(1);
  }, 60_000);
});

describe("Forge's settings (D134)", () => {
  let p: Awaited<ReturnType<typeof platform>>;
  beforeAll(async () => {
    // no model cached: this computer's own Claude Code must not decide what the tests see
    const claudeDir = path.join(dir, 'settings-claude-home');
    fs.mkdirSync(claudeDir, { recursive: true });
    p = await platform({ ...fakeAiEnv().env, CLAUDE_CONFIG_DIR: claudeDir });
  });
  const put = (scope: string, values: Record<string, unknown>) =>
    p.api('/api/forge/settings', { method: 'PUT', body: { scope, values } });
  const stored = () => JSON.parse(fs.readFileSync(path.join(p.home.dir, 'platform.json'), 'utf8'));

  it('start from the defaults: web and commands on, Edit, 15 minutes, 3 runs, sounds on', async () => {
    const r = (await p.api('/api/forge/settings')).body;
    expect(r.global).toEqual({});
    expect(r.project).toBeUndefined();
    expect(r.effective).toMatchObject({
      cli: 'claude',
      permission: 'edit',
      web: true,
      commands: true,
      idleMinutes: 15,
      maxRuns: 3,
      sounds: true,
      codexUserConfig: false,
      claudePath: '',
      connectors: null,
    });
    // what the page shows beside them: the programs on PATH, the data folders the environment gives
    expect(r.found.claude).toMatch(/claude(\.cmd)?$/);
    expect(r.found.codex).toMatch(/codex(\.cmd)?$/);
    expect(typeof r.homes.claude).toBe('string');
    expect(r.fixed).toEqual({ idleMinutes: false, maxRuns: false });
  });

  it('check every value, and refuse a key the scope does not have', async () => {
    const refused = async (scope: string, values: Record<string, unknown>, error = 'forge_setting') =>
      expect(await put(scope, values)).toMatchObject({ status: 400, body: { error } });
    await refused('global', { nonsense: true });
    await refused('global', { permission: 'root' });
    await refused('global', { idleMinutes: 4 });
    await refused('global', { idleMinutes: 241 });
    await refused('global', { maxRuns: 9 });
    await refused('global', { maxRuns: 2.5 });
    await refused('global', { web: 'yes' });
    await refused('global', { claudeModel: 'opus; rm -rf' });
    await refused('global', { claudeEffort: 'huge' });
    await refused('global', { cli: 'gemini' });
    await refused('global', { claudePath: 'claude' }, 'forge_program');
    const text = path.join(dir, 'not-a-program.txt');
    fs.writeFileSync(text, 'hello\n');
    await refused('global', { claudePath: text }, 'forge_program');
    await refused('global', { codexHome: path.join(dir, 'no-such-folder') }, 'forge_folder');
    // the computer's settings are global only
    await refused(p.id, { idleMinutes: 30 });
    await refused(p.id, { claudePath: '' });
    expect(await put('nope', { web: false })).toMatchObject({ status: 404, body: { error: 'project_unknown' } });
    // nothing refused was written
    expect(stored().forge).toBeUndefined();
    const ok = await put('global', { idleMinutes: 30, maxRuns: 2, claudeModel: 'opus', claudeEffort: 'high' });
    expect(ok.status).toBe(200);
    expect(ok.body.effective).toMatchObject({ idleMinutes: 30, maxRuns: 2, claudeModel: 'opus', claudeEffort: 'high' });
    await put('global', { idleMinutes: null, maxRuns: null, claudeModel: null, claudeEffort: null });
  });

  it('keep a global value and a project’s own in the platform’s home, the project’s own winning until reset', async () => {
    await put('global', { permission: 'auto', web: false });
    const set = await put(p.id, { permission: 'read' });
    expect(set.body.project).toEqual({ permission: 'read' });
    expect(set.body.effective).toMatchObject({ permission: 'read', web: false });
    expect(set.body.inherited).toMatchObject({ permission: 'auto' });
    expect((await p.api('/api/forge/settings')).body.effective.permission).toBe('auto');
    // in platform.json, never in the project's folder (D45)
    const d = stored();
    expect(d.forge).toEqual({ permission: 'auto', web: false });
    expect(d.projects[0].forge).toEqual({ permission: 'read' });
    expect(fs.readdirSync(root).some((f) => /forge|t3/i.test(f))).toBe(false);
    // reset: the same as all projects again
    const reset = await put(p.id, { permission: null });
    expect(reset.body.project).toEqual({});
    expect(reset.body.effective.permission).toBe('auto');
    expect(stored().projects[0].forge).toBeUndefined();
    await put('global', { permission: null, web: null });
    expect(stored().forge).toBeUndefined();
  });

  it('bring a browser’s old picks in once: the choices and permission for all projects, the connectors per project', async () => {
    await put(p.id, { permission: 'edit' });
    const old = {
      choice: { claude: { model: 'opus', effort: 'high', ultracode: true }, codex: { model: 'gone-model' } },
      permission: 'full',
      connectors: { [p.id]: ['pinger'], someOtherProject: ['x'] },
    };
    expect((await p.api('/api/forge/settings/migrate', { method: 'POST', body: old })).body).toEqual({
      migrated: true,
    });
    const r = (await p.api(`/api/forge/settings?project=${p.id}`)).body;
    expect(r.global).toEqual({ claudeModel: 'opus', claudeEffort: 'high', claudeUltracode: true, permission: 'full' });
    // the project's own permission, set before, stays; its connectors come in
    expect(r.project).toEqual({ permission: 'edit', connectors: ['pinger'] });
    expect(stored().forge.migratedAt).toBeTruthy();
    // a second browser changes nothing
    const again = await p.api('/api/forge/settings/migrate', {
      method: 'POST',
      body: { permission: 'read', connectors: { [p.id]: [] } },
    });
    expect(again.body).toEqual({ migrated: false });
    expect((await p.api(`/api/forge/settings?project=${p.id}`)).body.effective).toMatchObject({
      permission: 'edit',
      connectors: ['pinger'],
    });
    await put('global', { claudeModel: null, claudeEffort: null, claudeUltracode: null, permission: null });
    await put(p.id, { permission: null, connectors: null });
  });

  const conversationTurn = async (q: typeof p, project: string, cli: string, prompt: string, extra = {}) => {
    const cid = (await q.api(`/api/projects/${project}/conversations`, { method: 'POST', body: {} })).body.id;
    const r = await q.api(`/api/projects/${project}/conversations/${cid}/turns`, {
      method: 'POST',
      body: { cli, prompt, ...extra },
    });
    expect(r.status).toBe(200);
    const events = await q.follow(r.body.job);
    return {
      lines: events.filter((e: any) => e.type === 'line').map((e: any) => e.text) as string[],
      end: events.at(-1),
    };
  };

  it('give a conversation the web and commands by default, and take them away when the project says no', async () => {
    const tools = async () =>
      (await conversationTurn(p, p.id, 'claude', 'show tools')).lines.find((l) => l.startsWith('tools: '))!;
    const on = await tools();
    expect(on).toContain('WebSearch');
    expect(on).toContain('Bash');
    await put(p.id, { web: false, commands: false });
    const off = await tools();
    expect(off).not.toContain('WebSearch');
    expect(off).not.toContain('Bash');
    await put(p.id, { web: null, commands: null });
  });

  it('run the program set for an AI, with the data folders set, and Codex with its own configuration when asked', async () => {
    // no Claude Code on PATH: only the one the settings point at
    const q = await platform(fakeAiEnv(['codex']).env);
    expect((await q.api('/api/ai')).body.map((c: any) => c.name)).toEqual(['codex']);
    const elsewhere = fakeAiEnv(['claude']).bin;
    const program = path.join(elsewhere, process.platform === 'win32' ? 'claude.cmd' : 'claude');
    const claudeDir = path.join(dir, 'claude-data-d134');
    const codexDir = path.join(dir, 'codex-data-d134');
    fs.mkdirSync(claudeDir, { recursive: true });
    fs.mkdirSync(codexDir, { recursive: true });
    const set = await q.api('/api/forge/settings', {
      method: 'PUT',
      body: { scope: 'global', values: { claudePath: program, claudeHome: claudeDir, codexHome: codexDir } },
    });
    expect(set.status).toBe(200);
    expect(set.body.effective.claudePath).toBe(program);
    expect((await q.api('/api/ai')).body.map((c: any) => [c.name, c.signedIn])).toEqual([
      ['claude', true],
      ['codex', true],
    ]);
    const claude = await conversationTurn(q, q.id, 'claude', 'show env');
    expect(claude.end.type).toBe('done');
    expect(claude.lines).toContain(`env: CLAUDE_CONFIG_DIR=${claudeDir}`);
    // Codex: kept from the person's configuration by default (D116), let in when the setting says so
    const flags = async () =>
      (await conversationTurn(q, q.id, 'codex', 'show flags')).lines.find((l) => l.startsWith('flags: '));
    expect(await flags()).toBe(`flags: ignore-user-config=true CODEX_HOME=${codexDir}`);
    await q.api('/api/forge/settings', { method: 'PUT', body: { scope: 'global', values: { codexUserConfig: true } } });
    expect(await flags()).toBe(`flags: ignore-user-config=false CODEX_HOME=${codexDir}`);
    // the skills come from the data folder set
    fs.mkdirSync(path.join(claudeDir, 'skills', 'd134-skill'), { recursive: true });
    fs.writeFileSync(
      path.join(claudeDir, 'skills', 'd134-skill', 'SKILL.md'),
      '---\nname: d134-skill\ndescription: From the data folder set.\n---\n',
    );
    const skills = (await q.api(`/api/projects/${q.id}/ai/skills`)).body;
    expect(skills.claude.map((s: any) => s.name)).toContain('d134-skill');
  }, 60_000);

  it('run as many at once as the setting allows', async () => {
    const q = await platform(fakeAiEnv().env);
    const folder = path.join(dir, 'd134-scratch');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'README.md'), '# app\n');
    const sid = (await q.api('/api/projects/scratch', { method: 'POST', body: { name: 'D134', path: folder } })).body
      .id;
    await q.api('/api/forge/settings', { method: 'PUT', body: { scope: 'global', values: { maxRuns: 1 } } });
    const [a, b] = await Promise.all([
      conversationTurn(q, sid, 'claude', 'take a moment'),
      new Promise((r) => setTimeout(r, 300)).then(() => conversationTurn(q, sid, 'claude', 'take a moment')),
    ]);
    expect(a.end.type).toBe('done');
    expect(b.end.type).toBe('done');
    expect([...a.lines, ...b.lines].filter((l) => l === 'queued')).toHaveLength(1);
  }, 60_000);
});

describe('the working copy, setup, dev and check commands (D135)', () => {
  let p: Awaited<ReturnType<typeof platform>>;
  let plain: string;
  let plainId: string;
  const put = (scope: string, values: Record<string, unknown>) =>
    p.api('/api/forge/settings', { method: 'PUT', body: { scope, values } });
  const write = (folder: string, files: Record<string, string>) => {
    for (const [f, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(folder, f)), { recursive: true });
      fs.writeFileSync(path.join(folder, f), text);
    }
  };
  /** What a project holds besides its code: ignored, listed to leave out, and kept. */
  const SAMPLE = {
    '.gitignore': 'ignored-dir/\n*.log\n',
    'ignored-dir/a.txt': 'ignored\n',
    'x.log': 'log\n',
    'keep.txt': 'kept\n',
    'secret/s.txt': 'secret\n',
    'docs/guide.md': '# guide\n',
    'docs/keep.txt': 'kept too\n',
    'lock.txt': 'v1\n',
    // the setup command: an install folder and a tracked lockfile rewritten, as npm ci or uv sync do
    'setup.js':
      "const fs = require('fs');\nfs.mkdirSync('deps', { recursive: true });\nfs.writeFileSync('deps/lib.js', 'x');\nfs.writeFileSync('lock.txt', 'v2\\n');\nconsole.log('set up');\n",
    // the checks: pass only where the AI's core/x.ts is, so only in its working copy
    'check.js':
      "if (!require('fs').existsSync('core/x.ts')) {\n  console.error('core/x.ts is missing');\n  process.exit(1);\n}\nconsole.log('checks passed');\n",
  };
  const conversation = async (id: string) =>
    (await p.api(`/api/projects/${id}/conversations`, { method: 'POST', body: {} })).body.id as string;
  const turn = async (id: string, cid: string, prompt: string) => {
    const r = await p.api(`/api/projects/${id}/conversations/${cid}/turns`, {
      method: 'POST',
      body: { cli: 'claude', prompt },
    });
    expect(r.status).toBe(200);
    const events = await p.follow(r.body.job);
    return {
      lines: events.filter((e: any) => e.type === 'line').map((e: any) => e.text) as string[],
      end: events.at(-1),
    };
  };
  const checks = async (id: string, cid: string) => {
    const r = await p.api(`/api/projects/${id}/conversations/${cid}/checks`, { method: 'POST', body: {} });
    expect(r.status).toBe(200);
    return (await p.follow(r.body.job)).at(-1);
  };
  beforeAll(async () => {
    p = await platform(fakeAiEnv().env);
    plain = path.join(dir, 'd135-plain');
    write(plain, SAMPLE);
    const r = await p.api('/api/projects/scratch', { method: 'POST', body: { name: 'D135 plain', path: plain } });
    plainId = r.body.id;
    plain = r.body.path;
  });

  it('checks the project’s commands, its list and its dev address, and keeps them per project', async () => {
    const refused = async (values: Record<string, unknown>, error: string, scope = plainId) =>
      expect(await put(scope, values)).toMatchObject({ status: 400, body: { error } });
    await refused({ exclude: ['../outside'] }, 'forge_exclude');
    await refused({ exclude: ['a/../../b'] }, 'forge_exclude');
    await refused({ exclude: ['/abs'] }, 'forge_exclude');
    await refused({ exclude: ['C:/Windows'] }, 'forge_exclude');
    await refused({ exclude: ['!.env'] }, 'forge_exclude');
    await refused({ exclude: ['x'.repeat(201)] }, 'forge_exclude');
    await refused({ exclude: Array.from({ length: 51 }, (_, i) => `f${i}`) }, 'forge_exclude');
    await refused({ exclude: 'secret' }, 'forge_exclude');
    await refused({ setupCommand: 'npm ci\nrm -rf /' }, 'forge_command');
    await refused({ checkCommand: 'x'.repeat(1001) }, 'forge_command');
    await refused({ devUrl: 'http://example.com:3000' }, 'forge_dev_url');
    await refused({ devUrl: 'http://localhost' }, 'forge_dev_url');
    await refused({ devUrl: 'file:///C:/x' }, 'forge_dev_url');
    // set per project only
    await refused({ setupCommand: 'npm ci' }, 'forge_setting', 'global');
    expect(
      JSON.parse(fs.readFileSync(path.join(p.home.dir, 'platform.json'), 'utf8')).projects[0].forge,
    ).toBeUndefined();
    const ok = await put(plainId, {
      exclude: [' secret ', 'docs\\*.md', './secret'],
      devUrl: 'http://127.0.0.1:5173/',
    });
    expect(ok.body.project).toEqual({ exclude: ['secret', 'docs/*.md'], devUrl: 'http://127.0.0.1:5173/' });
    expect(ok.body.effective).toMatchObject({ exclude: ['secret', 'docs/*.md'], setupCommand: '', checkCommand: '' });
    // another project, and all projects, keep none
    expect((await p.api(`/api/forge/settings?project=${p.id}`)).body.effective.exclude).toEqual([]);
    await put(plainId, { devUrl: null });
  });

  it('leaves out of a copy what .gitignore and the project’s list name, and keeps them out of the changes', async () => {
    const cid = await conversation(plainId);
    const { lines, end } = await turn(
      plainId,
      cid,
      'show files ignored-dir,x.log,keep.txt,secret,docs/guide.md,docs/keep.txt,.gitignore write into secret/new.txt',
    );
    expect(end.type).toBe('done');
    expect(lines).toContain('files: keep.txt,docs/keep.txt,.gitignore');
    expect(end.result.changes.map((c: any) => c.path)).toEqual(['core/x.ts']);
    await p.api(`/api/projects/${plainId}/conversations/${cid}/discard`, { method: 'POST', body: {} });
  });

  it('leaves the same out of a git worktree, tracked files the list names included', async () => {
    const folder = path.join(dir, 'd135-git');
    write(folder, SAMPLE);
    const git = (...args: string[]) => execFileSync('git', args, { cwd: folder, encoding: 'utf8' }).trim();
    git('init', '--quiet');
    git('add', '-A');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '--quiet', '-m', 'start');
    expect(git('ls-files')).toContain('secret/s.txt');
    const id = (await p.api('/api/projects/scratch', { method: 'POST', body: { name: 'D135 git', path: folder } })).body
      .id as string;
    await put(id, { exclude: ['secret/', 'docs/*.md'] });
    const cid = await conversation(id);
    const { lines, end } = await turn(
      id,
      cid,
      'show files ignored-dir,x.log,keep.txt,secret,docs/guide.md,docs/keep.txt show copy write into secret/new.txt',
    );
    expect(end.type).toBe('done');
    expect(lines).toContain('copy: env=false draft=none worktree=true');
    expect(lines).toContain('files: keep.txt,docs/keep.txt');
    expect(end.result.changes.map((c: any) => c.path)).toEqual(['core/x.ts']);
    // the person's repository is as it was
    expect(git('status', '--porcelain')).toBe('');
    await p.api(`/api/projects/${id}/conversations/${cid}/discard`, { method: 'POST', body: {} });
    expect(git('worktree', 'list').split('\n')).toHaveLength(1);
  }, 60_000);

  it('runs the setup command once in a new copy, before the AI, and keeps what it made out of the changes', async () => {
    await put(plainId, { setupCommand: 'node setup.js', exclude: null });
    const cid = await conversation(plainId);
    const first = await turn(plainId, cid, 'show files deps/lib.js');
    expect(first.end.type).toBe('done');
    expect(first.lines).toContain('setup {"command":"node setup.js"}');
    const ran = first.lines.find((l) => l.startsWith('tool {') && l.includes('"setup":true'));
    expect(JSON.parse(ran!.slice(5))).toMatchObject({ command: 'node setup.js', exit: 0, setup: true });
    expect(JSON.parse(ran!.slice(5)).output).toContain('set up');
    // before the AI: its copy already had what the setup made
    expect(first.lines).toContain('files: deps/lib.js');
    // deps/ and the rewritten lock.txt are the setup's, not the AI's
    expect(first.end.result.changes.map((c: any) => c.path)).toEqual(['core/x.ts']);
    // a follow-up in the same copy does not set it up again
    const next = await turn(plainId, cid, 'show files deps/lib.js');
    expect(next.lines.some((l) => l.startsWith('setup {'))).toBe(false);
    expect(next.lines).toContain('files: deps/lib.js');
    expect(next.end.result.changes.map((c: any) => c.path)).toEqual(['core/x.ts']);
    // the saved turn shows the setup as Forge's command, never as something the AI said
    const saved = (await p.api(`/api/projects/${plainId}/conversations/${cid}`)).body;
    expect(saved.turns[0].tools[0]).toMatchObject({ command: 'node setup.js', exit: 0, setup: true });
    expect(saved.turns[0].said.join('\n')).not.toContain('setup');
    expect(fs.existsSync(path.join(plain, 'deps'))).toBe(false);
    await p.api(`/api/projects/${plainId}/conversations/${cid}/discard`, { method: 'POST', body: {} });
  }, 60_000);

  it('stops the run when the setup fails, keeps the copy, and sets it up again on the next message', async () => {
    await put(plainId, { setupCommand: `node -e "console.log('about to fail'); process.exit(3)"` });
    const cid = await conversation(plainId);
    const failed = await turn(plainId, cid, 'show files deps/lib.js');
    expect(failed.end).toMatchObject({ type: 'failed', error: 'ai_setup_failed' });
    // the AI never started
    expect(failed.lines.some((l) => l.startsWith('files:'))).toBe(false);
    const c = (await p.api(`/api/projects/${plainId}/conversations/${cid}`)).body;
    expect(c.turns[0].outcome).toBe('failed');
    expect(c.turns[0].tools[0]).toMatchObject({ exit: 3, setup: true });
    expect(c.turns[0].tools[0].output).toContain('about to fail');
    // the copy is kept for the person to look at (the terminal opens there)
    expect(c.review).toMatchObject({ changes: [] });
    const kept = c.review.run;
    await put(plainId, { setupCommand: 'node setup.js' });
    const again = await turn(plainId, cid, 'show files deps/lib.js');
    expect(again.end.type).toBe('done');
    expect(again.end.result.run).toBe(kept);
    expect(again.lines).toContain('setup {"command":"node setup.js"}');
    expect(again.lines).toContain('files: deps/lib.js');
    expect(again.end.result.changes.map((c: any) => c.path)).toEqual(['core/x.ts']);
    await p.api(`/api/projects/${plainId}/conversations/${cid}/discard`, { method: 'POST', body: {} });
    await put(plainId, { setupCommand: null });
  }, 60_000);

  it('tells the AI about the project’s checks and dev server', async () => {
    await put(plainId, { checkCommand: 'node check.js', devCommand: 'node dev.js', devUrl: 'http://127.0.0.1:5999/' });
    const cid = await conversation(plainId);
    const { lines } = await turn(plainId, cid, 'show rules');
    expect(lines).toContain(
      'checks: node check.js | dev: node dev.js @ http://127.0.0.1:5999/ | start from Sinopis: true',
    );
    await p.api(`/api/projects/${plainId}/conversations/${cid}/discard`, { method: 'POST', body: {} });
    await put(plainId, { checkCommand: null, devCommand: null, devUrl: null });
  });

  it('runs the checks in the run’s working copy from the review: pass, fail, stop', async () => {
    const cid = await conversation(plainId);
    // none set, or no copy yet
    expect(
      await p.api(`/api/projects/${plainId}/conversations/${cid}/checks`, { method: 'POST', body: {} }),
    ).toMatchObject({ status: 400, body: { error: 'check_none' } });
    await put(plainId, { checkCommand: 'node check.js' });
    expect(
      await p.api(`/api/projects/${plainId}/conversations/${cid}/checks`, { method: 'POST', body: {} }),
    ).toMatchObject({ status: 404, body: { error: 'ai_run_unknown' } });
    expect((await turn(plainId, cid, 'a change')).end.type).toBe('done');
    // the AI's core/x.ts is in its copy only: the checks pass there
    expect(fs.existsSync(path.join(plain, 'core', 'x.ts'))).toBe(false);
    const passed = await checks(plainId, cid);
    expect(passed.type).toBe('done');
    expect(passed.result).toMatchObject({
      command: 'node check.js',
      passed: true,
      exit: 0,
      setup: false,
      missing: false,
    });
    expect(passed.result.lines).toContain('checks passed');
    await put(plainId, { checkCommand: `node -e "console.error('2 tests failed'); process.exit(2)"` });
    const failed = await checks(plainId, cid);
    expect(failed.result).toMatchObject({ passed: false, exit: 2, missing: false });
    expect(failed.result.lines).toContain('2 tests failed');
    // a module the output says is not there, and no setup command: said to lack its dependencies
    await put(plainId, { checkCommand: `node -e "console.error('Cannot find module vitest'); process.exit(1)"` });
    expect((await checks(plainId, cid)).result).toMatchObject({ passed: false, missing: true });
    // a long one, stopped
    await put(plainId, { checkCommand: 'node -e "setTimeout(() => {}, 60000)"' });
    const long = await p.api(`/api/projects/${plainId}/conversations/${cid}/checks`, { method: 'POST', body: {} });
    expect(
      await p.api(`/api/projects/${plainId}/conversations/${cid}/checks`, { method: 'POST', body: {} }),
    ).toMatchObject({ status: 409, body: { error: 'check_running' } });
    await new Promise((r) => setTimeout(r, 1500));
    await p.api(`/api/projects/${plainId}/conversations/${cid}/checks`, { method: 'DELETE' });
    const stopped = (await p.follow(long.body.job)).at(-1);
    expect(stopped.result).toMatchObject({ passed: false, stopped: true, exit: null });
    await p.api(`/api/projects/${plainId}/conversations/${cid}/discard`, { method: 'POST', body: {} });
    await put(plainId, { checkCommand: null });
  }, 60_000);

  it('runs and stops a project from scratch with its dev command, like a template’s run', async () => {
    expect(await p.api(`/api/projects/${plainId}/run`)).toMatchObject({
      status: 409,
      body: { error: 'template_only' },
    });
    const port = await new Promise<number>((resolve) => {
      const s = net.createServer();
      s.listen(0, '127.0.0.1', () => {
        const n = (s.address() as AddressInfo).port;
        s.close(() => resolve(n));
      });
    });
    write(plain, {
      'dev.js': `require('http').createServer((q, s) => s.end('dev page')).listen(${port}, '127.0.0.1');\nconsole.log('listening');\n`,
    });
    const url = `http://127.0.0.1:${port}/`;
    await put(plainId, { devCommand: 'node dev.js', devUrl: url });
    expect((await p.api(`/api/projects/${plainId}/run`)).body).toMatchObject({ state: 'stopped', url: null });
    const started = await p.api(`/api/projects/${plainId}/run`, { method: 'POST', body: {} });
    expect(started.body.state).toBe('starting');
    let status = started.body;
    for (let i = 0; i < 60 && status.state !== 'running'; i++) {
      await new Promise((r) => setTimeout(r, 500));
      status = (await p.api(`/api/projects/${plainId}/run`)).body;
    }
    expect(status).toMatchObject({ state: 'running', port, url, dev: true, admin: null });
    expect(await (await fetch(url)).text()).toBe('dev page');
    const stopped = await p.api(`/api/projects/${plainId}/run/stop`, { method: 'POST', body: {} });
    expect(stopped.body.state).toBe('stopped');
    let down = false;
    for (let i = 0; i < 20 && !down; i++) {
      await new Promise((r) => setTimeout(r, 300));
      down = await fetch(url).then(
        () => false,
        () => true,
      );
    }
    expect(down).toBe(true);
    // a command that ends before its address answers fails, with a catalogue code
    await put(plainId, { devCommand: 'node -e "process.exit(1)"' });
    await p.api(`/api/projects/${plainId}/run`, { method: 'POST', body: {} });
    for (let i = 0; i < 40 && status.state !== 'failed'; i++) {
      await new Promise((r) => setTimeout(r, 300));
      status = (await p.api(`/api/projects/${plainId}/run`)).body;
    }
    expect(status).toMatchObject({ state: 'failed', error: 'dev_exited' });
    await put(plainId, { devCommand: null, devUrl: null });
  }, 60_000);
});

describe('the AI’s environment, its allowed commands and Forge’s storage (D136)', () => {
  let p: Awaited<ReturnType<typeof platform>>;
  let gitId: string;
  let folder: string;
  const put = (scope: string, values: Record<string, unknown>) =>
    p.api('/api/forge/settings', { method: 'PUT', body: { scope, values } });
  const setVars = (id: string, values: Record<string, unknown>) =>
    p.api(`/api/forge/env/${id}`, { method: 'PUT', body: { values } });
  const turn = async (id: string, cli: string, prompt: string, extra = {}) => {
    const cid = (await p.api(`/api/projects/${id}/conversations`, { method: 'POST', body: {} })).body.id as string;
    const r = await p.api(`/api/projects/${id}/conversations/${cid}/turns`, {
      method: 'POST',
      body: { cli, prompt, ...extra },
    });
    expect(r.status).toBe(200);
    const events = await p.follow(r.body.job);
    return {
      cid,
      lines: events.filter((e: any) => e.type === 'line').map((e: any) => e.text) as string[],
      end: events.at(-1),
    };
  };
  /** Every file under a folder whose content holds a text. */
  const holding = (dir: string, text: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) return holding(f, text);
      return fs.readFileSync(f).includes(text) ? [f] : [];
    });
  const SECRET = 'value-d136-only-in-env';

  beforeAll(async () => {
    p = await platform({ ...fakeAiEnv().env, PLATFORM_ONLY_D136: 'platform-secret', LANG: 'fr_FR.UTF-8' });
    folder = path.join(dir, 'd136-git');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'README.md'), '# d136\n');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: folder, encoding: 'utf8' }).trim();
    git('init', '--quiet');
    git('add', '-A');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '--quiet', '-m', 'start');
    const r = await p.api('/api/projects/scratch', { method: 'POST', body: { name: 'D136', path: folder } });
    gitId = r.body.id;
  });

  it('keeps a project’s variables in their own file, refuses Forge’s own names, and never sends a value back', async () => {
    const refused = async (values: Record<string, unknown>, error: string) =>
      expect(await setVars(gitId, values)).toMatchObject({ status: 400, body: { error } });
    await refused({ PATH: 'x' }, 'forge_env_reserved');
    await refused({ Path: 'x' }, 'forge_env_name');
    await refused({ CLAUDE_CONFIG_DIR: 'x' }, 'forge_env_reserved');
    await refused({ CODEX_HOME: 'x' }, 'forge_env_reserved');
    await refused({ FK_TOKEN: 'x' }, 'forge_env_reserved');
    await refused({ USERPROFILE: 'x' }, 'forge_env_reserved');
    await refused({ 'MY KEY': 'x' }, 'forge_env_name');
    await refused({ my_key: 'x' }, 'forge_env_name');
    await refused({ '1KEY': 'x' }, 'forge_env_name');
    await refused({ MY_KEY: 'a\nb' }, 'forge_env_value');
    await refused({ MY_KEY: 3 }, 'forge_env_value');
    const set = await setVars(gitId, { MY_KEY: SECRET, OTHER_D136: 'other' });
    expect(set).toMatchObject({ status: 200, body: { vars: ['MY_KEY', 'OTHER_D136'] } });
    const file = path.join(p.home.dir, 'forge-env.json');
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))[gitId]).toEqual({ MY_KEY: SECRET, OTHER_D136: 'other' });
    if (process.platform !== 'win32') expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    // the page sees the names only, in the settings and nowhere else
    const read = await p.api(`/api/forge/settings?project=${gitId}`);
    expect(read.body.vars).toEqual(['MY_KEY', 'OTHER_D136']);
    expect(JSON.stringify(read.body)).not.toContain(SECRET);
    expect(fs.readFileSync(path.join(p.home.dir, 'platform.json'), 'utf8')).not.toContain(SECRET);
    // removed with null; the other project has none
    expect((await setVars(gitId, { OTHER_D136: null })).body.vars).toEqual(['MY_KEY']);
    expect((await p.api(`/api/forge/settings?project=${p.id}`)).body.vars).toEqual([]);
  });

  it('gives the AI programs only what they need, the project’s variables, and the whole environment when asked', async () => {
    const vars = async (cli: string) =>
      (await turn(gitId, cli, 'show vars PLATFORM_ONLY_D136,LANG,MY_KEY')).lines.find((l) => l.startsWith('vars: '));
    expect(await vars('claude')).toBe(`vars: PLATFORM_ONLY_D136=none LANG=fr_FR.UTF-8 MY_KEY=${SECRET}`);
    expect(await vars('codex')).toBe(`vars: PLATFORM_ONLY_D136=none LANG=fr_FR.UTF-8 MY_KEY=${SECRET}`);
    expect((await put('global', { wholeEnv: true })).body.effective.wholeEnv).toBe(true);
    expect(await vars('claude')).toBe(`vars: PLATFORM_ONLY_D136=platform-secret LANG=fr_FR.UTF-8 MY_KEY=${SECRET}`);
    expect(await vars('codex')).toBe(`vars: PLATFORM_ONLY_D136=platform-secret LANG=fr_FR.UTF-8 MY_KEY=${SECRET}`);
    await put('global', { wholeEnv: null });
  }, 60_000);

  it('never puts a variable in the prompt, the working copy or the conversation files', async () => {
    const { lines, end, cid } = await turn(gitId, 'claude', 'scan for MY_KEY');
    expect(end.type).toBe('done');
    expect(lines).toContain('scan: env=true prompt=false files=false');
    // its conversation, and every working copy (earlier tests' conversations show the value on purpose)
    expect(fs.readFileSync(path.join(p.home.dir, 'conversations', gitId, `${cid}.json`), 'utf8').includes(SECRET)).toBe(
      false,
    );
    expect(holding(path.join(p.home.dir, 'worktrees'), SECRET)).toEqual([]);
    await p.api(`/api/projects/${gitId}/conversations/${cid}/discard`, { method: 'POST', body: {} });
  });

  it('passes the variables to the project’s setup and check commands', async () => {
    const script = `node -e "process.exit(process.env.MY_KEY === '${SECRET}' ? 0 : 4)"`;
    await put(gitId, { setupCommand: script, checkCommand: script });
    const { end, cid } = await turn(gitId, 'claude', 'write something');
    expect(end.type).toBe('done');
    const r = await p.api(`/api/projects/${gitId}/conversations/${cid}/checks`, { method: 'POST', body: {} });
    expect((await p.follow(r.body.job)).at(-1).result).toMatchObject({ passed: true });
    await p.api(`/api/projects/${gitId}/conversations/${cid}/discard`, { method: 'POST', body: {} });
    await put(gitId, { setupCommand: null, checkCommand: null });
  }, 60_000);

  it('limits Claude Code to the allowed commands; Codex keeps commands on or off', async () => {
    const refused = async (values: Record<string, unknown>) =>
      expect(await put(gitId, values)).toMatchObject({ status: 400, body: { error: 'forge_allowed' } });
    await refused({ allowedCommands: ['npm test && rm -rf /'] });
    await refused({ allowedCommands: ['npm "test"'] });
    await refused({ allowedCommands: ['echo %PATH%'] });
    await refused({ allowedCommands: ['npm test:*'] });
    await refused({ allowedCommands: ['Bash(x)'] });
    await refused({ allowedCommands: ['a,b'] });
    await refused({ allowedCommands: 'npm test' });
    await refused({ allowedCommands: Array.from({ length: 31 }, (_, i) => `c${i}`) });
    expect((await put('global', { allowedCommands: ['npm test'] })).body).toMatchObject({ error: 'forge_setting' });
    const ok = await put(gitId, { allowedCommands: [' npm  test ', 'git status', 'npm test'] });
    expect(ok.body.project.allowedCommands).toEqual(['npm test', 'git status']);
    const tools = (await turn(gitId, 'claude', 'show tools')).lines.find((l) => l.startsWith('tools: '))!;
    const [defined, allowed] = tools.split(' | allowed: ');
    // Bash is defined, and only the listed commands are allowed
    expect(defined!.split(',')).toContain('Bash');
    expect(allowed!.split(',')).toEqual(expect.arrayContaining(['Bash(npm test:*)', 'Bash(git status:*)']));
    expect(allowed!.split(',')).not.toContain('Bash');
    // with commands off, none
    await put(gitId, { commands: false });
    const off = (await turn(gitId, 'claude', 'show tools')).lines.find((l) => l.startsWith('tools: '))!;
    expect(off).not.toContain('Bash');
    await put(gitId, { allowedCommands: null, commands: null });
    const any = (await turn(gitId, 'claude', 'show tools')).lines.find((l) => l.startsWith('tools: '))!;
    // none listed: each is asked of the person (D204), but the project's own check
    const allowedOf = (l: string) =>
      l
        .split(' | allowed: ')[1]!
        .split(',')
        .filter((x) => x.startsWith('Bash'));
    expect(any.split(' | allowed: ')[0]).toContain('Bash');
    expect(allowedOf(any)).toEqual([]);
    await put(gitId, { checkCommand: 'npm run check' });
    const own = (await turn(gitId, 'claude', 'show tools')).lines.find((l) => l.startsWith('tools: '))!;
    expect(allowedOf(own)).toEqual(['Bash(npm run check:*)']);
    await put(gitId, { checkCommand: null });
  }, 60_000);

  it('lists what Forge keeps and cleans up only what no conversation references', async () => {
    // a conversation's copy with changes waiting for review
    const kept = await turn(gitId, 'claude', 'write something');
    const run = (await p.api(`/api/projects/${gitId}/conversations/${kept.cid}`)).body.review.run as string;
    // a copy whose conversation went, and whose changes were undone by hand: nobody's any more
    const gone = await turn(gitId, 'claude', 'write something');
    const goneRun = (await p.api(`/api/projects/${gitId}/conversations/${gone.cid}`)).body.review.run as string;
    fs.rmSync(path.join(p.home.dir, 'conversations', gitId, `${gone.cid}.json`));
    const goneCopy = path.join(p.home.dir, 'worktrees', gone.cid);
    fs.rmSync(path.join(goneCopy, 'core'), { recursive: true, force: true });
    // a copy whose conversation went but whose changes are still there: kept
    const orphan = await turn(gitId, 'claude', 'write something');
    const orphanRun = (await p.api(`/api/projects/${gitId}/conversations/${orphan.cid}`)).body.review.run as string;
    fs.rmSync(path.join(p.home.dir, 'conversations', gitId, `${orphan.cid}.json`));
    // a folder a stopped platform left, undo data and files nobody references, old enough
    const old = new Date(Date.now() - 2 * 24 * 60 * 60_000);
    fs.mkdirSync(path.join(p.home.dir, 'worktrees', 'leftover1'), { recursive: true });
    fs.writeFileSync(path.join(p.home.dir, 'worktrees', 'leftover1', 'big.txt'), 'x'.repeat(5000));
    const undo = path.join(p.home.dir, 'apply-undo', 'stale-undo');
    fs.mkdirSync(undo, { recursive: true });
    fs.writeFileSync(path.join(undo, 'undo.json'), '{}');
    fs.utimesSync(undo, old, old);
    const uploads = path.join(p.home.dir, 'atelier', gitId, 'uploads');
    fs.mkdirSync(uploads, { recursive: true });
    fs.writeFileSync(path.join(uploads, 'aaaaaaaa-old.png'), 'old');
    fs.utimesSync(path.join(uploads, 'aaaaaaaa-old.png'), old, old);
    // sent a moment ago for a message not written yet: kept
    fs.writeFileSync(path.join(uploads, 'bbbbbbbb-new.png'), 'new');

    // in a message not sent yet, days later: its browser says so, and it stays (D205)
    fs.writeFileSync(path.join(uploads, 'cccccccc-draft.png'), 'draft');
    fs.utimesSync(path.join(uploads, 'cccccccc-draft.png'), old, old);
    const drafts = ['cccccccc-draft.png', '../../x'];

    const report = (await p.api('/api/forge/storage', { method: 'POST', body: { drafts } })).body;
    const byId = new Map(report.copies.map((c: any) => [c.id, c]));
    expect(byId.get(run)).toMatchObject({
      kind: 'worktree',
      project: gitId,
      conversations: [{ project: gitId, id: kept.cid }],
      changes: true,
      busy: false,
    });
    expect((byId.get(run) as any).bytes).toBeGreaterThan(0);
    expect(byId.get(goneRun)).toMatchObject({ conversations: [], changes: false });
    expect(byId.get(orphanRun)).toMatchObject({ conversations: [], changes: true });
    expect(report.leftovers.count).toBe(1);
    expect(report.leftovers.bytes).toBeGreaterThanOrEqual(5000);
    expect(report.undo).toMatchObject({ count: 1, unused: 1 });
    expect(report.files).toMatchObject({ count: 3, unused: 1 });
    expect(report.freeable).toBeGreaterThan(5000);
    expect(report.total).toBeGreaterThanOrEqual(report.freeable);

    const cleaned = (await p.api('/api/forge/storage/clean', { method: 'POST', body: { drafts } })).body;
    expect(cleaned.removed).toEqual({ copies: 1, leftovers: 1, undo: 1, files: 1 });
    expect(fs.existsSync(goneCopy)).toBe(false);
    expect(fs.existsSync(path.join(p.home.dir, 'worktrees', kept.cid))).toBe(true);
    expect(fs.existsSync(path.join(p.home.dir, 'worktrees', orphan.cid))).toBe(true);
    expect(fs.existsSync(path.join(uploads, 'bbbbbbbb-new.png'))).toBe(true);
    expect(fs.existsSync(path.join(uploads, 'cccccccc-draft.png'))).toBe(true);
    const left = cleaned.report.copies.map((c: any) => c.id);
    expect(left).toEqual(expect.arrayContaining([run, orphanRun]));
    expect(left).not.toContain(goneRun);
    // the project's repository forgot the worktree that went
    const listed = execFileSync('git', ['worktree', 'list'], { cwd: folder, encoding: 'utf8' });
    expect(listed).not.toContain(gone.cid);
    // the conversation's copy still opens for review
    expect((await p.api(`/api/projects/${gitId}/conversations/${kept.cid}`)).body.review.run).toBe(run);
    await p.api(`/api/projects/${gitId}/conversations/${kept.cid}/discard`, { method: 'POST', body: {} });
  }, 90_000);
});
