/*
 * The platform's D108 additions: a logo dropped in the wizard lands in the project's custom/assets and
 * the site points at /assets; a project's .zip (Craeftware's three-folder export) comes back as one
 * project in the projects folder; a project's activity comes from its git history.
 */
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { create } from '@craeftware/cli';
import { daysOf } from '../server/activity.js';
import { createPlatform } from '../server/app.js';
import { zipProject } from '../server/export.js';
import { createHome } from '../server/home.js';

const TOKEN = 'test-token-0123456789';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-d108-'));
let base: string;
let server: ReturnType<ReturnType<typeof createPlatform>['listen']>;
const projects = path.join(dir, 'new-clients');

const api = (p: string, init: RequestInit = {}) =>
  fetch(base + p, { ...init, headers: { authorization: `Bearer ${TOKEN}`, ...(init.headers as object) } });
/** A job's last event, once it ended. */
const follow = async (job: string) => {
  const text = await (await api(`/api/jobs/${job}/events`)).text();
  return JSON.parse(
    text
      .trim()
      .split('\n\n')
      .at(-1)!
      .replace(/^data: /, ''),
  );
};

beforeAll(async () => {
  const home = createHome(path.join(dir, 'home'));
  home.update((d) => void (d.projectsDir = projects));
  server = createPlatform({ home, token: TOKEN, libraryDir: path.join(dir, 'library') }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
}, 60_000);
afterAll(async () => {
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);
const site = (name: string) => ({
  name,
  locales: ['fr', 'en', 'ar'],
  defaultLocale: 'fr',
  modules: ['news'],
  brand: { primary: '#2563eb' },
  privacy: { address: '1 rue de Fès, Rabat', email: 'privacy@example.test' },
});

describe('the wizard’s logo', () => {
  it('is saved in custom/assets and the site points at /assets', async () => {
    const r = await api('/api/projects/new', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        site: site('Logo Garage'),
        install: false,
        logoFile: { name: 'My logo.PNG', data: PNG.toString('base64') },
      }),
    });
    expect(r.status).toBe(200);
    const end = await follow((await r.json()).job);
    expect(end.type).toBe('done');
    const root = end.result.path as string;
    expect(fs.readFileSync(path.join(root, 'custom', 'assets', 'logo.png'))).toEqual(PNG);
    expect(fs.readFileSync(path.join(root, 'custom', 'site', 'index.ts'), 'utf8')).toContain(
      "logo: '/assets/logo.png'",
    );
  }, 120_000);

  it('refuses at its field one that is not a picture, or that carries code, before making anything', async () => {
    const refused = async (name: string, content: string) => {
      const r = await api('/api/projects/new', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          site: site('Bad Logo'),
          install: false,
          logoFile: { name, data: Buffer.from(content).toString('base64') },
        }),
      });
      const body = await r.json();
      return [r.status, body.error, ...body.fields.map((f: any) => `${f.path}: ${f.code}`)];
    };
    expect(await refused('logo.html', '<script>')).toEqual([400, 'site_invalid', 'logo: file_type']);
    expect(await refused('logo.png', '<script>')).toEqual([400, 'site_invalid', 'logo: file_content']);
    expect(await refused('logo.svg', '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>')).toEqual([
      400,
      'site_invalid',
      'logo: svg_unsafe',
    ]);
    expect(fs.existsSync(path.join(projects, 'bad-logo'))).toBe(false);
  });
});

describe('adding a project from a .zip', () => {
  it('joins an export’s three folders back into one project, then lists it', async () => {
    const made = (await create(path.join(dir, 'made', 'shop'), { from: 'starter', git: false })).root;
    const body = new Uint8Array(zipProject(made, 'shop'));
    const r = await api('/api/projects/upload?name=shop.zip&install=0', {
      method: 'POST',
      headers: { 'content-type': 'application/zip' },
      body,
    });
    expect(r.status).toBe(200);
    const end = await follow((await r.json()).job);
    expect(end.type).toBe('done');
    const root = path.join(projects, 'shop');
    expect(fs.readdirSync(path.join(root, 'core', 'vendor')).some((f) => f.startsWith('craeftware-admin-'))).toBe(true);
    expect(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).not.toContain('../backoffice');
    expect(fs.existsSync(path.join(root, 'backend'))).toBe(false);
    const list = (await (await api('/api/projects')).json()) as { path: string }[];
    expect(list.map((p) => p.path)).toContain(root);
    // the same name again: the folder is taken
    const again = await api('/api/projects/upload?name=shop.zip&install=0', { method: 'POST', body });
    expect(again.status).toBe(400);
  }, 120_000);

  it('takes a zip of any other project for Sinopis, nothing moved or installed (D178)', async () => {
    const { zip } = await import('../server/export.js');
    const names = ['backend/main.py', 'frontend/index.html', 'notes.md'];
    const r = await api('/api/projects/upload?name=Mine.zip', {
      method: 'POST',
      body: new Uint8Array(zip(names.map((n) => ({ name: `my-shop/${n}`, data: Buffer.from(n) })))),
    });
    const end = await follow((await r.json()).job);
    expect(end).toMatchObject({ type: 'done', result: { kind: 'scratch' } });
    for (const n of names) expect(fs.readFileSync(path.join(projects, 'my-shop', n), 'utf8')).toBe(n);
    const list = (await (await api('/api/projects')).json()) as { name: string; kind: string }[];
    expect(list.find((p) => p.name === 'my-shop')?.kind).toBe('scratch');
  });

  it('refuses what is not a zip, or an empty one', async () => {
    const notZip = await api('/api/projects/upload', { method: 'POST', body: new Uint8Array(Buffer.from('hello')) });
    expect((await notZip.json()).error).toBe('upload_not_zip');
    const { zip } = await import('../server/export.js');
    const other = await api('/api/projects/upload', {
      method: 'POST',
      body: new Uint8Array(zip([])),
    });
    expect((await other.json()).error).toMatch(/^upload_(empty|not_zip)$/);
  });
});

describe('a project’s activity', () => {
  it('lays a year of commits out in weeks, the busiest day at level 4', () => {
    const today = new Date(2026, 11, 19);
    const days = daysOf(['2026-12-19', '2026-12-19', '2026-12-18'], today);
    expect(new Date(`${days[0]!.date}T00:00:00`).getDay()).toBe(0);
    expect(days.at(-1)).toEqual({ date: '2026-12-19', count: 2, level: 4 });
    expect(days.at(-2)).toEqual({ date: '2026-12-18', count: 1, level: 2 });
    expect(days.length % 7 === 0 || days.length > 364).toBe(true);
  });
});
