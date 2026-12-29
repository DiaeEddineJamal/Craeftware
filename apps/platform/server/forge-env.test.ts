/*
 * The AI programs' environment (D136): only what they need by default, the whole one when asked; a
 * project's variables checked, kept in their own file and given back by name only.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { aiEnvironment, checkedName, createForgeVars, passes } from './forge-env.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-forge-env-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('the AI programs’ environment (D136)', () => {
  const platform = {
    PATH: '/bin',
    HOME: '/home/me',
    LANG: 'fr_FR.UTF-8',
    LC_ALL: 'fr_FR.UTF-8',
    HTTPS_PROXY: 'http://proxy:3128',
    no_proxy: 'localhost',
    NODE_EXTRA_CA_CERTS: '/certs.pem',
    CLAUDE_CONFIG_DIR: '/claude',
    CODEX_HOME: '/codex',
    DATABASE_URL: 'postgres://secret',
    ANTHROPIC_API_KEY: 'sk-ant',
    CRAEFTWARE_HOME: '/fk',
  };

  it('passes only what the CLIs need, unless the whole environment is asked for', () => {
    expect(Object.keys(aiEnvironment(platform)).sort()).toEqual(
      [
        'CLAUDE_CONFIG_DIR',
        'CODEX_HOME',
        'HOME',
        'HTTPS_PROXY',
        'LANG',
        'LC_ALL',
        'NODE_EXTRA_CA_CERTS',
        'PATH',
        'no_proxy',
      ].sort(),
    );
    expect(aiEnvironment(platform, true)).toEqual(platform);
    expect(passes('DATABASE_URL')).toBe(false);
  });

  it('compares names without case on Windows, as the system does', () => {
    expect(passes('Path')).toBe(process.platform === 'win32');
    expect(passes('SYSTEMROOT')).toBe(process.platform === 'win32');
    expect(passes('SystemRoot')).toBe(true);
  });

  it('refuses names Forge sets itself or that change how its tools behave', () => {
    expect(checkedName('STRIPE_KEY')).toBe('STRIPE_KEY');
    for (const n of [
      'PATH',
      'HOME',
      'USERPROFILE',
      'APPDATA',
      'CLAUDE_CONFIG_DIR',
      'CODEX_HOME',
      'FK_TOKEN',
      'GIT_DIR',
    ])
      expect(() => checkedName(n)).toThrow('forge_env_reserved');
    for (const n of ['lower', '1ABC', 'A B', '', 'A-B']) expect(() => checkedName(n)).toThrow('forge_env_name');
  });

  it('keeps a project’s variables in their own file, nothing written when one is refused', () => {
    const vars = createForgeVars(dir);
    expect(vars.put('p1', { B_KEY: 'b', A_KEY: 'a' })).toEqual(['A_KEY', 'B_KEY']);
    expect(vars.values('p1')).toEqual({ A_KEY: 'a', B_KEY: 'b' });
    expect(vars.names('p2')).toEqual([]);
    expect(() => vars.put('p1', { C_KEY: 'c', PATH: 'x' })).toThrow('forge_env_reserved');
    expect(vars.names('p1')).toEqual(['A_KEY', 'B_KEY']);
    if (process.platform !== 'win32') expect(fs.statSync(vars.file).mode & 0o777).toBe(0o600);
    expect(vars.put('p1', { A_KEY: null, B_KEY: null })).toEqual([]);
    expect(JSON.parse(fs.readFileSync(vars.file, 'utf8'))).toEqual({});
  });
});
