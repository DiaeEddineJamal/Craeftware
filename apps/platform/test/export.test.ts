/*
 * Exporting a project as three folders and bringing it back (DECISIONS.md D101, D108): what goes
 * where, the back office linked by a relative path, a zip any tool reads, the round trip, and the
 * reader refusing paths that would write outside its folder.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { exportedFiles, joinProject, splitProject, unzip, zip, ZipError, zipProject } from '../server/export.js';

const ADMIN = 'craeftware-admin-0.7.1.tgz';
let root: string;
beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-export-'));
  const put = (rel: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  put('package.json', `{"name":"acme","dependencies":{"@craeftware/admin":"file:core/vendor/${ADMIN}"}}`);
  put('package-lock.json', `{"packages":{"node_modules/@craeftware/admin":{"resolved":"file:core/vendor/${ADMIN}"}}}`);
  put('custom/hooks.ts', 'export default {};\n');
  put(
    'core/manifest.json',
    `{"stacks":{"frontend":"nextjs"},"files":{"core/vendor/${ADMIN}":"abc","core/server.ts":"def"}}`,
  );
  put('core/server.ts', '// core\n');
  put(`core/vendor/${ADMIN}`, 'the back office');
  put('core/vendor/craeftware-api-0.6.1.tgz', 'the api');
  put('.env', 'SECRET=1');
  put('.env.local', 'SECRET=2');
  put('.env.example', 'SECRET=');
  put('node_modules/x/index.js', 'x');
  put('dist/server.js', 'built');
  put('.git/HEAD', 'ref');
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const text = (entries: { name: string; data: Buffer }[]) =>
  Object.fromEntries(entries.map((e) => [e.name, e.data.toString('utf8')]));

describe('exporting a project', () => {
  it('takes what builds it, without secrets, dependencies, builds or git', () => {
    expect([...exportedFiles(root)].sort()).toEqual(
      [
        '.env.example',
        'core/manifest.json',
        'core/server.ts',
        'core/vendor/craeftware-api-0.6.1.tgz',
        `core/vendor/${ADMIN}`,
        'custom/hooks.ts',
        'package-lock.json',
        'package.json',
      ].sort(),
    );
  });

  it('puts each part in its own folder, the backend linked to the back office beside it', () => {
    const files = text(splitProject(root, 'acme'));
    expect(Object.keys(files).sort()).toEqual(
      [
        'acme/backend/.env.example',
        'acme/backend/README.md',
        'acme/backend/core/manifest.json',
        'acme/backend/core/server.ts',
        'acme/backend/core/vendor/craeftware-api-0.6.1.tgz',
        'acme/backend/custom/hooks.ts',
        'acme/backend/package-lock.json',
        'acme/backend/package.json',
        `acme/backoffice/${ADMIN}`,
        'acme/backoffice/README.md',
        'acme/frontend/README.md',
      ].sort(),
    );
    expect(files['acme/backend/package.json']).toContain(`file:../backoffice/${ADMIN}`);
    expect(files['acme/backend/package-lock.json']).toContain(`file:../backoffice/${ADMIN}`);
    expect(files['acme/backend/core/manifest.json']).toContain(`"../backoffice/${ADMIN}":"abc"`);
    expect(files[`acme/backoffice/${ADMIN}`]).toBe('the back office');
    expect(files['acme/frontend/README.md']).toContain('(nextjs)');
    // nothing of the back office or the front end is left in the backend
    expect(Object.keys(files).filter((f) => f.startsWith('acme/backend/') && f.includes('admin'))).toEqual([]);
  });

  it('writes a zip any tool can read back, and an export comes back as the project it was', () => {
    const back = joinProject(unzip(zipProject(root, 'acme')));
    expect(back.name).toBe('acme');
    const files = text(back.files);
    expect(Object.keys(files).sort()).toEqual([...exportedFiles(root)].sort());
    for (const rel of exportedFiles(root)) expect(files[rel]).toBe(fs.readFileSync(path.join(root, rel), 'utf8'));
  });

  it('takes a plain zip of a project too, with or without a folder around it', () => {
    const plain = [
      { name: 'core/manifest.json', data: Buffer.from('{}') },
      { name: 'custom/hooks.ts', data: Buffer.from('x') },
    ];
    expect(joinProject(unzip(zip(plain)))).toMatchObject({ name: null });
    const wrapped = joinProject(unzip(zip(plain.map((e) => ({ ...e, name: `shop/${e.name}` })))));
    expect(wrapped.name).toBe('shop');
    expect(wrapped.files.map((f) => f.name)).toEqual(['core/manifest.json', 'custom/hooks.ts']);
  });

  it('refuses what is not a zip, and paths that leave the folder', () => {
    expect(() => unzip(Buffer.from('hello'))).toThrow(ZipError);
    expect(() => unzip(zip([{ name: '../evil.txt', data: Buffer.from('x') }]))).toThrow('unsafe path');
    expect(() => unzip(zip([{ name: 'a/../../evil.txt', data: Buffer.from('x') }]))).toThrow('unsafe path');
    expect(() => unzip(zip([{ name: 'C:/evil.txt', data: Buffer.from('x') }]))).toThrow('unsafe path');
  });
});
