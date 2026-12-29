/*
 * The functions the platform's Brand screen is built on: what is in effect and why, checks, writing
 * custom/brand.json and custom/assets, and nothing outside them.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BrandError, checkBrand, readBrand, readBrandAsset, saveBrandAsset, writeBrand } from '../src/index.js';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0]);
const SITE = {
  name: 'Acmé',
  brand: { name: 'Acmé', colors: { primary: '#0f766e' }, font: 'Inter' },
  collections: [{ name: 'news', label: { fr: 'Actualités' } }],
  settings: [{ key: 'site', label: { fr: 'Site' } }],
};
let dir: string;
let root: string;
const at = (...p: string[]) => path.join(root, ...p);
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-cli-brand-'));
  root = path.join(dir, 'client');
  fs.mkdirSync(at('custom', 'site'), { recursive: true });
  fs.writeFileSync(at('custom', 'site', 'index.ts'), '// the client’s own');
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const problemsOf = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    if (e instanceof BrandError) return e.problems.map((p) => `${p.path}: ${p.code}`);
    throw e;
  }
  return [];
};
/** Every file of the test folder and its content, to see that nothing else moved. */
const everything = () =>
  Object.fromEntries(
    (fs.readdirSync(dir, { recursive: true }) as string[])
      .filter((f) => fs.statSync(path.join(dir, f)).isFile())
      .map((f) => [f, fs.readFileSync(path.join(dir, f), 'base64')]),
  );

describe('a project’s identity', () => {
  it('reads an older project, without the file', () => {
    const s = readBrand(root, SITE);
    expect(s).toMatchObject({ file: null, problems: [], version: 'none', brand: { name: 'Acmé', font: 'Inter' } });
    expect(s.origins).toMatchObject({ 'colors.primary': 'site', logo: 'default', radius: 'default' });
    expect(s.menu.map((m) => m.key)).toContain('collection:news');
  });

  it('writes the file, saves a logo, and says where each value comes from', () => {
    const { address } = saveBrandAsset(root, 'logo', { name: '../../My logo.PNG', bytes: PNG });
    expect(address).toMatch(/^\/assets\/logo-[0-9a-f]{10}\.png$/);
    const s = writeBrand(root, { logo: address, colors: { primary: '#FACC15' }, font: 'Cairo' }, SITE);
    expect(s.brand).toMatchObject({ name: 'Acmé', logo: address, colors: { primary: '#facc15' }, font: 'cairo' });
    expect(s.origins).toMatchObject({ name: 'site', logo: 'file', 'colors.primary': 'file', font: 'file' });
    expect(JSON.parse(fs.readFileSync(at('custom', 'brand.json'), 'utf8'))).toEqual(s.file);
    expect(readBrandAsset(root, address)).toMatchObject({ contentType: 'image/png' });
    expect(Object.keys(everything()).filter((f) => f.endsWith('.tmp'))).toEqual([]);
    expect(fs.readFileSync(at('custom', 'site', 'index.ts'), 'utf8')).toBe('// the client’s own');
    // the site definition's value again
    expect(writeBrand(root, {}, SITE).origins['colors.primary']).toBe('site');
  });

  it('refuses what is wrong, with a problem per field, and writes nothing', () => {
    const before = everything();
    expect(
      problemsOf(() =>
        writeBrand(
          root,
          { logo: 'https://x.test/l.svg', favicon: '/assets/none.png', radius: 99, menu: [{ key: 'nope' }] },
          SITE,
        ),
      ),
    ).toEqual(['logo: remote_file', 'radius: radius', 'menu.0: menu_key', 'favicon: file_missing']);
    expect(everything()).toEqual(before);
  });

  it('does not overwrite someone else’s change', () => {
    const { version } = readBrand(root, SITE);
    writeBrand(root, { radius: 1 }, SITE, { version });
    expect(problemsOf(() => writeBrand(root, { radius: 2 }, SITE, { version }))).toEqual([': changed_since']);
    expect(readBrand(root, SITE).brand.radius).toBe(1);
    // said before anything else that is wrong: what this one lacks may be in the other version
    expect(problemsOf(() => writeBrand(root, { logo: '/assets/none.png' }, SITE, { version }))).toEqual([
      ': changed_since',
    ]);
  });

  it.runIf(process.platform === 'win32')(
    'waits while another program holds the file, then saves',
    async () => {
      writeBrand(root, { radius: 1 }, SITE);
      const script = `$f=[IO.File]::Open('${at('custom', 'brand.json')}','Open','Read','Read');[Console]::Out.WriteLine('held');Start-Sleep -Milliseconds 500;$f.Close()`;
      const held = spawn('powershell', ['-NoProfile', '-Command', script], { windowsHide: true });
      const closed = new Promise((r) => held.once('close', r));
      await new Promise((r) => held.stdout.once('data', r));
      expect(writeBrand(root, { radius: 2 }, SITE).brand.radius).toBe(2);
      await closed;
      expect(fs.readdirSync(at('custom')).filter((f) => f.endsWith('.tmp'))).toEqual([]);
    },
    30_000,
  );

  it('reads a broken file without failing, and can replace it', () => {
    fs.writeFileSync(at('custom', 'brand.json'), '{ nope');
    const s = readBrand(root, SITE);
    expect(s.problems.map((p) => p.code)).toEqual(['not_json']);
    expect(s.brand.name).toBe('Acmé');
    expect(writeBrand(root, { radius: 3 }, SITE, { version: s.version }).problems).toEqual([]);
  });
});

describe('attacks', () => {
  it('no name or address leaves custom/assets', () => {
    const before = Object.keys(everything());
    for (const name of [
      '../../../evil.png',
      'C:\\Windows\\evil.png',
      '/etc/evil.png',
      'a\0b.png',
      'CON.png',
      '..png',
    ]) {
      const { address } = saveBrandAsset(root, 'favicon', { name, bytes: PNG });
      expect(address).toMatch(/^\/assets\/favicon-[0-9a-f]{10}\.png$/);
    }
    expect(Object.keys(everything()).filter((f) => !before.includes(f))).toHaveLength(1);
    fs.writeFileSync(path.join(dir, 'secret.png'), PNG);
    for (const a of [
      '/assets/../../secret.png',
      '/assets/..%2f..%2fsecret.png',
      '../secret.png',
      '/assets/',
      '/assets/.',
    ])
      expect(readBrandAsset(root, a), a).toBeNull();
    expect(checkBrand(root, { logo: '/assets/../../secret.png' })[0]!.code).toBe('file');
  });

  it('refuses files that are not what they say, or that carry code', () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>');
    expect(problemsOf(() => saveBrandAsset(root, 'logo', { name: 'l.svg', bytes: svg }))).toEqual(['logo: svg_unsafe']);
    expect(problemsOf(() => saveBrandAsset(root, 'logo', { name: 'l.png', bytes: svg }))).toEqual([
      'logo: file_content',
    ]);
    expect(problemsOf(() => saveBrandAsset(root, 'font', { name: 'f.ttf', bytes: PNG }))).toEqual(['font: file_type']);
    expect(
      problemsOf(() => saveBrandAsset(root, 'favicon', { name: 'f.png', bytes: new Uint8Array(300_000) })),
    ).toEqual(['favicon: file_too_big']);
    expect(fs.existsSync(at('custom', 'assets'))).toBe(false);
    // a file put there by hand is judged by its size before it is read
    fs.mkdirSync(at('custom', 'assets'));
    fs.writeFileSync(at('custom', 'assets', 'film.png'), '');
    fs.truncateSync(at('custom', 'assets', 'film.png'), 50 * 1024 * 1024);
    expect(checkBrand(root, { logo: '/assets/film.png' })[0]!.code).toBe('file_too_big');
    expect(readBrandAsset(root, '/assets/film.png')).toBeNull();
  });

  it('does not follow a folder or a file that leads outside the project', () => {
    const outside = path.join(dir, 'outside');
    fs.mkdirSync(outside);
    // a junction needs no special right on Windows
    fs.symlinkSync(outside, at('custom', 'assets'), 'junction');
    expect(problemsOf(() => saveBrandAsset(root, 'logo', { name: 'l.png', bytes: PNG }))).toEqual([': file_outside']);
    expect(fs.readdirSync(outside)).toEqual([]);
    fs.renameSync(at('custom'), at('custom-real'));
    fs.symlinkSync(outside, at('custom'), 'junction');
    expect(problemsOf(() => writeBrand(root, { radius: 1 }, SITE))).toEqual([': file_outside']);
    expect(fs.readdirSync(outside)).toEqual([]);
  });
});
