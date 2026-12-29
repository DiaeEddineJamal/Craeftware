/*
 * Bringing a project's earlier AI work into Forge through the API (D127): the scan, the import job,
 * instructions within their limit and the optional summary, with fixture Claude Code and Codex homes
 * in a temporary folder (never the person's own) and the fake CLIs.
 */
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { create } from '@craeftware/cli';
import { claudeFolderName, importedId } from '../server/ai-import.js';
import { createPlatform } from '../server/app.js';
import { createHome } from '../server/home.js';
// @ts-expect-error: a plain .mjs helper, shared with the e2e platform
import { fakeAiEnv } from './fake-cli/bin.mjs';

const TOKEN = 'test-token-import-0123456789';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-import-routes-'));
const claudeDir = path.join(dir, 'claude');
const codexDir = path.join(dir, 'codex');
let base: string;
let server: ReturnType<ReturnType<typeof createPlatform>['listen']>;
let fakeBin: string;

const api = (p: string, init: RequestInit = {}) =>
  fetch(base + p, {
    ...init,
    headers: { authorization: `Bearer ${TOKEN}`, ...(init.body ? { 'content-type': 'application/json' } : {}) },
  });
const json = async (r: Response) => ({ status: r.status, body: await r.json() });
const post = (p: string, body: unknown) => api(p, { method: 'POST', body: JSON.stringify(body) });
/** A job's end, from its event stream. */
async function end(job: string) {
  const text = await (await api(`/api/jobs/${job}/events`)).text();
  const events = text
    .split('\n')
    .filter((l) => l.startsWith('data: '))
    .map((l) => JSON.parse(l.slice(6)));
  return events.at(-1);
}

const jsonl = (records: unknown[]) => records.map((r) => JSON.stringify(r)).join('\n') + '\n';
function claudeSession(cwd: string, id: string, prompts: string[]) {
  const f = path.join(claudeDir, 'projects', claudeFolderName(cwd), `${id}.jsonl`);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(
    f,
    jsonl(
      prompts.flatMap((p, i) => [
        {
          type: 'user',
          cwd,
          timestamp: `2026-12-01T10:00:${String(i % 60).padStart(2, '0')}.000Z`,
          message: { content: p },
        },
        {
          type: 'assistant',
          message: { model: 'claude-opus-5-5', content: [{ type: 'text', text: `answer to ${p}` }] },
        },
      ]),
    ),
  );
  return f;
}
function codexSession(cwd: string, id: string, prompt: string) {
  const f = path.join(
    codexDir,
    'sessions',
    '2026',
    '12',
    '02',
    `rollout-2026-12-02T10-00-00-${id}-${path.basename(cwd)}.jsonl`,
  );
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(
    f,
    jsonl([
      { type: 'session_meta', payload: { id, cwd } },
      {
        type: 'response_item',
        timestamp: '2026-12-02T10:00:00.000Z',
        payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: prompt }] },
      },
      {
        type: 'response_item',
        payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'ok' }] },
      },
    ]),
  );
  return f;
}
/** A project from scratch on a fresh folder; its id and canonical path. */
async function scratch(name: string) {
  const folder = path.join(dir, 'work', name);
  fs.mkdirSync(folder, { recursive: true });
  const r = await json(await post('/api/projects/scratch', { name, path: folder }));
  expect(r.status).toBe(200);
  return { id: r.body.id as string, root: r.body.path as string };
}

beforeAll(async () => {
  const fake = fakeAiEnv();
  fakeBin = fake.bin;
  const home = createHome(path.join(dir, 'home'));
  home.update((d) => void (d.projectsDir = path.join(dir, 'new')));
  const userHome = path.join(dir, 'user');
  fs.mkdirSync(path.join(userHome, '.codeium', 'windsurf'), { recursive: true });
  const env = {
    ...fake.env,
    CLAUDE_CONFIG_DIR: claudeDir,
    CODEX_HOME: codexDir,
    HOME: userHome,
    USERPROFILE: userHome,
    APPDATA: path.join(userHome, 'AppData', 'Roaming'),
  };
  server = createPlatform({ home, token: TOKEN, aiEnv: env }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
}, 120_000);
afterAll(async () => {
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(fakeBin, { recursive: true, force: true });
});

describe('the scan', () => {
  it('lists the folder’s sessions, instruction files, skills and what cannot be read, no file paths', async () => {
    const p = await scratch('scan');
    claudeSession(p.root, 'c1', ['Build the home page']);
    codexSession(p.root, 'x1', 'Add the API');
    fs.writeFileSync(path.join(p.root, 'CLAUDE.md'), 'Be brief.\n');
    fs.writeFileSync(path.join(p.root, 'AGENTS.md'), 'Use tabs.\n');
    fs.mkdirSync(path.join(p.root, '.agents', 'skills', 'lint'), { recursive: true });
    fs.writeFileSync(
      path.join(p.root, '.agents', 'skills', 'lint', 'SKILL.md'),
      '---\nname: lint\ndescription: Lint\n---\n',
    );
    const r = await json(await api(`/api/projects/${p.id}/atelier/import`));
    expect(r.status).toBe(200);
    expect(r.body.sessions.map((s: any) => [s.cli, s.id, s.title, s.imported]).sort()).toEqual([
      ['claude', 'c1', 'Build the home page', false],
      ['codex', 'x1', 'Add the API', false],
    ]);
    expect(JSON.stringify(r.body)).not.toContain(claudeDir.replace(/\\/g, '\\\\'));
    expect(r.body.sessions[0].file).toBeUndefined();
    // a project from scratch: CLAUDE.md is offered ticked too
    expect(r.body.instructions.map((f: any) => [f.file, f.readBy, f.suggested])).toEqual([
      ['CLAUDE.md', ['claude'], true],
      ['AGENTS.md', ['codex'], true],
    ]);
    expect(r.body.room).toBe(8000);
    expect(r.body.skills).toEqual({ claude: [], codex: [{ name: 'lint', description: 'Lint' }] });
    expect(r.body.other).toEqual({ cursor: false, windsurf: true });
  });

  it('does not tick CLAUDE.md in a template project, and keeps the upgrade history route as it was', async () => {
    const root = (await create(path.join(dir, 'work', 'acme'), { from: 'starter' })).root;
    fs.writeFileSync(path.join(root, 'CLAUDE.md'), 'Template rules.\n');
    const added = await json(await post('/api/projects', { path: root }));
    const r = await json(await api(`/api/projects/${added.body.id}/atelier/import`));
    expect(r.body.instructions.find((f: any) => f.file === 'CLAUDE.md')).toMatchObject({ suggested: false });
    expect((await api(`/api/projects/${added.body.id}/history`)).status).toBe(200);
  }, 120_000);

  it('answers project_missing once the folder is gone', async () => {
    const p = await scratch('gone');
    fs.rmSync(p.root, { recursive: true, force: true });
    expect(await json(await api(`/api/projects/${p.id}/atelier/import`))).toEqual({
      status: 404,
      body: { error: 'project_missing' },
    });
  });
});

describe('bringing it in', () => {
  it('imports the picked sessions as conversations and the picked files under their heading', async () => {
    const p = await scratch('bring');
    claudeSession(p.root, 'c1', ['First request', 'Second request']);
    claudeSession(p.root, 'c2', ['Not picked']);
    codexSession(p.root, 'x1', 'Codex request');
    fs.writeFileSync(path.join(p.root, 'AGENTS.md'), 'Use tabs.\n');
    await api(`/api/projects/${p.id}/atelier/instructions`, {
      method: 'PUT',
      body: JSON.stringify({ instructions: 'Mine first.' }),
    });
    const r = await json(
      await post(`/api/projects/${p.id}/atelier/import`, {
        sessions: [
          { cli: 'claude', id: 'c1' },
          { cli: 'codex', id: 'x1' },
        ],
        instructions: ['AGENTS.md'],
      }),
    );
    expect(r.status).toBe(200);
    expect(await end(r.body.job)).toMatchObject({
      type: 'done',
      result: { conversations: 2, skipped: 0, failed: 0, instructions: 1, notes: 0 },
    });
    const list = (await json(await api(`/api/projects/${p.id}/conversations`))).body;
    expect(list.map((c: any) => [c.title, c.imported, c.turns]).sort()).toEqual([
      ['Codex request', 'codex', 1],
      ['First request', 'claude', 2],
    ]);
    const c = (await json(await api(`/api/projects/${p.id}/conversations/${importedId('claude', 'c1')}`))).body;
    expect(c.imported).toMatchObject({ cli: 'claude', session: 'c1' });
    expect(c.turns.map((t: any) => [t.prompt, t.outcome, t.said])).toEqual([
      ['First request', 'imported', ['answer to First request']],
      ['Second request', 'imported', ['answer to Second request']],
    ]);
    const ctx = (await json(await api(`/api/projects/${p.id}/atelier/context`))).body;
    expect(ctx.instructions).toBe('Mine first.\n\n## From AGENTS.md\n\nUse tabs.');
    // the scan now marks them as already in Forge, and the room left shrank
    const scan = (await json(await api(`/api/projects/${p.id}/atelier/import`))).body;
    expect(
      scan.sessions
        .filter((s: any) => s.imported)
        .map((s: any) => s.id)
        .sort(),
    ).toEqual(['c1', 'x1']);
    expect(scan.room).toBe(8000 - ctx.instructions.length);
    // a second import skips what is already in
    const again = await json(
      await post(`/api/projects/${p.id}/atelier/import`, { sessions: [{ cli: 'claude', id: 'c1' }], instructions: [] }),
    );
    expect(await end(again.body.job)).toMatchObject({ result: { conversations: 0, skipped: 1 } });
  });

  it('refuses malformed sessions and files the scan does not find, and more than 50 at once', async () => {
    const p = await scratch('refuse');
    claudeSession(p.root, 'c1', ['Hello']);
    const error = async (body: unknown) => (await json(await post(`/api/projects/${p.id}/atelier/import`, body))).body;
    expect(await error({ sessions: [{ cli: 'gemini', id: 'c1' }] })).toEqual({ error: 'ai_import_unknown' });
    expect(await error({ sessions: [{ cli: 'claude' }] })).toEqual({ error: 'ai_import_unknown' });
    expect(await error({ instructions: ['../secret.md'] })).toEqual({ error: 'ai_import_unknown' });
    expect(await error({ sessions: Array.from({ length: 51 }, () => ({ cli: 'claude', id: 'c1' })) })).toEqual({
      error: 'ai_import_too_many',
    });
  });

  it('writes nothing when the instructions would go past their limit', async () => {
    const p = await scratch('limit');
    fs.writeFileSync(path.join(p.root, 'AGENTS.md'), 'x'.repeat(100));
    await api(`/api/projects/${p.id}/atelier/instructions`, {
      method: 'PUT',
      body: JSON.stringify({ instructions: 'y'.repeat(7950) }),
    });
    const r = await json(await post(`/api/projects/${p.id}/atelier/import`, { instructions: ['AGENTS.md'] }));
    expect(r).toEqual({ status: 400, body: { error: 'instructions_too_long' } });
    expect((await json(await api(`/api/projects/${p.id}/atelier/context`))).body.instructions).toBe('y'.repeat(7950));
  });

  it('counts a session gone since the scan as failed, and still brings in the others', async () => {
    const p = await scratch('vanish');
    // a long first session, so the second is still unread when it disappears
    claudeSession(
      p.root,
      'big',
      Array.from({ length: 4000 }, (_, i) => `request ${i} ${'z'.repeat(200)}`),
    );
    const small = claudeSession(p.root, 'small', ['Will vanish']);
    const r = await json(
      await post(`/api/projects/${p.id}/atelier/import`, {
        sessions: [
          { cli: 'claude', id: 'big' },
          { cli: 'claude', id: 'small' },
        ],
      }),
    );
    fs.rmSync(small);
    expect(await end(r.body.job)).toMatchObject({ result: { conversations: 1, failed: 1 } });
  });

  it('counts a session gone before Bring in as failed, and brings in the others', async () => {
    const p = await scratch('gone-before');
    claudeSession(p.root, 'kept', ['Still here']);
    const r = await json(
      await post(`/api/projects/${p.id}/atelier/import`, {
        sessions: [
          { cli: 'claude', id: 'kept' },
          { cli: 'claude', id: 'cleared-by-claude-code' },
          { cli: 'codex', id: 'kept' },
        ],
      }),
    );
    expect(r.status).toBe(200);
    expect(await end(r.body.job)).toMatchObject({ result: { conversations: 1, failed: 2 } });
  });

  it('adds a short summary to memory when asked, each CLI given only its own sessions', async () => {
    const p = await scratch('summary');
    claudeSession(p.root, 'c1', ['CLAUDE-SESSION work']);
    codexSession(p.root, 'x1', 'CODEX-SESSION work');
    const r = await json(
      await post(`/api/projects/${p.id}/atelier/import`, {
        sessions: [
          { cli: 'claude', id: 'c1' },
          { cli: 'codex', id: 'x1' },
        ],
        summary: true,
      }),
    );
    expect(await end(r.body.job)).toMatchObject({ result: { conversations: 2, notes: 3, unsummarized: [] } });
    const notes = (await json(await api(`/api/projects/${p.id}/atelier/context`))).body.memory.map((n: any) => n.text);
    expect(notes.sort()).toEqual(['The site uses Postgres', 'claude saw CLAUDE-SESSION', 'codex saw CODEX-SESSION']);
  });
});
