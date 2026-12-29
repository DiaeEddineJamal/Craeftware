/* The platform's data, kept from before the name Craeftware (D218). */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { homeIn } from './home.js';

it('takes over the data kept under the old name, once, and its old address still works', () => {
  const user = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-home-'));
  const [home, old] = [path.join(user, '.craeftware'), path.join(user, '.frescokit')];
  expect(homeIn(user)).toBe(home);
  fs.mkdirSync(old);
  fs.writeFileSync(path.join(old, 'platform.json'), '{"projects":[]}');
  expect(homeIn(user)).toBe(home);
  expect(fs.readFileSync(path.join(home, 'platform.json'), 'utf8')).toBe('{"projects":[]}');
  expect(fs.existsSync(path.join(old, 'platform.json'))).toBe(true);
  expect(homeIn(user)).toBe(home);
  fs.unlinkSync(old);
  // both there: the new one is the one in use, the old one is left alone
  fs.mkdirSync(old);
  expect(homeIn(user)).toBe(home);
  expect(fs.existsSync(old)).toBe(true);
  fs.rmSync(user, { recursive: true });
});
