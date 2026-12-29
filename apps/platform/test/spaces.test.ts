/* Spaces (D213): a client's chats together, with their instructions, files, memory and look, and nothing of them elsewhere. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { create } from '@craeftware/cli';
import { CHATS } from '../server/chats.js';
import { removeFolder } from './crash/start.js';
import { serve } from './serve.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-spaces-'));
let open: Awaited<ReturnType<typeof serve>>;
let shop: string;
beforeAll(async () => {
  open = await serve(dir);
  const { root } = await create(path.join(dir, 'client'), { from: 'starter', git: false });
  fs.mkdirSync(path.join(root, 'custom', 'assets'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'custom', 'brand.json'),
    JSON.stringify({ name: 'Zellige', colors: { primary: '#0f766e' }, font: 'inter' }),
  );
  const added = await open.api('/projects', { path: root });
  shop = added.body.id;
}, 180_000);
afterAll(async () => {
  await open.close();
  await removeFolder(dir);
}, 60_000);

/** What the last request to the pretend AI held. */
const given = () => {
  const folder = path.join(open.bin, 'sessions');
  const all = fs.readdirSync(folder).map((f) => path.join(folder, f));
  const last = all.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0]!;
  return JSON.parse(fs.readFileSync(last, 'utf8')).messages.at(-1) as string;
};
const chat = async (more: object = {}) => {
  const { id } = (await open.api(`/projects/${CHATS}/conversations`, more)).body;
  const at = `/projects/${CHATS}/conversations/${id}`;
  return {
    id: id as string,
    read: async () => (await open.api(at)).body,
    ask: async (prompt: string) => {
      const r = await open.api(`${at}/turns`, { cli: 'claude', prompt });
      return open.app.jobs.wait(r.body.job);
    },
  };
};

it('shares with its chats what is put there, and only with them', async () => {
  const made = await open.api('/chats/spaces', { name: '  Zellige  shop ', project: shop });
  expect(made.body).toMatchObject({ name: 'Zellige shop', look: { project: shop, accent: '#0f766e' }, chats: 0 });
  const at = `/chats/spaces/${made.body.id}`;
  const up = await fetch(`${open.base}/projects/${CHATS}/atelier/uploads?name=prices.txt`, {
    method: 'POST',
    headers: { authorization: `Bearer ${open.token}`, 'content-type': 'application/octet-stream' },
    body: 'Tile: 12 dirhams',
  }).then((r) => r.json() as Promise<any>);
  const file = { upload: up.upload, name: 'prices.txt', size: 16 };
  await open.api(at, { instructions: 'Prices in dirhams.', files: [file] }, 'PATCH');
  await open.api(`${at}/memory`, { topic: 'client', text: 'Closed on Fridays' });
  const inside = await chat({ space: made.body.id });
  await inside.ask('hello');
  for (const x of ['Prices in dirhams.', 'Closed on Fridays', 'prices.txt', 'main colour #0f766e'])
    expect([x, given().includes(x)]).toEqual([x, true]);
  expect((await inside.read()).look).toMatchObject({ name: 'Zellige' });
  // said once: a session that goes on is not told again
  await inside.ask('and now');
  expect(given()).not.toContain('Closed on Fridays');
  // what its AI learns there stays there
  await inside.ask('reply <<Noted.\nMEMORY: [client] The owner is called Salma>>');
  const [space] = (await open.api('/chats/spaces')).body;
  expect(space.notes.map((n: any) => n.text)).toContain('The owner is called Salma');
  expect((await open.api('/chats/memory')).body.notes).toEqual([]);
  const outside = await chat();
  await outside.ask('hello');
  for (const x of ['dirhams', 'Closed on Fridays', 'prices.txt', '#0f766e']) expect(given()).not.toContain(x);
  // nor are its chats found from elsewhere
  await outside.ask('past Salma');
  expect((await outside.read()).turns.at(-1).said.join('\n')).not.toContain('owner is called Salma');
}, 180_000);

it('takes a chat in, lets it out, and leaves its chats when it goes', async () => {
  const { id } = (await open.api('/chats/spaces', { name: 'Other' })).body;
  const c = await chat();
  expect((await open.api(`/chats/${c.id}/space`, { space: 'nowhere' }, 'PUT')).status).toBe(404);
  await open.api(`/chats/${c.id}/space`, { space: id }, 'PUT');
  expect((await c.read()).space).toBe(id);
  await open.api(`/chats/spaces/${id}`, undefined, 'DELETE');
  expect((await c.read()).space).toBeUndefined();
  await c.ask('hello');
  expect((await c.read()).turns).toHaveLength(1);
  // a private one stays out
  const hidden = await chat({ private: true, space: id });
  expect((await open.api(`/chats/${hidden.id}/space`, { space: null }, 'PUT')).body.error).toBe('space_private');
  expect((await open.api('/chats/spaces', { name: ' ' })).body.error).toBe('space_name');
}, 120_000);

it('gives a chat of its own a look, and takes it back', async () => {
  const c = await chat({ look: shop });
  expect((await c.read()).look).toMatchObject({ project: shop, name: 'Zellige' });
  await c.ask('hello');
  expect(given()).toContain('main colour #0f766e');
  expect((await open.api(`/chats/${c.id}/look`, { project: null }, 'PUT')).status).toBe(200);
  expect((await c.read()).look).toBeUndefined();
}, 120_000);
