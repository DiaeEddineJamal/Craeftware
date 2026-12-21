/*
 * The connectors already set up for Claude Code and Codex on this computer (DECISIONS.md D116), so the
 * Connectors page shows them as connected instead of asking again: Claude Code's own list (`claude mcp
 * list`: the person's claude.ai connectors and the servers in its settings, each with its state) and
 * the servers in Codex's config.toml. Read only; asked again at most every two minutes.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type FoundConnector = {
  /** As the CLI names it, e.g. "Vercel" or "node_repl". */
  name: string;
  source: 'claude-account' | 'claude' | 'codex';
  /** The server's address, or its command. */
  target: string;
  state: 'connected' | 'needs-sign-in' | 'failed' | 'unknown';
};

/** One line of `claude mcp list`: "claude.ai Vercel: https://mcp.vercel.com - ✔ Connected". */
export function parseClaudeList(out: string): FoundConnector[] {
  const found: FoundConnector[] = [];
  for (const raw of out.split(/\r?\n/)) {
    const line = raw.trim();
    const m = /^(.+?): (.+) - (.+)$/.exec(line);
    if (!m) continue;
    const [, label, target, status] = m;
    const account = label!.startsWith('claude.ai ');
    found.push({
      name: account ? label!.slice('claude.ai '.length) : label!,
      source: account ? 'claude-account' : 'claude',
      target: target!.trim(),
      state: /connected/i.test(status!)
        ? 'connected'
        : /auth/i.test(status!)
          ? 'needs-sign-in'
          : /fail/i.test(status!)
            ? 'failed'
            : 'unknown',
    });
  }
  return found;
}

/** The [mcp_servers.<name>] tables of Codex's config.toml, with their url or command. */
export function parseCodexConfig(toml: string): FoundConnector[] {
  const found = new Map<string, FoundConnector>();
  let current: string | null = null;
  for (const raw of toml.split(/\r?\n/)) {
    const line = raw.trim();
    const table = /^\[mcp_servers\.([^.\]]+)\]$/.exec(line);
    if (table) {
      current = table[1]!.replace(/^"|"$/g, '');
      found.set(current, { name: current, source: 'codex', target: '', state: 'unknown' });
      continue;
    }
    if (line.startsWith('[')) {
      // a sub-table of the same server (its env) keeps it current; anything else ends it
      if (!current || !line.startsWith(`[mcp_servers.${current}.`)) current = null;
      continue;
    }
    if (!current) continue;
    const kv = /^(url|command)\s*=\s*["'](.+)["']$/.exec(line);
    if (kv && !found.get(current)!.target) found.get(current)!.target = kv[2]!;
  }
  return [...found.values()];
}

function run(command: string, args: string[], env: NodeJS.ProcessEnv): Promise<string> {
  return new Promise((resolve) => {
    let out = '';
    const p = spawn(command, args, { env, shell: process.platform === 'win32', windowsHide: true });
    const timer = setTimeout(() => p.kill(), 60_000);
    p.stdout.on('data', (d) => (out += d));
    p.on('error', () => resolve(''));
    p.on('close', () => {
      clearTimeout(timer);
      resolve(out);
    });
  });
}

/** `envOf`: the CLIs' environment, read at each look (their data folders can change in Forge's settings, D134). */
export function createFoundConnectors(
  envOf: NodeJS.ProcessEnv | (() => NodeJS.ProcessEnv) = process.env,
  hasClaude: () => Promise<boolean>,
) {
  let cache: { at: number; list: FoundConnector[] } | null = null;
  let pending: Promise<FoundConnector[]> | null = null;
  async function read(): Promise<FoundConnector[]> {
    const env = typeof envOf === 'function' ? envOf() : envOf;
    const codexConfig = path.join(env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'config.toml');
    const claude = (await hasClaude()) ? parseClaudeList(await run('claude', ['mcp', 'list'], env)) : [];
    let codex: FoundConnector[] = [];
    try {
      codex = parseCodexConfig(fs.readFileSync(codexConfig, 'utf8'));
    } catch {
      // no Codex config
    }
    return [...claude, ...codex];
  }
  return {
    async list(refresh = false): Promise<FoundConnector[]> {
      if (!refresh && cache && Date.now() - cache.at < 120_000) return cache.list;
      pending ??= read()
        .then((list) => {
          cache = { at: Date.now(), list };
          return list;
        })
        .finally(() => {
          pending = null;
        });
      return pending;
    },
  };
}
