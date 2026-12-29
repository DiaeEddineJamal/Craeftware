/*
 * Fake `claude` and `codex` commands in a temporary folder, and an environment whose PATH has them,
 * node and the system's tools, and nothing else: a test can't reach a real CLI (DECISIONS.md D69).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** @param {string[]} [only] the fake CLIs to provide (both by default) */
export function fakeAiEnv(only = ['claude', 'codex']) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-fake-ai-'));
  for (const f of ['review.mjs', 'chat.mjs', 'codex-live.mjs']) fs.copyFileSync(path.join(here, f), path.join(bin, f));
  for (const name of only) {
    fs.copyFileSync(path.join(here, `${name}.mjs`), path.join(bin, `${name}.mjs`));
    if (process.platform === 'win32')
      fs.writeFileSync(path.join(bin, `${name}.cmd`), `@echo off\r\nnode "%~dp0${name}.mjs" %*\r\n`);
    else {
      fs.writeFileSync(path.join(bin, name), `#!/bin/sh\nexec node "$(dirname "$0")/${name}.mjs" "$@"\n`);
      fs.chmodSync(path.join(bin, name), 0o755);
    }
  }
  const system =
    process.platform === 'win32'
      ? [path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')]
      : ['/usr/bin', '/bin'];
  const PATH = [bin, path.dirname(process.execPath), ...system].join(path.delimiter);
  const env = { ...process.env, PATH, CRAEFTWARE_KEEP_AWAKE: 'off' };
  if (process.platform === 'win32') env.Path = PATH;
  return { bin, env };
}
