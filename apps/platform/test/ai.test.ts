/*
 * Optional AI on the platform's server (DECISIONS.md D65–D69), with fake CLIs on a PATH that has no
 * real one: detection, a run in a copy of the project with its activity, the changes with what the
 * rules refuse, applying only what is allowed and chosen, a failed and a cancelled run.
 */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { create } from '@frescokit/cli';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPlatform } from '../server/app.js';
import { BROWSER_RULE, BROWSER_RULE_SCRATCH, promptFor, RULES, rulesFor, SCRATCH_RULES } from '../server/ai.js';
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
  return { api, id, follow, raw, home };
}

beforeAll(async () => {
  root = (await create(path.join(dir, 'client'), { from: 'starter', git: false })).root;
}, 120_000);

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
        /^--model opus \| --permission-mode plan \| --settings .*frescokit-fast-mode\.json \| no skill$/.test(l),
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
    expect(alone).toContain('settings x1: {"ultracode":true}');
    expect(alone.some((l: string) => /^--model opus \| --effort medium \| .*frescokit-ultracode\.json/.test(l))).toBe(
      true,
    );
    // one --settings carries both
    expect(await claude({ ultracode: true, speed: 'fast' })).toContain(
      'settings x1: {"fastMode":true,"ultracode":true}',
    );
    // only a real boolean turns it on (the others are in harness.test.ts)
    expect(await claude({ ultracode: 'true' })).toContain('settings x0: none');
    // ultracode orchestrates through the Workflow tool: defined and allowed only when it is on
    const tools = async (extra: Record<string, unknown>) =>
      (await run({ cli: 'claude', prompt: 'show tools', ...extra })).find((l: string) => l.startsWith('tools: '))!;
    const [toolsList, allowedList] = (await tools({ ultracode: true })).slice(7).split(' | allowed: ');
    expect(toolsList.split(',')).toContain('Workflow');
    expect(allowedList.split(',')).toContain('Workflow');
    expect(await tools({})).not.toContain('Workflow');
    const codex = (extra: Record<string, unknown>) => run({ cli: 'codex', prompt: 'show features', ...extra });
    expect(await codex({ ultracode: true })).toContain('features: features.multi_agent_v2=true');
    expect(await codex({ ultracode: 'yes' })).toContain('features: none');
    // an @mention runs the other AI with its own pick
    const c = (await p.api(`/api/projects/${p.id}/conversations`, { method: 'POST', body: {} })).body;
    const r = await p.api(`/api/projects/${p.id}/conversations/${c.id}/turns`, {
      method: 'POST',
      body: { cli: 'claude', prompt: '@Codex show features', choices: { codex: { ultracode: true } } },
    });
    const lines = (await p.follow(r.body.job)).filter((e: any) => e.type === 'line').map((e: any) => e.text);
    expect(lines).toContain('features: features.multi_agent_v2=true');
  }, 90_000);

  it('passes a Claude version Claude Code caches, and refuses one it does not (D119)', async () => {
    const state = path.join(dir, 'claude-home', '.claude.json');
    fs.writeFileSync(state, JSON.stringify({ additionalModelCostsCache: { 'claude-opus-5-5': { inputTokens: 5 } } }));
    try {
      const models = (await p.api('/api/ai/models')).body;
      expect(models.claude.map((m: any) => m.label)).toEqual(['Fable', 'Opus', 'Sonnet', 'Haiku', 'Opus 5.5']);
      const run = async (model: string) => {
        const r = await p.api(`/api/projects/${p.id}/ai`, {
          method: 'POST',
          body: { cli: 'claude', prompt: 'show choices', model, effort: 'high' },
        });
        return (await p.follow(r.body.job)).filter((e: any) => e.type === 'line').map((e: any) => e.text);
      };
      expect(await run('claude-opus-5-5')).toContain(
        '--model claude-opus-5-5 | --effort high | --permission-mode acceptEdits | no skill',
      );
      expect(await run('claude-opus-9-9')).toContain('--effort high | --permission-mode acceptEdits | no skill');
    } finally {
      fs.rmSync(state, { force: true });
    }
  });

  it('passes the model, effort and skill picked, and only those the CLI offers (D115)', async () => {
    const r = await p.api(`/api/projects/${p.id}/ai`, {
      method: 'POST',
      body: { cli: 'claude', prompt: 'show choices', model: 'opus', effort: 'high', skill: 'frescokit-test-skill' },
    });
    const lines = (await p.follow(r.body.job)).filter((e: any) => e.type === 'line').map((e: any) => e.text);
    expect(lines).toContain('--model opus | --effort high | --permission-mode acceptEdits | /frescokit-test-skill');
    const bad = await p.api(`/api/projects/${p.id}/ai`, {
      method: 'POST',
      body: { cli: 'claude', prompt: 'show choices', model: 'opus; rm -rf', effort: 'huge', skill: 'not-installed' },
    });
    const plain = (await p.follow(bad.body.job)).filter((e: any) => e.type === 'line').map((e: any) => e.text);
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
    const second = await p.api(`/api/projects/${p.id}/conversations/${c.id}/turns`, {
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
    p = await platform(fakeAiEnv().env);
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
    expect(steer.body).toEqual({ mode: 'live' });
    const lines = (await p.follow(r.body.job)).filter((e: any) => e.type === 'line').map((e: any) => e.text);
    expect(lines).toContain('Noted while working: also add a note');
    const turn = (await p.api(`/api/projects/${p.id}/conversations/${c.id}`)).body.turns[0];
    expect(turn.steered).toEqual(['also add a note']);
    expect(
      (await p.api(`/api/projects/${p.id}/conversations/${c.id}/steer`, { method: 'POST', body: { text: 'late' } }))
        .status,
    ).toBe(409);
  });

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
    expect(third.lines).toContain('I can see 2 earlier requests.');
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
    expect(promptFor('do it', '', false, false)).toBe(`${SCRATCH_RULES}The request:\ndo it`);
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
    p = await platform(fakeAiEnv().env);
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
