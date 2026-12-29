/*
 * Side chats (DECISIONS.md D203) with the fake CLIs: Claude goes on from a copy of the conversation's session, which
 * is not touched; Codex is told what was said; both only read, and nothing of it reaches the conversation.
 */
import fs from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createPlatform } from '../server/app.js';
import { createHome } from '../server/home.js';
import { removeFolder, until } from './crash/start.js';
// @ts-expect-error: a plain .mjs helper, shared with the e2e platform
import { fakeAiEnv } from './fake-cli/bin.mjs';

const TOKEN = 'side-token';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-side-'));
vi.setConfig({ testTimeout: 60_000 });
let server: Server;
let base: string;
let at: string;
const api = async (p: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') => {
  const r = await fetch(`${base}/api${p}`, {
    method,
    headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, body: (await r.json()) as any };
};
/** A side question, to its end: what was said, or why it failed. */
const ask = async (side: string, question: string, more: object) => {
  const { body } = await api(`${at}/side/${side}`, { question, ...more });
  const events = await fetch(`${base}/api/jobs/${body.job}/events`, { headers: { authorization: `Bearer ${TOKEN}` } });
  const all = (await events.text())
    .split('\n\n')
    .flatMap((x) => (x.startsWith('data: ') ? [JSON.parse(x.slice(6))] : []));
  const said = all
    .filter((e) => e.type === 'line' && e.text.startsWith('said '))
    .map((e) => JSON.parse(e.text.slice(5)));
  return { said: said.join('\n'), end: all.at(-1) };
};

beforeAll(async () => {
  const folder = path.join(dir, 'site');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'README.md'), '# Site\n');
  server = createPlatform({
    home: createHome(path.join(dir, 'home')),
    token: TOKEN,
    aiEnv: { ...fakeAiEnv().env, CODEX_HOME: path.join(dir, 'codex') },
  }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
  at = `/projects/${(await api('/projects/scratch', { name: 'Site', path: folder })).body.id}`;
}, 60_000);
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await removeFolder(dir);
});

it('knows the conversation, only reads, and leaves it as it was', async () => {
  const cid = (await api(`${at}/conversations`, {})).body.id;
  await api(`${at}/conversations/${cid}/turns`, { cli: 'claude', prompt: 'add something' });
  const read = async () => (await api(`${at}/conversations/${cid}`)).body;
  const before = await until(read, (c) => c.turns[0]?.outcome === 'pending', 'the first turn ended');
  const side = 'aaaaaaaaaaaa';
  const first = await ask(side, 'What did you add?', { cli: 'claude', conversation: cid });
  expect(first.end.type).toBe('done');
  // from a copy of its session, with none of the tools that write or run
  expect(first.said).toMatch(/^Beside: What did you add\? \(1 known, Read,Glob,Grep/);
  // it goes on in its own session from then on: only the question is sent
  expect((await ask(side, 'And why?', { cli: 'claude', conversation: cid })).said).toMatch(
    /^Beside: And why\? \(1 known/,
  );
  // the other AI is told what was said, in the conversation and beside it
  const other = await ask(side, 'Do you agree?', { cli: 'codex', conversation: cid });
  expect(other.end.type).toBe('done');
  const after = await read();
  expect(after.turns).toEqual(before.turns);
  expect(after.review.changes).toEqual(before.review.changes);
  expect((await api('/working')).body).toEqual({ ais: 0 });
  // the other AI's answer is told to Claude in the same tab, and so is what became of the changes since
  await api(`${at}/conversations/${cid}/discard`, {});
  expect((await api(`${at}/side/${side}`, undefined, 'DELETE')).status).toBe(200);
});

it('answers about the project with no conversation, and refuses what is no question', async () => {
  expect((await ask('bbbbbbbbbbbb', 'What is here?', { cli: 'claude' })).said).toContain('(told, Read,Glob,Grep');
  expect((await api(`${at}/side/bbbbbbbbbbbb`, { question: ' ', cli: 'claude' })).status).toBe(400);
  expect((await api(`${at}/side/not-an-id`, { question: 'x', cli: 'claude' })).status).toBe(404);
});
