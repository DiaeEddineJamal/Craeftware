/* The connectors found in Claude Code and Codex (D116): their lists read as the CLIs write them. */
import { describe, expect, it } from 'vitest';
import { parseClaudeList, parseCodexConfig } from './connectors-found.js';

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
