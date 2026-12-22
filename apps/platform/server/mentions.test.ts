/* Files named with @ (D156): what is offered, and what the AI gets. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { isSecretFile, matching, plainPaths } from './mentions.js';

it('offers the nearest names first', () => {
  const files = ['src/pages/home.tsx', 'docs/home-page.md', 'home.ts', 'homes/list.ts', 'src/other.ts'];
  expect(matching(files, 'home')).toEqual(['home.ts', 'docs/home-page.md', 'src/pages/home.tsx', 'homes/list.ts']);
  expect(matching(files, 'pages/ho')).toEqual(['src/pages/home.tsx']);
  expect(matching(files, '')).toEqual([]);
});

it('knows the files that hold secrets', () => {
  for (const f of ['.env', 'api/.env.local', 'server.pem', '.npmrc', 'id_ed25519', 'credentials.json', 'secrets.yaml'])
    expect(isSecretFile(f), f).toBe(true);
  for (const f of ['.env.example', 'src/keyboard.ts', 'secretary.md', 'src/env.ts'])
    expect(isSecretFile(f), f).toBe(false);
});

it('sends a path, never an @ the CLI would read the file for', () => {
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-paths-'));
  fs.mkdirSync(path.join(copy, 'src'));
  for (const f of ['src/a.ts', 'my notes.md']) fs.writeFileSync(path.join(copy, f), '');
  expect(plainPaths('Fix @src/a.ts, then @"my notes.md".', copy)).toBe('Fix `src/a.ts`, then `my notes.md`.');
  const same = 'Ask @Claude about me@src/a.ts, @src/none.ts and @../outside';
  expect(plainPaths(same, copy)).toBe(same);
  fs.rmSync(copy, { recursive: true });
});
