/*
 * Creating a client whose install hangs, through the server: the state survives leaving the page, Stop and Try
 * again work, the same name says what to do instead, and a damaged project does not take the list with it.
 */
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPlatform } from '../server/app.js';
import { createHome } from '../server/home.js';
import { closeAllInstalls } from '../server/installs.js';

const TOKEN = 'test-token-0123456789';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-install-route-'));
const clients = path.join(dir, 'clients');
let base: string;
let server: ReturnType<ReturnType<typeof createPlatform>['listen']>;

beforeAll(async () => {
  const home = createHome(path.join(dir, 'home'));
  home.update((d) => void (d.projectsDir = clients));
  server = createPlatform({
    home,
    token: TOKEN,
    libraryDir: path.join(dir, 'library'),
    npmInstall: `node "${path.resolve('apps/platform/test/fake-install/install.mjs')}"`,
  }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
}, 60_000);
afterAll(async () => {
  closeAllInstalls();
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const api = async (p: string, method = 'GET', body?: unknown): Promise<{ status: number; body: any }> => {
  const r = await fetch(base + p, {
    method,
    headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, body: await r.json() };
};
const until = async (id: string, state: string) => {
  for (;;) {
    const s = (await api(`/api/installs/${id}`)).body;
    if (s?.state === state) return s;
    await new Promise((r) => setTimeout(r, 100));
  }
};
const site = (name: string) => ({
  name,
  locales: ['fr'],
  defaultLocale: 'fr',
  modules: [],
  brand: { primary: '#2563eb' },
  privacy: { address: 'Rabat', email: 'privacy@example.test' },
});
const create = (name: string, install = true) => api('/api/projects/new', 'POST', { site: site(name), install });

describe('a client whose install hangs', () => {
  it('can be stopped, found again under its name, and tried again', async () => {
    const made = await create('Hung');
    const { id, folder } = made.body;
    expect(made.status).toBe(200);
    // known from the first moment, before the project is in the list
    expect(['creating', 'running']).toContain((await api(`/api/installs/${id}`)).body.state);
    expect((await create('Hung')).body).toMatchObject({ error: 'project_unfinished', id });
    await until(id, 'done');
    expect((await create('Hung')).body).toMatchObject({ error: 'project_same_name', id });

    fs.rmSync(path.join(folder, 'node_modules'), { recursive: true });
    fs.writeFileSync(path.join(folder, 'install-mode'), 'hang');
    expect((await api(`/api/projects/${id}/install`, 'POST')).body).toMatchObject({ state: 'running', name: 'hung' });
    const one = (await api('/api/projects')).body.find((p: any) => p.id === id);
    expect(one).toMatchObject({ found: true, install: 'running' });
    expect((await create('Hung')).body).toMatchObject({ error: 'project_unfinished', id });
    // another request joins it
    await api(`/api/projects/${id}/install`, 'POST');
    expect((await api(`/api/projects/${id}/install`, 'DELETE')).body).toEqual({ stopped: true });
    await until(id, 'stopped');
    expect((await api(`/api/projects/${id}`)).body.install).toBe('stopped');

    fs.writeFileSync(path.join(folder, 'install-mode'), 'ok');
    await api(`/api/projects/${id}/install`, 'POST');
    await until(id, 'done');
    expect(fs.existsSync(path.join(folder, 'core', 'manifest.json'))).toBe(true);
    expect((await api('/api/projects')).body.find((p: any) => p.id === id)).toMatchObject({
      installed: true,
      install: null,
    });
  }, 240_000);

  it('starts anew under the name of a project whose stopped install left a record', async () => {
    const { id, folder } = (await create('Again', false)).body;
    await until(id, 'done');
    fs.writeFileSync(path.join(folder, 'install-mode'), 'hang');
    await api(`/api/projects/${id}/install`, 'POST');
    await api(`/api/projects/${id}/install`, 'DELETE');
    await until(id, 'stopped');
    await api(`/api/projects/${id}`, 'DELETE');
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    expect((await create('Again', false)).status).toBe(200);
    await until(id, 'done');
    expect((await api(`/api/installs/${encodeURIComponent('../platform')}`)).body).toBeNull();
  }, 120_000);

  it('tells a project missing from the list from a folder with something else in it', async () => {
    const { id } = (await create('Unlisted', false)).body;
    await until(id, 'done');
    await api(`/api/projects/${id}`, 'DELETE');
    expect((await create('Unlisted', false)).body.error).toBe('project_not_listed');
    fs.mkdirSync(path.join(clients, 'other'), { recursive: true });
    fs.writeFileSync(path.join(clients, 'other', 'note.txt'), 'x');
    expect((await create('Other', false)).body.error).toBe('folder_exists');
    expect(fs.readFileSync(path.join(clients, 'other', 'note.txt'), 'utf8')).toBe('x');
  }, 120_000);
});

describe('the project list', () => {
  it('shows the others when one cannot be read', async () => {
    const good = (await create('Good', false)).body;
    const bad = (await create('Bad', false)).body;
    await until(good.id, 'done');
    await until(bad.id, 'done');
    fs.writeFileSync(path.join(bad.folder, 'package.json'), '{ broken');
    const list = await api('/api/projects');
    expect(list.status).toBe(200);
    expect(list.body.find((p: any) => p.id === good.id)).toMatchObject({ found: true, name: 'good' });
    expect(list.body.find((p: any) => p.id === bad.id)).toMatchObject({ found: false, name: 'bad' });
  }, 120_000);
});
