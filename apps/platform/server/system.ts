/*
 * What this computer has for FrescoKit (D111): the tools projects need (Node.js 22+ with npm, git),
 * the ones some need (Java 21+ for Spring Boot), and the optional AIs. Shown in Settings → This
 * computer, and on the dashboard when something needed is missing, with how to install it.
 */
import { spawnSync } from 'node:child_process';

export type Tool = {
  name: 'node' | 'npm' | 'git' | 'java' | 'claude' | 'codex';
  /** The version found, or null when it is not installed (or not on PATH). */
  version: string | null;
  need: 'required' | 'spring' | 'optional';
  /** Whether the version found is recent enough. */
  ok: boolean;
};

const win = process.platform === 'win32';

/** A command's version line: what it prints for --version (java prints to stderr). */
function versionOf(cmd: string, args: string[]): string | null {
  // on Windows npm, claude and codex are .cmd shims, which need a shell: one fixed command line (never user text)
  const opts = { encoding: 'utf8' as const, windowsHide: true, timeout: 15_000 };
  const r = win ? spawnSync(`${cmd} ${args.join(' ')}`, { ...opts, shell: true }) : spawnSync(cmd, args, opts);
  if (r.status !== 0 && !r.stdout && !r.stderr) return null;
  if (r.error) return null;
  const text = `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
  if (/not recognized|not found|no such file/i.test(text) && r.status !== 0) return null;
  return /(\d+\.\d+(?:\.\d+)?)/.exec(text)?.[1] ?? null;
}

const major = (v: string | null) => (v ? Number(v.split('.')[0]) : 0);

let cache: { at: number; tools: Tool[] } | null = null;

export function systemTools(refresh = false): Tool[] {
  if (!refresh && cache && Date.now() - cache.at < 30_000) return cache.tools;
  const node = versionOf('node', ['--version']);
  const npm = versionOf('npm', ['--version']);
  const git = versionOf('git', ['--version']);
  const java = versionOf('java', ['-version']);
  const claude = versionOf('claude', ['--version']);
  const codex = versionOf('codex', ['--version']);
  const tools: Tool[] = [
    { name: 'node', version: node, need: 'required', ok: major(node) >= 22 },
    { name: 'npm', version: npm, need: 'required', ok: !!npm },
    { name: 'git', version: git, need: 'required', ok: !!git },
    { name: 'java', version: java, need: 'spring', ok: major(java) >= 21 },
    { name: 'claude', version: claude, need: 'optional', ok: !!claude },
    { name: 'codex', version: codex, need: 'optional', ok: !!codex },
  ];
  cache = { at: Date.now(), tools };
  return tools;
}
