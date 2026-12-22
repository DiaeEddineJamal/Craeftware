/*
 * Connectors (DECISIONS.md D115): MCP servers for every project (Luzi), switched on per conversation,
 * given to Claude Code and Codex the same way:
 *   - Claude Code: a temporary MCP config with only those servers (--mcp-config, --strict-mcp-config),
 *     their tools allowed (mcp__<name>);
 *   - Codex: -c overrides (mcp_servers.<name>.*), TOML single-quoted strings (they pass the Windows
 *     shell untouched), each server's tools approved (runs ask no one).
 * Every field is checked so nothing can break out of a command line: names, commands and arguments
 * without spaces, quotes or shell characters, addresses without them either. Secrets (environment
 * values) stay in the platform's data and are never sent back to the page.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type Connector = {
  name: string;
  kind: 'stdio' | 'http';
  /** stdio: the command and its arguments. */
  command?: string;
  args?: string[];
  /** http: the server's address, and the environment variable holding its bearer token. */
  url?: string;
  tokenEnv?: string;
  /** Environment for the server (stdio) or the token (http): names and secret values. */
  env?: Record<string, string>;
  /** Whether new conversations offer it switched on. */
  enabled: boolean;
  /** Seconds a tool call may take, when it waits for the person (Sinopis's own server only, D139). */
  waits?: number;
};

export class ConnectorError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

const NAME = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const WORD = /^[^\s'"`&|<>^%!;$(){}[\]]{1,200}$/;
const URL_OK = /^https?:\/\/[^\s'"`&|<>^%!;$(){}[\]]{1,300}$/;
const ENV_NAME = /^[A-Z_][A-Z0-9_]{0,63}$/;

/** A connector as the person sent it, checked; throws connector_invalid otherwise. */
export function checkConnector(input: any, existing?: Connector): Connector {
  const bad = () => {
    throw new ConnectorError(400, 'connector_invalid');
  };
  const name = String(input?.name ?? '')
    .trim()
    .toLowerCase();
  if (!NAME.test(name)) bad();
  const kind = input?.kind === 'http' ? 'http' : 'stdio';
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries((input?.env ?? {}) as Record<string, unknown>)) {
    if (!ENV_NAME.test(k)) bad();
    // a value left as it was shown (masked) keeps the saved secret
    const value = v === MASK ? existing?.env?.[k] : String(v ?? '');
    if (value === undefined || /[\r\n]/.test(value) || value.length > 4000) bad();
    env[k] = value!;
  }
  const c: Connector = { name, kind, enabled: input?.enabled !== false, ...(Object.keys(env).length ? { env } : {}) };
  if (kind === 'stdio') {
    const command = String(input?.command ?? '').trim();
    const args = Array.isArray(input?.args) ? input.args.map((a: unknown) => String(a).trim()).filter(Boolean) : [];
    if (!WORD.test(command) || args.length > 24 || args.some((a: string) => !WORD.test(a))) bad();
    Object.assign(c, { command, args });
  } else {
    const url = String(input?.url ?? '').trim();
    if (!URL_OK.test(url)) bad();
    const tokenEnv = input?.tokenEnv ? String(input.tokenEnv) : undefined;
    if (tokenEnv && !ENV_NAME.test(tokenEnv)) bad();
    Object.assign(c, { url, ...(tokenEnv ? { tokenEnv } : {}) });
  }
  return c;
}

export const MASK = '••••••';

/** What the page sees: the secrets masked. */
export const forPage = (c: Connector): Connector => ({
  ...c,
  ...(c.env ? { env: Object.fromEntries(Object.keys(c.env).map((k) => [k, MASK])) } : {}),
});

export function createConnectors(homeDir: string) {
  const file = path.join(homeDir, 'connectors.json');
  const read = (): Connector[] => {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return [];
    }
  };
  const save = (list: Connector[]) => {
    fs.mkdirSync(homeDir, { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify(list, null, 2) + '\n', { mode: 0o600 });
    fs.renameSync(file + '.tmp', file);
  };
  return {
    list: read,
    put(input: unknown, previousName?: string): Connector {
      const list = read();
      const old = list.find((c) => c.name === (previousName ?? (input as any)?.name));
      const c = checkConnector(input, old);
      if (list.some((x) => x.name === c.name && x !== old)) throw new ConnectorError(409, 'connector_exists');
      save([...list.filter((x) => x !== old), c].sort((a, b) => a.name.localeCompare(b.name)));
      return c;
    },
    remove(name: string) {
      save(read().filter((c) => c.name !== name));
    },
    /** The connectors a request switched on, among those saved. */
    pick(names: unknown): Connector[] {
      if (!Array.isArray(names)) return [];
      const wanted = new Set(names.map(String));
      return read().filter((c) => wanted.has(c.name));
    },
  };
}
export type Connectors = ReturnType<typeof createConnectors>;

const win = process.platform === 'win32';
/** npx, npm, pnpm and yarn are .cmd files on Windows: an MCP client starts them through cmd. */
const launcher = (c: Connector): { command: string; args: string[] } =>
  win && /^(npx|npm|pnpm|yarn|bunx)$/i.test(c.command ?? '')
    ? { command: 'cmd', args: ['/c', c.command!, ...(c.args ?? [])] }
    : { command: c.command!, args: c.args ?? [] };

/** Claude Code: the MCP config file for a run, and its arguments (removed after the run). */
export function claudeMcp(connectors: Connector[]): {
  args: string[];
  allowed: string[];
  /** The configuration written, which holds secrets: removed after the run, or at the next start (D138). */
  file?: string;
  cleanup(): void;
} {
  if (!connectors.length) return { args: [], allowed: [], cleanup: () => {} };
  const servers = Object.fromEntries(
    connectors.map((c) => [
      c.name,
      c.kind === 'stdio'
        ? { ...launcher(c), ...(c.env ? { env: c.env } : {}) }
        : {
            type: 'http',
            url: c.url,
            ...(c.tokenEnv && c.env?.[c.tokenEnv] ? { headers: { Authorization: `Bearer ${c.env[c.tokenEnv]}` } } : {}),
          },
    ]),
  );
  const file = path.join(os.tmpdir(), `frescokit-mcp-${crypto.randomBytes(6).toString('hex')}.json`);
  fs.writeFileSync(file, JSON.stringify({ mcpServers: servers }), { mode: 0o600 });
  return {
    args: ['--mcp-config', file, '--strict-mcp-config'],
    allowed: connectors.map((c) => `mcp__${c.name}`),
    file,
    cleanup: () => fs.rmSync(file, { force: true }),
  };
}

/** Codex: the -c overrides for a run, and the environment its servers read their secrets from. */
export function codexMcp(connectors: Connector[]): { args: string[]; env: Record<string, string> } {
  const args: string[] = [];
  const env: Record<string, string> = {};
  const list = (items: string[]) => `[${items.map((i) => `'${i}'`).join(',')}]`;
  for (const c of connectors) {
    const key = `mcp_servers.${c.name}`;
    if (c.kind === 'stdio') {
      const l = launcher(c);
      args.push('-c', `${key}.command=${l.command}`, '-c', `${key}.args=${list(l.args)}`);
      if (c.env) {
        Object.assign(env, c.env);
        args.push('-c', `${key}.env_vars=${list(Object.keys(c.env))}`);
      }
    } else {
      args.push('-c', `${key}.url=${c.url}`);
      if (c.tokenEnv && c.env?.[c.tokenEnv]) {
        env[c.tokenEnv] = c.env[c.tokenEnv]!;
        args.push('-c', `${key}.bearer_token_env_var=${c.tokenEnv}`);
      }
    }
    // a tool that waits for the person needs longer than Codex's own limit, about a minute (D139)
    if (c.waits) args.push('-c', `${key}.tool_timeout_sec=${c.waits}`);
    // runs ask no one: the person switched this connector on for the conversation
    args.push('-c', `${key}.default_tools_approval_mode=approve`);
  }
  return { args, env };
}
