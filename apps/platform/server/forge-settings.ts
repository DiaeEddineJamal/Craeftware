/*
 * Forge's own settings (DECISIONS.md D134), kept in the platform's home (platform.json, D45), never in a
 * client's repository. t3code's model: one global value per setting, and per project an override or
 * nothing ("Same as all projects"). Every value is checked here before it is stored, and again where it
 * reaches a command line (harness.ts, connectors.ts).
 */
import fs from 'node:fs';
import path from 'node:path';
import type { HomeData, ProjectEntry } from './home.js';
import { aiModels, checkedChoice, PERMISSIONS, type Permission } from './harness.js';

type Cli = 'claude' | 'codex';
const CLIS: Cli[] = ['claude', 'codex'];

/** What a new conversation starts with: global, and per project an override (undefined: same as global). */
export type ConversationDefaults = {
  /** The AI a new conversation starts with. */
  cli?: Cli;
  /** Per AI: the model ('' is the CLI's own default), the effort ('' is automatic), the speed, ultracode (D115–D120). */
  claudeModel?: string;
  claudeEffort?: string;
  claudeSpeed?: 'standard' | 'fast';
  claudeUltracode?: boolean;
  codexModel?: string;
  codexEffort?: string;
  codexSpeed?: 'standard' | 'fast';
  codexUltracode?: boolean;
  /** What the AI may do by itself (D116). */
  permission?: Permission;
  /** Whether the AI may search the web (D104) and run commands in its copy (D115). */
  web?: boolean;
  commands?: boolean;
};

/** The platform-wide values: the defaults above, and what only makes sense once for the computer. */
export type ForgeGlobal = ConversationDefaults & {
  /** The program to run ('' or missing: found on PATH). */
  claudePath?: string;
  codexPath?: string;
  /** The CLIs' data folders, CLAUDE_CONFIG_DIR and CODEX_HOME ('' or missing: the environment's, or their own default). */
  claudeHome?: string;
  codexHome?: string;
  /** Codex with the person's own configuration (plan question 6): off keeps --ignore-user-config (D116). */
  codexUserConfig?: boolean;
  /** A run stops after this long without a word (D129), and this many run at once (D130). */
  idleMinutes?: number;
  maxRuns?: number;
  /** beUI's Chat App sounds in Forge (D131, Luzi: on). */
  sounds?: boolean;
  /** The AI programs get the platform's whole environment, not only what they need (D136; off). */
  wholeEnv?: boolean;
  /** A system notification when a run ends or the AI asks something while Forge is in the background (D136; off). */
  notifications?: boolean;
  /** Windows does not go to sleep while an AI works (D158; on). */
  keepAwake?: boolean;
  /** Closing the desktop app's window leaves it beside the clock, its AIs at work (D210; off). */
  tray?: boolean;
  /** Whether a conversation is put away once its pull request is merged and dealt with (D188, Luzi: on). */
  archiveMerged?: boolean;
  /** When the picks kept in a browser (localStorage) were brought here, once (D134). */
  migratedAt?: string;
};

/**
 * What only a project has (D135): its working copy and how it is set up, how it runs, how it is checked.
 * Missing or '' is "none".
 */
export type ProjectCommands = {
  /** Folders, files and globs (gitignore patterns) left out of every working copy, beyond SKIP and .env. */
  exclude?: string[];
  /** Run by Forge in each new working copy before the AI starts (`npm ci`, `uv sync`…). */
  setupCommand?: string;
  /** Starts the project's dev server (`npm run dev`), and the local address it serves. */
  devCommand?: string;
  devUrl?: string;
  /** The project's checks (tests, lint, build): the AI is told, and the review can run them. */
  checkCommand?: string;
  /**
   * The commands Claude Code may run by itself when commands are allowed (D136): each a prefix, given as
   * `Bash(<prefix>:*)`; any other is asked (D204). Codex cannot be limited this way: its commands are on or off.
   */
  allowedCommands?: string[];
};

/** A project's overrides, the connectors switched on for its conversations (D115), and its commands (D135). */
export type ForgeProject = ConversationDefaults & { connectors?: string[] } & ProjectCommands;

export const CONVERSATION_KEYS = [
  'cli',
  'claudeModel',
  'claudeEffort',
  'claudeSpeed',
  'claudeUltracode',
  'codexModel',
  'codexEffort',
  'codexSpeed',
  'codexUltracode',
  'permission',
  'web',
  'commands',
] as const;
export const GLOBAL_KEYS = [
  ...CONVERSATION_KEYS,
  'claudePath',
  'codexPath',
  'claudeHome',
  'codexHome',
  'codexUserConfig',
  'idleMinutes',
  'maxRuns',
  'sounds',
  'wholeEnv',
  'notifications',
  'keepAwake',
  'tray',
  'archiveMerged',
] as const;
/** The project-only settings of D135: no global value, "none" until a project sets one. */
export const COMMAND_KEYS = [
  'exclude',
  'setupCommand',
  'devCommand',
  'devUrl',
  'checkCommand',
  'allowedCommands',
] as const;
export const PROJECT_KEYS = [...CONVERSATION_KEYS, 'connectors', ...COMMAND_KEYS] as const;
export const COMMAND_DEFAULTS: Required<ProjectCommands> = {
  exclude: [],
  setupCommand: '',
  devCommand: '',
  devUrl: '',
  checkCommand: '',
  allowedCommands: [],
};
/** Commands in a project's allowed list at most (D136). */
export const MAX_ALLOWED = 30;
/**
 * An allowed command (D136): words of letters, digits and . _ - / = @ +, separated by single spaces.
 * A colon only inside a word (`test:unit`). Nothing a shell or Claude Code's own syntax would read (quotes, %,
 * parentheses, commas, *).
 */
export const ALLOWED_COMMAND =
  /^[A-Za-z0-9._\-/=@+]+(:[A-Za-z0-9._\-/=@+]+)*( [A-Za-z0-9._\-/=@+]+(:[A-Za-z0-9._\-/=@+]+)*)*$/;
/** Patterns in a project's list at most, and characters in one. */
export const MAX_EXCLUDES = 50;
export const MAX_PATTERN = 200;
export const MAX_COMMAND = 1000;

export const FORGE_DEFAULTS: Required<Omit<ForgeGlobal, 'migratedAt'>> = {
  cli: 'claude',
  claudeModel: '',
  claudeEffort: '',
  claudeSpeed: 'standard',
  claudeUltracode: false,
  codexModel: '',
  codexEffort: '',
  codexSpeed: 'standard',
  codexUltracode: false,
  permission: 'edit',
  web: true,
  commands: true,
  claudePath: '',
  codexPath: '',
  claudeHome: '',
  codexHome: '',
  codexUserConfig: false,
  idleMinutes: 15,
  maxRuns: 3,
  sounds: true,
  wholeEnv: false,
  notifications: false,
  keepAwake: true,
  tray: false,
  archiveMerged: true,
};
export type ForgeEffective = typeof FORGE_DEFAULTS &
  Required<ProjectCommands> & {
    /** The connectors picked for the project, or null: those switched on for every project (D115). */
    connectors: string[] | null;
  };

/** A setting refused: its code is translated by the page, the key names the field. */
export class ForgeSettingsError extends Error {
  readonly status = 400;
  constructor(
    readonly code: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

const pick = <T extends object>(o: T | undefined, keys: readonly string[]) =>
  Object.fromEntries(Object.entries(o ?? {}).filter(([k, v]) => keys.includes(k) && v !== undefined)) as Partial<T>;

/** The values a project's conversations start with: the defaults, the global values, then its own. */
export function effectiveFor(data: HomeData, entry?: ProjectEntry): ForgeEffective {
  return {
    ...FORGE_DEFAULTS,
    ...pick(data.forge, GLOBAL_KEYS),
    ...pick(entry?.forge, CONVERSATION_KEYS),
    ...COMMAND_DEFAULTS,
    ...pick(entry?.forge, COMMAND_KEYS),
    connectors: entry?.forge?.connectors ?? null,
  } as ForgeEffective;
}

/** A project's dev server, when both its command and its address are set (D135). */
export const devOf = (e: Pick<ForgeEffective, 'devCommand' | 'devUrl'>) =>
  e.devCommand && e.devUrl ? { command: e.devCommand, url: e.devUrl } : null;

/**
 * The environment the CLIs run with: their data folders from the settings, when set (D134). Which of the
 * platform's variables reach them is decided where they start (forge-env.ts, D136).
 */
export function withHomes(env: NodeJS.ProcessEnv, g: ForgeGlobal): NodeJS.ProcessEnv {
  return {
    ...env,
    ...(g.claudeHome ? { CLAUDE_CONFIG_DIR: g.claudeHome } : {}),
    ...(g.codexHome ? { CODEX_HOME: g.codexHome } : {}),
  };
}

/** The silence that stops a run (D129): CRAEFTWARE_AI_IDLE_MS wins (tests), then the setting, then 15 minutes. */
export const idleLimitFor = (env: NodeJS.ProcessEnv, g: ForgeGlobal) =>
  Number(env.CRAEFTWARE_AI_IDLE_MS) || (g.idleMinutes ?? FORGE_DEFAULTS.idleMinutes) * 60_000;
/** Runs at once (D130): CRAEFTWARE_AI_MAX_RUNS wins, then the setting, then 3. */
export const maxRunsFor = (env: NodeJS.ProcessEnv, g: ForgeGlobal) =>
  Math.max(1, Number(env.CRAEFTWARE_AI_MAX_RUNS) || g.maxRuns || FORGE_DEFAULTS.maxRuns);

type Check = {
  env: NodeJS.ProcessEnv;
  /** Whether a program answers `--version` (the AIs' paths). */
  probe(file: string): Promise<boolean>;
};

const bad = (key: string, code = 'forge_setting'): never => {
  throw new ForgeSettingsError(code, { key });
};
const bool = (key: string, v: unknown) => (typeof v === 'boolean' ? v : bad(key));
const int = (key: string, v: unknown, min: number, max: number) =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : bad(key);
const cliOf = (key: string): Cli => (key.startsWith('codex') ? 'codex' : 'claude');

/** One value, checked; throws ForgeSettingsError naming the key. */
async function checked(key: string, v: unknown, c: Check): Promise<unknown> {
  switch (key) {
    case 'cli':
      return CLIS.includes(v as Cli) ? v : bad(key);
    case 'claudeModel':
    case 'codexModel': {
      if (v === '') return v;
      if (typeof v !== 'string') return bad(key);
      // only a model the CLI offers here: never free text on a command line; an alias is kept as its version (D175)
      return checkedChoice(cliOf(key), v, undefined, c.env).model ?? bad(key);
    }
    case 'claudeEffort':
    case 'codexEffort': {
      if (v === '') return v;
      if (typeof v !== 'string') return bad(key);
      const cli = cliOf(key);
      // an effort one of its models takes (or its own list, when none is cached); the run checks it again
      const models = [undefined, ...aiModels(c.env)[cli].map((m) => m.id)];
      return models.some((m) => checkedChoice(cli, m, v, c.env).effort === v) ? v : bad(key);
    }
    case 'claudeSpeed':
    case 'codexSpeed':
      return v === 'standard' || v === 'fast' ? v : bad(key);
    case 'claudeUltracode':
    case 'codexUltracode':
    case 'web':
    case 'commands':
    case 'codexUserConfig':
    case 'keepAwake':
    case 'tray':
    case 'archiveMerged':
    case 'sounds':
    case 'wholeEnv':
    case 'notifications':
      return bool(key, v);
    case 'permission':
      return PERMISSIONS.includes(v as Permission) ? v : bad(key);
    case 'idleMinutes':
      return int(key, v, 5, 240);
    case 'maxRuns':
      return int(key, v, 1, 8);
    case 'claudePath':
    case 'codexPath': {
      if (v === '') return v;
      if (typeof v !== 'string' || v.length > 1000 || !path.isAbsolute(v.trim())) return bad(key, 'forge_program');
      const file = path.resolve(v.trim());
      // a program that is there and answers --version, as the CLIs do
      if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile() || !(await c.probe(file)))
        return bad(key, 'forge_program');
      return file;
    }
    case 'claudeHome':
    case 'codexHome': {
      if (v === '') return v;
      if (typeof v !== 'string' || v.length > 1000 || !path.isAbsolute(v.trim())) return bad(key, 'forge_folder');
      const dir = path.resolve(v.trim());
      if (!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return bad(key, 'forge_folder');
      return dir;
    }
    case 'exclude': {
      // gitignore patterns, relative to the project: never outside it, never one that brings a file back
      if (!Array.isArray(v) || v.length > MAX_EXCLUDES) return bad(key, 'forge_exclude');
      const out: string[] = [];
      for (const raw of v) {
        if (typeof raw !== 'string') return bad(key, 'forge_exclude');
        const p = raw
          .trim()
          .replace(/\\/g, '/')
          .replace(/^(\.\/)+/, '');
        if (
          !p ||
          p.length > MAX_PATTERN ||
          [...p].some((ch) => ch < ' ') ||
          /^[/!#~]/.test(p) ||
          /^[A-Za-z]:/.test(p) ||
          p.split('/').some((part) => part === '..')
        )
          throw new ForgeSettingsError('forge_exclude', { key, pattern: String(raw).slice(0, MAX_PATTERN) });
        if (!out.includes(p)) out.push(p);
      }
      return out;
    }
    case 'setupCommand':
    case 'devCommand':
    case 'checkCommand': {
      // one line typed by the person, run by Forge through the project's shell (commands.ts)
      if (v === '') return v;
      if (typeof v !== 'string') return bad(key, 'forge_command');
      const line = v.trim();
      if (!line || line.length > MAX_COMMAND || [...line].some((ch) => ch < ' ')) return bad(key, 'forge_command');
      return line;
    }
    case 'devUrl': {
      if (v === '') return v;
      if (typeof v !== 'string' || v.length > 500) return bad(key, 'forge_dev_url');
      let u: URL;
      try {
        u = new URL(v.trim());
      } catch {
        return bad(key, 'forge_dev_url');
      }
      // a local address with its port, as Forge's browser opens them (D115)
      if (
        !/^https?:$/.test(u.protocol) ||
        !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) ||
        !u.port ||
        u.username ||
        u.password
      )
        return bad(key, 'forge_dev_url');
      return `${u.protocol}//${u.host}${u.pathname}${u.search}`;
    }
    case 'allowedCommands': {
      // prefixes Claude Code takes as Bash(<prefix>:*) in --allowedTools, one argument through a shell
      if (!Array.isArray(v) || v.length > MAX_ALLOWED) return bad(key, 'forge_allowed');
      const out: string[] = [];
      for (const raw of v) {
        const c = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
        if (!c || c.length > MAX_PATTERN || !ALLOWED_COMMAND.test(c))
          throw new ForgeSettingsError('forge_allowed', { key, command: String(raw).slice(0, MAX_PATTERN) });
        if (!out.includes(c)) out.push(c);
      }
      return out;
    }
    case 'connectors': {
      // names only: the run takes the saved connectors among them, and the account's connected ones (D115, D116)
      if (!Array.isArray(v) || v.length > 100) return bad(key);
      return [
        ...new Set(
          v.map((n) =>
            typeof n === 'string' && n.length >= 1 && n.length <= 140 && ![...n].some((ch) => ch < ' ') ? n : bad(key),
          ),
        ),
      ];
    }
  }
  return bad(key);
}

/**
 * The values to store for a scope, checked: a value of null removes it (back to "Same as all projects",
 * or the default). A key the scope does not have is refused.
 */
export async function checkedValues(
  scope: 'global' | 'project',
  values: unknown,
  c: Check,
): Promise<Record<string, unknown>> {
  if (!values || typeof values !== 'object' || Array.isArray(values)) throw new ForgeSettingsError('forge_setting');
  const keys: readonly string[] = scope === 'global' ? GLOBAL_KEYS : PROJECT_KEYS;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(values)) {
    if (!keys.includes(k)) bad(k);
    out[k] = v === null ? null : await checked(k, v, c);
  }
  return out;
}

/** Writes checked values into a scope's object: null removes the key. */
export function applyValues<T extends object>(target: T | undefined, values: Record<string, unknown>): T | undefined {
  const next = { ...(target ?? {}) } as Record<string, unknown>;
  for (const [k, v] of Object.entries(values)) {
    if (v === null) delete next[k];
    else next[k] = v;
  }
  return Object.keys(next).length ? (next as T) : undefined;
}

/**
 * The picks a browser kept before D134 (localStorage `fk-atelier-choice`, `fk-atelier-permission`,
 * `fk-atelier-connectors-<project>`), as global values and per-project connectors. Anything that does not
 * pass the checks is left out rather than refused: a migration never fails on an old value.
 */
export async function migratedValues(
  input: { choice?: unknown; permission?: unknown; connectors?: unknown },
  c: Check,
): Promise<{ global: Record<string, unknown>; connectors: Record<string, string[]> }> {
  const global: Record<string, unknown> = {};
  const keep = async (key: string, v: unknown) => {
    if (v === undefined) return;
    try {
      global[key] = await checked(key, v, c);
    } catch {
      // an old value the CLI no longer offers: left out
    }
  };
  const choice = (input.choice && typeof input.choice === 'object' ? input.choice : {}) as Record<string, any>;
  for (const cli of CLIS) {
    const x = choice[cli];
    if (!x || typeof x !== 'object') continue;
    await keep(`${cli}Model`, typeof x.model === 'string' ? x.model : undefined);
    await keep(`${cli}Effort`, typeof x.effort === 'string' ? x.effort : undefined);
    if (x.speed === 'fast') await keep(`${cli}Speed`, 'fast');
    if (x.ultracode === true) await keep(`${cli}Ultracode`, true);
  }
  await keep('permission', input.permission);
  const connectors: Record<string, string[]> = {};
  const given = input.connectors && typeof input.connectors === 'object' ? input.connectors : {};
  for (const [id, list] of Object.entries(given as Record<string, unknown>)) {
    try {
      connectors[id] = (await checked('connectors', list, c)) as string[];
    } catch {
      // left out
    }
  }
  return { global, connectors };
}
