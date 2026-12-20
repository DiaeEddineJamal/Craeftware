/* Connectors (D115): checked fields, secrets masked, each CLI's arguments. */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkConnector, claudeMcp, codexMcp, forPage, MASK } from './connectors.js';

describe('a connector', () => {
  it('is checked so nothing can break out of a command line', () => {
    const ok = checkConnector({
      name: 'Playwright',
      kind: 'stdio',
      command: 'npx',
      args: ['-y', '@playwright/mcp@latest'],
    });
    expect(ok).toMatchObject({
      name: 'playwright',
      command: 'npx',
      args: ['-y', '@playwright/mcp@latest'],
      enabled: true,
    });
    for (const bad of [
      { name: 'x y', command: 'npx' },
      { name: 'x', command: 'npx && del *' },
      { name: 'x', command: 'npx', args: ["a'b"] },
      { name: 'x', command: 'npx', args: ['a b'] },
      { name: 'x', kind: 'http', url: 'javascript:alert(1)' },
      { name: 'x', kind: 'http', url: 'https://a.b/?x=1&y=2' },
      { name: 'x', command: 'npx', env: { 'bad-name': '1' } },
    ])
      expect(() => checkConnector(bad)).toThrow('connector_invalid');
  });

  it('keeps its secrets: masked for the page, kept when sent back masked', () => {
    const saved = checkConnector({
      name: 'neon',
      kind: 'http',
      url: 'https://mcp.neon.tech/mcp',
      tokenEnv: 'NEON_API_KEY',
      env: { NEON_API_KEY: 'secret' },
    });
    expect(forPage(saved).env).toEqual({ NEON_API_KEY: MASK });
    expect(checkConnector({ ...forPage(saved) }, saved).env).toEqual({ NEON_API_KEY: 'secret' });
  });

  it('becomes Claude Code’s MCP config and Codex’s overrides', () => {
    const c = [
      checkConnector({ name: 'test', kind: 'stdio', command: 'node', args: ['server.mjs'], env: { TOKEN: 's' } }),
      checkConnector({
        name: 'remote',
        kind: 'http',
        url: 'https://example.com/mcp',
        tokenEnv: 'KEY',
        env: { KEY: 'k' },
      }),
    ];
    const claude = claudeMcp(c);
    const file = claude.args[1]!;
    expect(claude.args).toEqual(['--mcp-config', file, '--strict-mcp-config']);
    expect(claude.allowed).toEqual(['mcp__test', 'mcp__remote']);
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).mcpServers).toEqual({
      test: { command: 'node', args: ['server.mjs'], env: { TOKEN: 's' } },
      remote: { type: 'http', url: 'https://example.com/mcp', headers: { Authorization: 'Bearer k' } },
    });
    claude.cleanup();
    expect(fs.existsSync(file)).toBe(false);

    const codex = codexMcp(c);
    expect(codex.args).toEqual([
      '-c',
      'mcp_servers.test.command=node',
      '-c',
      "mcp_servers.test.args=['server.mjs']",
      '-c',
      "mcp_servers.test.env_vars=['TOKEN']",
      '-c',
      'mcp_servers.test.default_tools_approval_mode=approve',
      '-c',
      'mcp_servers.remote.url=https://example.com/mcp',
      '-c',
      'mcp_servers.remote.bearer_token_env_var=KEY',
      '-c',
      'mcp_servers.remote.default_tools_approval_mode=approve',
    ]);
    expect(codex.env).toEqual({ TOKEN: 's', KEY: 'k' });
  });
});
