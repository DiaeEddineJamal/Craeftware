/* A file replaced while another program reads it (D157), as two platforms on one home folder do. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { replaceFile } from './replace.js';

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
