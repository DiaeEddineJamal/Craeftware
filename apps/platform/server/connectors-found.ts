/*
 * The connectors already set up for Claude Code and Codex on this computer (DECISIONS.md D116), so the
 * Connectors page shows them as connected instead of asking again: Claude Code's own list (`claude mcp
 * list`: the person's claude.ai connectors and the servers in its settings, each with its state) and
 * the servers in Codex's config.toml. Asked again at most every two minutes. The remote ones in the CLIs' own
 * settings can be signed in to and out of here (D174), with the CLIs' own commands; those of the claude.ai
 * account cannot: Claude keeps their sign-in on claude.ai.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { killCommand } from './commands.js';
import { ConnectorError } from './connectors.js';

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

const win = process.platform === 'win32';

function run(command: string, args: string[], env: NodeJS.ProcessEnv): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    let out = '';
    const p = spawn(command, args, { env, shell: win, windowsHide: true });
    const timer = setTimeout(() => p.kill(), 60_000);
    p.stdout.on('data', (d) => (out += d));
    p.on('error', () => resolve({ code: null, out: '' }));
    p.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, out });
    });
  });
}

/** A name that can sit between double quotes on a command line. */
const NAME = /^[A-Za-z0-9][\w .:@+-]{0,99}$/;
/** As one argument: quoted for the Windows shell, as it is elsewhere (no shell there). */
const argument = (name: string) => (win ? `"${name}"` : name);

/**
 * The CLI's own sign-in, which opens the browser and waits for it. Claude Code refuses it without a real
 * terminal, so on Windows it gets a console of its own, minimized, closed when it ends (through cmd /c: `start`
 * alone keeps the window of a .cmd open, as npm installs them; and its result has to be passed on).
 */
function startSignIn(cli: 'claude' | 'codex', name: string, env: NodeJS.ProcessEnv): ChildProcess {
  if (win)
    return spawn(
      'cmd',
      [
        '/v:on',
        '/d',
        '/s',
        '/c',
        `"start "${cli}" /min /wait cmd /d /c ${cli} mcp login "${name}" & exit !errorlevel!"`,
      ],
      {
        env,
        windowsVerbatimArguments: true,
        windowsHide: true,
        stdio: 'ignore',
      },
    );
  // TODO(craeftware): a terminal for Claude Code's sign-in outside Windows
  if (cli === 'claude') throw new ConnectorError(400, 'connector_sign_in_terminal');
  return spawn(cli, ['mcp', 'login', name], { env, stdio: 'ignore', detached: true });
}

/** `envOf`: the CLIs' environment, read at each look (their data folders can change in Forge's settings, D134). */
export function createFoundConnectors(
  envOf: NodeJS.ProcessEnv | (() => NodeJS.ProcessEnv) = process.env,
  hasClaude: () => Promise<boolean>,
) {
  let cache: { at: number; list: FoundConnector[] } | null = null;
  let pending: Promise<FoundConnector[]> | null = null;
  /** The sign-in waiting for the browser: a new one takes its place. */
  let signingIn: ChildProcess | null = null;
  const environment = () => (typeof envOf === 'function' ? envOf() : envOf);
  async function read(): Promise<FoundConnector[]> {
    const env = environment();
    const codexConfig = path.join(env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'config.toml');
    const claude = (await hasClaude()) ? parseClaudeList((await run('claude', ['mcp', 'list'], env)).out) : [];
    let codex: FoundConnector[] = [];
    try {
      codex = parseCodexConfig(fs.readFileSync(codexConfig, 'utf8'));
    } catch {
      // no Codex config
    }
    return [...claude, ...codex];
  }
  function list(refresh = false): Promise<FoundConnector[]> {
    if (!refresh && cache && Date.now() - cache.at < 120_000) return Promise.resolve(cache.list);
    if (pending) return pending;
    const mine: Promise<FoundConnector[]> = read()
      .then((all) => {
        if (pending === mine) cache = { at: Date.now(), list: all };
        return all;
      })
      .finally(() => {
        if (pending === mine) pending = null;
      });
    pending = mine;
    return mine;
  }
  /**
   * What was last found, at once, for a message about to leave (D184): asking takes Claude Code about eight
   * seconds, so an old answer is looked at again beside it. Only the very first is waited for.
   */
  function known(): Promise<FoundConnector[]> {
    const look = list();
    if (!cache) return look;
    look.catch(() => {});
    return Promise.resolve(cache.list);
  }
  /** What was read before a sign-in or a sign-out says nothing now, a look under way included. */
  const changed = () => {
    cache = null;
    pending = null;
  };
  /** The remote server of a CLI's settings asked for, among those found; its CLI. */
  async function remote(source: unknown, name: unknown): Promise<{ cli: 'claude' | 'codex'; name: string }> {
    const f = (await list()).find((x) => x.source === source && x.name === name);
    if (!f) throw new ConnectorError(404, 'connector_unknown');
    if (f.source === 'claude-account' || !/^https?:/.test(f.target) || !NAME.test(f.name))
      throw new ConnectorError(400, 'connector_no_account');
    return { cli: f.source, name: f.name };
  }
  async function signOut(source: unknown, name: unknown) {
    const c = await remote(source, name);
    const { code } = await run(c.cli, ['mcp', 'logout', argument(c.name)], environment());
    changed();
    if (code !== 0) throw new ConnectorError(502, 'connector_sign_out_failed');
  }
  return {
    list,
    known,
    signOut,
    /** Ends once the person has signed in in the browser, within five minutes. `other`: signed out first. */
    async signIn(source: unknown, name: unknown, other = false) {
      const c = await remote(source, name);
      if (other) await signOut(source, name);
      if (signingIn) killCommand(signingIn);
      const child = (signingIn = startSignIn(c.cli, c.name, environment()));
      const code = await new Promise<number | null>((resolve) => {
        const timer = setTimeout(() => killCommand(child), 5 * 60_000);
        const end = (n: number | null) => {
          clearTimeout(timer);
          resolve(n);
        };
        child.on('error', () => end(null));
        child.on('close', end);
      });
      if (signingIn === child) signingIn = null;
      changed();
      if (code !== 0) throw new ConnectorError(502, 'connector_sign_in_failed');
    },
  };
}
