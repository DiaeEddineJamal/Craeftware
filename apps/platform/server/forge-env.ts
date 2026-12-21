/*
 * The environment Forge gives the AI programs (DECISIONS.md D136):
 *   - by default, only what Claude Code and Codex need to start, find their sign-in and reach the network
 *     (the program folders, the home and data folders, the language, the terminal, proxies and
 *     certificates), never the platform's whole environment (its own secrets, a database address…); a
 *     global setting brings the old behaviour back;
 *   - per project, variables the person sets (an API key the project's tests need…): passed only in the AI
 *     program's environment and to the project's setup and check commands, never in the prompt, the working
 *     copy or the conversation files. They are kept in the platform's home, in their own file (0600 where
 *     the system has it), and never sent back to the page: it sees their names only.
 */
import fs from 'node:fs';
import path from 'node:path';

const win = process.platform === 'win32';

/**
 * The variables the CLIs need (checked with real runs of both, D136). On Windows names are compared
 * without case, as the system does.
 */
export const PASSED = [
  // where programs are, and how Windows runs them
  'PATH',
  'PATHEXT',
  'SystemRoot',
  'SystemDrive',
  'windir',
  'COMSPEC',
  'ProgramData',
  'ProgramFiles',
  'ProgramFiles(x86)',
  'ProgramW6432',
  'CommonProgramFiles',
  'CommonProgramFiles(x86)',
  'CommonProgramW6432',
  'ALLUSERSPROFILE',
  'PUBLIC',
  'OS',
  'PROCESSOR_ARCHITECTURE',
  'NUMBER_OF_PROCESSORS',
  // temporary files
  'TEMP',
  'TMP',
  'TMPDIR',
  // the person's home and data folders, where the CLIs keep their sign-in
  'HOME',
  'USERPROFILE',
  'APPDATA',
  'LOCALAPPDATA',
  'HOMEDRIVE',
  'HOMEPATH',
  'USERNAME',
  'USERDOMAIN',
  'COMPUTERNAME',
  'USER',
  'LOGNAME',
  'SHELL',
  'XDG_CONFIG_HOME',
  'XDG_DATA_HOME',
  'XDG_CACHE_HOME',
  'XDG_STATE_HOME',
  'XDG_RUNTIME_DIR',
  'CLAUDE_CONFIG_DIR',
  'CODEX_HOME',
  // Claude Code's bash on Windows, when git's is not where it looks
  'CLAUDE_CODE_GIT_BASH_PATH',
  // language and terminal
  'LANG',
  'LANGUAGE',
  'TERM',
  'COLORTERM',
  'TZ',
  // the network: proxies and certificates
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'NO_PROXY',
  'ALL_PROXY',
  'http_proxy',
  'https_proxy',
  'no_proxy',
  'all_proxy',
  'NODE_EXTRA_CA_CERTS',
  'NODE_USE_SYSTEM_CA',
  'SSL_CERT_FILE',
  'SSL_CERT_DIR',
] as const;
/** Families passed whole: the locale's LC_*, and the switches of the test CLIs (D69). */
const PASSED_PREFIXES = ['LC_', 'FAKE_AI_'];

const norm = (n: string) => (win ? n.toUpperCase() : n);
const PASSED_SET = new Set(PASSED.map(norm));

/** Whether the AI programs get a variable of the platform's environment by default. */
export const passes = (name: string) =>
  PASSED_SET.has(norm(name)) || PASSED_PREFIXES.some((p) => norm(name).startsWith(norm(p)));

/**
 * The environment an AI program starts with: only the variables it needs, or the platform's whole one
 * when the global setting asks for it.
 */
export function aiEnvironment(env: NodeJS.ProcessEnv, whole = false): NodeJS.ProcessEnv {
  if (whole) return { ...env };
  return Object.fromEntries(Object.entries(env).filter(([k, v]) => v !== undefined && passes(k)));
}

/** A variable's name: capitals, digits and _, not starting with a digit. */
const NAME = /^[A-Z_][A-Z0-9_]{0,63}$/;
/** Names Forge sets itself, or that would change how git, node or the CLIs behave under it. */
const RESERVED_PREFIXES = ['FK_', 'FRESCOKIT_', 'GIT_', 'LC_', 'CLAUDE_', 'CODEX_', 'XDG_', 'NPM_CONFIG_'];
const RESERVED = new Set([
  ...PASSED.map((n) => n.toUpperCase()),
  'PWD',
  'OLDPWD',
  'NODE_OPTIONS',
  'NODE_PATH',
  'FORCE_COLOR',
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_BASE_URL',
  'ANTHROPIC_AUTH_TOKEN',
  'OPENAI_API_KEY',
  'OPENAI_BASE_URL',
]);
export const MAX_VARS = 50;
export const MAX_VALUE = 4000;

export class ForgeEnvError extends Error {
  readonly status = 400;
  constructor(
    readonly code: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

/** A name the person may set; throws forge_env_name (or forge_env_reserved) naming it. */
export function checkedName(name: unknown): string {
  const n = typeof name === 'string' ? name.trim() : '';
  if (!NAME.test(n)) throw new ForgeEnvError('forge_env_name', { name: String(name ?? '').slice(0, 64) });
  if (RESERVED.has(n) || RESERVED_PREFIXES.some((p) => n.startsWith(p)))
    throw new ForgeEnvError('forge_env_reserved', { name: n });
  return n;
}

const checkedValue = (name: string, v: unknown): string => {
  if (typeof v !== 'string' || v.length > MAX_VALUE || /[\0\r\n]/.test(v))
    throw new ForgeEnvError('forge_env_value', { name });
  return v;
};

type Saved = Record<string, Record<string, string>>;

/** The projects' variables, in `forge-env.json` beside platform.json, by project id. */
export function createForgeVars(homeDir: string) {
  const file = path.join(homeDir, 'forge-env.json');
  const read = (): Saved => {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8')) as Saved;
    } catch {
      return {};
    }
  };
  const save = (all: Saved) => {
    fs.mkdirSync(homeDir, { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify(all, null, 2) + '\n', { mode: 0o600 });
    fs.renameSync(file + '.tmp', file);
    // a file that was there before keeps its mode through rename on some systems: set it again
    try {
      fs.chmodSync(file, 0o600);
    } catch {
      // Windows: the home folder's own permissions apply
    }
  };
  return {
    file,
    /** A project's variables, values included: only for the AI program's environment and its commands. */
    values: (project: string): Record<string, string> => ({ ...(read()[project] ?? {}) }),
    /** What the page sees: the names set, never a value. */
    names: (project: string): string[] => Object.keys(read()[project] ?? {}).sort(),
    /**
     * Sets, replaces or removes a project's variables: a string sets the value, null removes it. Every
     * name and value is checked first; nothing is written when one is refused.
     */
    put(project: string, changes: unknown): string[] {
      if (!changes || typeof changes !== 'object' || Array.isArray(changes)) throw new ForgeEnvError('forge_env_value');
      const all = read();
      const next = { ...(all[project] ?? {}) };
      for (const [k, v] of Object.entries(changes as Record<string, unknown>)) {
        const name = checkedName(k);
        if (v === null) delete next[name];
        else next[name] = checkedValue(name, v);
      }
      if (Object.keys(next).length > MAX_VARS) throw new ForgeEnvError('forge_env_many', { max: MAX_VARS });
      if (Object.keys(next).length) all[project] = next;
      else delete all[project];
      save(all);
      return Object.keys(next).sort();
    },
    /** A project removed from the platform: its variables go with it. */
    forget(project: string) {
      const all = read();
      if (!all[project]) return;
      delete all[project];
      save(all);
    },
  };
}
export type ForgeVars = ReturnType<typeof createForgeVars>;
