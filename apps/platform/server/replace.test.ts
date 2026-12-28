/* A file replaced while another program reads it (D157), as two platforms on one home folder do. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { createHome } from './home.js';
import { createMemory } from './memory.js';
import { readSaved, replaceFile } from './replace.js';

it('is replaced each time, and never read half-written', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-replace-'));
  const file = path.join(dir, 'record.json');
  replaceFile(file, '{"n":0}');
  const read = `const fs=require('fs');process.stdout.write('on');let bad=0;const end=Date.now()+2500;
    while(Date.now()<end)try{JSON.parse(fs.readFileSync(process.argv[1],'utf8'))}catch(e){if(e instanceof SyntaxError)bad++}finally{Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,1)}
    process.exit(bad?1:0)`;
  const reader = spawn(process.execPath, ['-e', read, file], { stdio: ['ignore', 'pipe', 'inherit'] });
  const ended = new Promise((r) => reader.on('exit', r));
  await new Promise((r) => reader.stdout.once('data', r));
  for (let n = 1; n <= 500; n++) replaceFile(file, JSON.stringify({ n }));
  expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ n: 500 });
  expect(await ended).toBe(0);
  fs.rmSync(dir, { recursive: true });
}, 30_000);

it('tells a file that is not there from one that cannot be read, and saves nothing over it (D202)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-read-'));
  expect(readSaved(path.join(dir, 'none.json'), ['empty'])).toEqual(['empty']);
  const memory = createMemory(dir);
  memory.add('p1', 'The client is called Zineb', 'you');
  const file = path.join(dir, 'atelier', 'p1', 'memory.json');
  // held by another program for longer than it is tried again
  const real = fs.readFileSync;
  const held = vi.spyOn(fs, 'readFileSync').mockImplementation(((f: any, o: any) => {
    if (f === file) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
    return real(f, o);
  }) as typeof fs.readFileSync);
  expect(() => memory.add('p1', 'Another note', 'you')).toThrow('busy');
  held.mockRestore();
  expect(memory.notes('p1').map((n) => n.text)).toEqual(['The client is called Zineb']);
  fs.rmSync(dir, { recursive: true });
});

it('goes back to the last good project list when the file is damaged, and keeps the damaged one (D202)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-damaged-'));
  const home = createHome(dir);
  home.update((d) => void d.projects.push({ path: 'C:/one' }));
  home.update((d) => void (d.setupDone = 'yes'));
  // what a power cut can leave
  fs.writeFileSync(path.join(dir, 'platform.json'), '\0\0\0\0');
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(home.read().projects).toEqual([{ path: 'C:/one' }]);
  expect(home.read().projects).toEqual([{ path: 'C:/one' }]);
  expect(fs.readdirSync(dir).some((f) => f.startsWith('platform.json.damaged-'))).toBe(true);
  quiet.mockRestore();
  fs.rmSync(dir, { recursive: true });
});
