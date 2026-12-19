import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { exportedFiles, zipProject } from '../server/export.js';

let root: string;
beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-export-'));
  const put = (rel: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  put('package.json', '{"name":"acme"}');
  put('custom/hooks.ts', 'export default {};\n');
  put('core/manifest.json', '{}');
  put('.env', 'SECRET=1');
  put('.env.local', 'SECRET=2');
  put('.env.example', 'SECRET=');
  put('node_modules/x/index.js', 'x');
  put('dist/server.js', 'built');
  put('.git/HEAD', 'ref');
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

/** Reads back a zip's entries: name and inflated text. */
function unzip(buf: Buffer) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const out: Record<string, string> = {};
  for (let i = 0; i < count; i++) {
    const nameLen = buf.readUInt16LE(at + 28);
    const local = buf.readUInt32LE(at + 42);
    const size = buf.readUInt32LE(at + 20);
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString('utf8');
    const start = local + 30 + buf.readUInt16LE(local + 26);
    out[name] = zlib.inflateRawSync(buf.subarray(start, start + size)).toString('utf8');
    at += 46 + nameLen;
  }
  return out;
}

describe('exporting a project', () => {
  it('takes what builds it, without secrets, dependencies, builds or git', () => {
    expect(exportedFiles(root)).toEqual(['.env.example', 'core/manifest.json', 'custom/hooks.ts', 'package.json']);
  });

  it('writes a zip any tool can read back, under the project folder', () => {
    const files = unzip(zipProject(root, 'acme'));
    expect(Object.keys(files).sort()).toEqual([
      'acme/.env.example',
      'acme/core/manifest.json',
      'acme/custom/hooks.ts',
      'acme/package.json',
    ]);
    expect(files['acme/custom/hooks.ts']).toBe('export default {};\n');
  });
});
