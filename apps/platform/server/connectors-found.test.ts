/* The connectors found in Claude Code and Codex (D116): their lists read as the CLIs write them. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFoundConnectors, parseClaudeList, parseCodexConfig } from './connectors-found.js';

/** Signing in opens a console window, so only on Windows, where it is done that way. */
describe.runIf(process.platform === 'win32')('their sign-in (D174)', () => {
  let dir: string;
  const asked = () => fs.readFileSync(path.join(dir, 'asked.txt'), 'utf8').split(/\r?\n/).filter(Boolean);
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-found-'));
    // a Claude Code installed by npm, which knows one remote server of its own, one local and one of the account
    fs.writeFileSync(
      path.join(dir, 'claude.cmd'),
      [
        '@echo off',
        'if "%2"=="list" goto list',
        '>>"%~dp0asked.txt" echo %*',
        'if "%~3"=="broken" exit /b 1',
        'exit /b 0',
        ':list',
        'echo plugin:eng:slack: https://mcp.slack.com/mcp (HTTP) - Connected',
        'echo broken: https://broken.test/mcp (HTTP) - Connected',
        'echo blender: uvx blender-mcp - Connected',
        'echo claude.ai Vercel: https://mcp.vercel.com - Connected',
      ].join('\r\n'),
    );
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
  const found = () =>
    createFoundConnectors(
      { ...process.env, PATH: `${dir};${process.env.PATH}`, Path: undefined, CODEX_HOME: dir },
      async () => true,
    );

  it('ends and starts through the CLI’s own commands, another account being both', async () => {
    await found().signOut('claude', 'plugin:eng:slack');
    await found().signIn('claude', 'plugin:eng:slack', true);
    expect(asked()).toEqual([
      'mcp logout "plugin:eng:slack"',
      'mcp logout "plugin:eng:slack"',
      'mcp login "plugin:eng:slack"',
    ]);
  });

  it('says when it failed, and is refused for what has no account here', async () => {
    await expect(found().signIn('claude', 'broken')).rejects.toThrow('connector_sign_in_failed');
    await expect(found().signOut('claude', 'broken')).rejects.toThrow('connector_sign_out_failed');
    await expect(found().signOut('claude', 'blender')).rejects.toThrow('connector_no_account');
    await expect(found().signOut('claude-account', 'Vercel')).rejects.toThrow('connector_no_account');
    await expect(found().signOut('claude', 'x" & calc')).rejects.toThrow('connector_unknown');
  });
});

describe('connectors already set up', () => {
  it('reads Claude Code’s list: account connectors, their state, and its own servers', () => {
    const out = [
      'Checking MCP server health…',
      '',
      'claude.ai Vercel: https://mcp.vercel.com - ✔ Connected',
      'claude.ai Linear: https://mcp.linear.app/mcp - ! Needs authentication',
      'blender: uvx blender-mcp - ✗ Failed to connect',
    ].join('\n');
    expect(parseClaudeList(out)).toEqual([
      { name: 'Vercel', source: 'claude-account', target: 'https://mcp.vercel.com', state: 'connected' },
      { name: 'Linear', source: 'claude-account', target: 'https://mcp.linear.app/mcp', state: 'needs-sign-in' },
      { name: 'blender', source: 'claude', target: 'uvx blender-mcp', state: 'failed' },
    ]);
  });

  it('reads Codex’s servers from config.toml, with their address or command', () => {
    const toml = [
      'model = "gpt-6.2-sol"',
      '[mcp_servers.node_repl]',
      'command = "node"',
      'args = ["repl.js"]',
      '[mcp_servers.node_repl.env]',
      'X = "1"',
      '[mcp_servers.figma]',
      "url = 'http://127.0.0.1:3845/mcp'",
      '[profiles.fast]',
      'command = "not a server"',
    ].join('\n');
    expect(parseCodexConfig(toml)).toEqual([
      { name: 'node_repl', source: 'codex', target: 'node', state: 'unknown' },
      { name: 'figma', source: 'codex', target: 'http://127.0.0.1:3845/mcp', state: 'unknown' },
    ]);
  });
});
