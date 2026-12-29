/*
 * The shared context written into each request (DECISIONS.md D105), titles from a first request, and the
 * folders and pins of Sinopis's sidebar (D132): kept beside the conversations, moves within a project only.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asConversation } from '../server/ai-import.js';
import { createPlatform } from '../server/app.js';
import { contextFor, createConversations, filesOf, titleFrom, type Turn } from '../server/conversations.js';
import { createHome } from '../server/home.js';

const turn = (over: Partial<Turn>): Turn => ({
  id: 'x',
  at: '2026-12-19T10:00:00.000Z',
  cli: 'claude',
  prompt: 'a hook',
  web: false,
  said: ['Done.'],
  actions: [],
  files: [],
  outcome: 'applied',
  ...over,
});

it('the files of a conversation say who sent or made them, each once (D175)', () => {
  const plan = { upload: 'aaaaaaaa-plan.png', name: 'plan.png', size: 1 };
  expect(
    filesOf([
      turn({ prompt: 'look', attached: [plan], steered: ['and', { text: 'this', attached: [plan] }] }),
      turn({ cli: 'codex', prompt: 'draw', images: ['bbbbbbbb-hero.png'] }),
    ]),
  ).toEqual([
    { upload: 'aaaaaaaa-plan.png', from: 'sent by the person with "look"' },
    { upload: 'bbbbbbbb-hero.png', from: 'picture made by Codex CLI for "draw"' },
  ]);
});

describe('the conversation so far', () => {
  it('is empty before the first answer', () => {
    expect(contextFor([])).toBe('');
    expect(contextFor([turn({ outcome: 'working' })])).toBe('');
  });

  it('says who answered, what was said and what became of the files', () => {
    const text = contextFor([
      turn({ files: [{ path: 'custom/hooks.ts', kind: 'changed' }], applied: ['custom/hooks.ts'] }),
      turn({
        cli: 'codex',
        prompt: 'a route',
        outcome: 'pending',
        files: [{ path: 'custom/routes.ts', kind: 'changed' }],
      }),
      turn({ prompt: 'a page', outcome: 'discarded' }),
    ]);
    expect(text).toContain('1. Request (answered by Claude Code): a hook');
    expect(text).toContain('Files changed: custom/hooks.ts (applied to the project: custom/hooks.ts)');
    expect(text).toContain('2. Request (answered by Codex CLI): a route');
    expect(text).toContain('not applied yet');
    // a deletion left out: its file is still there (D206)
    const files = [
      { path: 'a.txt', kind: 'deleted' as const },
      { path: 'b.txt', kind: 'deleted' as const },
    ];
    expect(contextFor([turn({ files, applied: ['a.txt'] })])).toContain(
      'applied to the project: the deletion of a.txt; left out, not in the project: the deletion of b.txt',
    );
    expect(text).toContain('3. Request (answered by Claude Code): a page');
    expect(text).toContain('No files changed (discarded by the person, not in the project).');
  });

  it('stays under its size, dropping the oldest turns first', () => {
    const turns = Array.from({ length: 40 }, (_, i) => turn({ prompt: `request ${i}`, said: ['x'.repeat(1400)] }));
    const text = contextFor(turns, 6000);
    expect(text.length).toBeLessThan(6000);
    expect(text).toContain('40. Request');
    expect(text).not.toContain('1. Request (answered by Claude Code): request 0\n');
  });
});

describe('a title', () => {
  it('is the first line of the first request, cut at a word', () => {
    expect(titleFrom('a hook for test drives\nwith an e-mail')).toBe('a hook for test drives');
    const long = titleFrom('a hook that sends an e-mail to the dealer every time a new test drive is booked online');
    expect(long.endsWith('…')).toBe(true);
    expect(long.length).toBeLessThanOrEqual(61);
  });
});

describe('conversations brought in from a CLI (D127)', () => {
  it('tells the CLIs those turns were done outside Sinopis, never that they failed', () => {
    const text = contextFor([turn({ outcome: 'imported', files: [{ path: 'src/a.ts', kind: 'changed' }] })]);
    expect(text).toContain('done outside Sinopis');
    expect(text).not.toContain('failed');
  });

  it('keeps one file per session, and lists which CLI it came from', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-conv-import-'));
    try {
      const convs = createConversations(home);
      const c = asConversation({ cli: 'codex', id: 's1', title: 'From Codex', at: '2026-12-01T00:00:00.000Z' }, [
        turn({ cli: 'codex', outcome: 'imported' }),
      ]);
      convs.importConversation('p1', c);
      convs.importConversation('p1', c);
      expect(convs.has('p1', c.id)).toBe(true);
      expect(convs.list('p1')).toEqual([expect.objectContaining({ id: c.id, imported: 'codex', turns: 1 })]);
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
});

describe('folders and pins (D132)', () => {
  const TOKEN = crypto.randomBytes(16).toString('hex');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-folders-'));
  let server: Server;
  let base = '';
  let a = '';
  let b = '';
  const api = async (p: string, method = 'GET', body?: unknown) => {
    const r = await fetch(base + p, {
      method,
      headers: { authorization: `Bearer ${TOKEN}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, body: await r.json() };
  };
  /** A project from scratch on a fresh folder: Sinopis's sidebar works the same for both kinds. */
  const scratch = async (name: string) => {
    const folder = path.join(dir, 'work', name);
    fs.mkdirSync(folder, { recursive: true });
    const r = await api('/api/projects/scratch', 'POST', { name, path: folder });
    expect(r.status).toBe(200);
    return r.body.id as string;
  };
  beforeAll(async () => {
    const home = createHome(path.join(dir, 'home'));
    home.update((d) => void (d.projectsDir = path.join(dir, 'new')));
    server = createPlatform({ home, token: TOKEN }).listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    base = `http://localhost:${(server.address() as AddressInfo).port}`;
    a = await scratch('Alpha');
    b = await scratch('Beta');
  });
  afterAll(async () => {
    await new Promise((r) => server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('makes, lists, renames and nests a project’s folders, beside its conversations', async () => {
    const docs = await api(`/api/projects/${a}/folders`, 'POST', { name: '  Docs ' });
    expect(docs).toMatchObject({ status: 200, body: { name: 'Docs', parent: null } });
    const api2 = await api(`/api/projects/${a}/folders`, 'POST', { name: 'API', parent: docs.body.id });
    expect(api2.body.parent).toBe(docs.body.id);
    expect((await api(`/api/projects/${a}/folders`)).body.map((f: any) => f.name)).toEqual(['API', 'Docs']);
    expect((await api(`/api/projects/${b}/folders`)).body).toEqual([]);
    const renamed = await api(`/api/projects/${a}/folders/${docs.body.id}`, 'PATCH', { name: 'Notes' });
    expect(renamed.body).toMatchObject({ id: docs.body.id, name: 'Notes' });
    // stored in the platform's home, beside the conversations, never in the project's folder
    expect(fs.existsSync(path.join(dir, 'home', 'conversations', a, 'folders.json'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'work', 'Alpha', 'folders.json'))).toBe(false);
  });

  it('refuses a bad name, a folder of another project, a loop and an unknown folder', async () => {
    expect(await api(`/api/projects/${a}/folders`, 'POST', { name: ' ' })).toMatchObject({
      status: 400,
      body: { error: 'folder_name' },
    });
    expect((await api(`/api/projects/${a}/folders`, 'POST', { name: 'x'.repeat(81) })).body.error).toBe('folder_name');
    expect((await api(`/api/projects/${a}/folders`, 'POST', { name: 'a\u0007b' })).body.error).toBe('folder_name');
    const other = (await api(`/api/projects/${b}/folders`, 'POST', { name: 'Other' })).body;
    expect(await api(`/api/projects/${a}/folders`, 'POST', { name: 'In', parent: other.id })).toMatchObject({
      status: 400,
      body: { error: 'folder_unknown' },
    });
    const top = (await api(`/api/projects/${a}/folders`, 'POST', { name: 'Top' })).body;
    const sub = (await api(`/api/projects/${a}/folders`, 'POST', { name: 'Sub', parent: top.id })).body;
    expect(await api(`/api/projects/${a}/folders/${top.id}`, 'PATCH', { parent: sub.id })).toMatchObject({
      status: 400,
      body: { error: 'folder_cycle' },
    });
    expect((await api(`/api/projects/${a}/folders/${top.id}`, 'PATCH', { parent: top.id })).body.error).toBe(
      'folder_cycle',
    );
    // a folder moves within its project, never into another
    expect(await api(`/api/projects/${a}/folders/${sub.id}`, 'PATCH', { project: b, parent: null })).toMatchObject({
      status: 400,
      body: { error: 'move_other_project' },
    });
    expect((await api(`/api/projects/${a}/folders/${sub.id}`, 'PATCH', { project: a, parent: null })).body.parent).toBe(
      null,
    );
    expect((await api(`/api/projects/${a}/folders/000000000000`, 'PATCH', { name: 'X' })).status).toBe(404);
    expect((await api(`/api/projects/${a}/folders/${top.id}`, 'PATCH', {})).body.error).toBe('conversation_patch');
  });

  it('files and pins a conversation within its project, and returns where each is', async () => {
    const f = (await api(`/api/projects/${a}/folders`, 'POST', { name: 'Filed' })).body;
    const c = (await api(`/api/projects/${a}/conversations`, 'POST', { title: 'A chat' })).body;
    const before = c.updatedAt;
    const moved = await api(`/api/projects/${a}/conversations/${c.id}`, 'PATCH', { project: a, folder: f.id });
    expect(moved).toMatchObject({ status: 200, body: { folder: f.id, title: 'A chat' } });
    // filing and pinning are not changes to the conversation: its date and place stay
    expect(moved.body.updatedAt).toBe(before);
    await api(`/api/projects/${a}/conversations/${c.id}`, 'PATCH', { pinned: true });
    const listed = (await api(`/api/projects/${a}/conversations`)).body.find((x: any) => x.id === c.id);
    expect(listed).toMatchObject({ folder: f.id, pinned: true, running: false, review: false });
    // a new conversation is at the root, unpinned
    const fresh = (await api(`/api/projects/${a}/conversations`, 'POST', {})).body;
    expect((await api(`/api/projects/${a}/conversations`)).body.find((x: any) => x.id === fresh.id)).toMatchObject({
      folder: null,
      pinned: false,
    });
    // back to the root, unpinned, and renamed in one request
    const back = await api(`/api/projects/${a}/conversations/${c.id}`, 'PATCH', {
      folder: null,
      pinned: false,
      title: 'Renamed',
    });
    expect(back.body).toMatchObject({ folder: null, pinned: false, title: 'Renamed' });
    // the title alone, as before (D105)
    expect((await api(`/api/projects/${a}/conversations/${c.id}`, 'PATCH', { title: 'Again' })).body.title).toBe(
      'Again',
    );
  });

  it('refuses a move into another project, a folder of another project, and bad values, changing nothing', async () => {
    const theirs = (await api(`/api/projects/${b}/folders`, 'POST', { name: 'Theirs' })).body;
    const c = (await api(`/api/projects/${a}/conversations`, 'POST', { title: 'Stays' })).body;
    const url = `/api/projects/${a}/conversations/${c.id}`;
    expect(await api(url, 'PATCH', { project: b, folder: null })).toMatchObject({
      status: 400,
      body: { error: 'move_other_project' },
    });
    expect(await api(url, 'PATCH', { folder: theirs.id })).toMatchObject({
      status: 400,
      body: { error: 'folder_unknown' },
    });
    expect((await api(url, 'PATCH', { pinned: 'yes' })).body.error).toBe('conversation_patch');
    // a refused title leaves the rest as it was
    expect((await api(url, 'PATCH', { pinned: true, title: ' ' })).body.error).toBe('conversation_title');
    expect((await api(url, 'PATCH', {})).body.error).toBe('conversation_title');
    expect((await api(url)).body).toMatchObject({ title: 'Stays' });
    const listed = (await api(`/api/projects/${a}/conversations`)).body.find((x: any) => x.id === c.id);
    expect(listed).toMatchObject({ folder: null, pinned: false });
  });

  it('deletes a folder only once it is empty', async () => {
    const f = (await api(`/api/projects/${a}/folders`, 'POST', { name: 'Busy' })).body;
    const inner = (await api(`/api/projects/${a}/folders`, 'POST', { name: 'Inner', parent: f.id })).body;
    const c = (await api(`/api/projects/${a}/conversations`, 'POST', { title: 'Inside' })).body;
    await api(`/api/projects/${a}/conversations/${c.id}`, 'PATCH', { folder: inner.id });
    expect(await api(`/api/projects/${a}/folders/${f.id}`, 'DELETE')).toMatchObject({
      status: 409,
      body: { error: 'folder_not_empty' },
    });
    expect((await api(`/api/projects/${a}/folders/${inner.id}`, 'DELETE')).status).toBe(409);
    await api(`/api/projects/${a}/conversations/${c.id}`, 'DELETE');
    expect((await api(`/api/projects/${a}/folders/${inner.id}`, 'DELETE')).status).toBe(200);
    expect((await api(`/api/projects/${a}/folders/${f.id}`, 'DELETE')).status).toBe(200);
    expect((await api(`/api/projects/${a}/folders/${f.id}`, 'DELETE')).status).toBe(404);
    expect((await api(`/api/projects/${a}/folders`)).body.some((x: any) => x.id === f.id)).toBe(false);
  });

  it('does not take the folders file for a conversation', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-conv-folders-'));
    try {
      const convs = createConversations(home);
      convs.createFolder('p1', 'One');
      expect(convs.list('p1')).toEqual([]);
      const c = convs.create('p1', 'Two');
      expect(convs.list('p1')).toEqual([expect.objectContaining({ id: c.id, folder: null, pinned: false })]);
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
});

it('says when a pull request that is no longer watched needs the person (D207)', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-needs-'));
  const all = createConversations(home);
  const { id } = all.create('p', 'x');
  const needs = (did: string, why?: string, state = 'open') => {
    all.amend('p', id, (c) =>
      Object.assign(c, {
        ...{ pull: { number: 3, state } },
        watch: { number: 3, log: [{ at: '2026-12-28T10:00:00.000Z', did, why }] },
      }),
    );
    return all.list('p')[0]!.pullNeeds;
  };
  expect(needs('off', 'tries')).toBe('2026-12-28T10:00:00.000Z');
  expect(needs('off', 'wrote')).toBeUndefined();
  expect(needs('sent')).toBeUndefined();
  expect(needs('off', 'tries', 'merged')).toBeUndefined();
  needs('off', 'tries');
  // watched again
  all.amend('p', id, (c) => void Object.assign(c.watch!, { land: { by: 'you' } }));
  expect(all.list('p')[0]!.pullNeeds).toBeUndefined();
  needs('off', 'tries');
  // looked at since, in the conversation
  all.begin('p', id, { cli: 'claude', prompt: 'fix it', web: false });
  expect(all.list('p')[0]!.pullNeeds).toBeUndefined();
  fs.rmSync(home, { recursive: true, force: true });
});
