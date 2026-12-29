/*
 * The person's own commands, run by Forge (DECISIONS.md D135): the setup command in a new working copy,
 * the check command in a run's copy, the dev command in the project. Each runs through the project's
 * shell the way the terminal runs a line (terminals.ts, D115): PowerShell on Windows, the user's shell
 * elsewhere, no PTY. The text is the person's, set in Forge's settings; it never comes from the AI.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const win = process.platform === 'win32';

/**
 * Starts a command line in a folder. On Windows, PowerShell by its full path (an environment with a
 * short PATH still finds it) and the line as -EncodedCommand, so no quote is lost on the way; the exit
 * code is the last program's, or 1 when a PowerShell command failed. Elsewhere, its own process group,
 * so a stop reaches what it started (npm's node, a dev server's watcher).
 */
export function startCommand(command: string, cwd: string, env: NodeJS.ProcessEnv): ChildProcess {
  const e = { ...env, FORCE_COLOR: '0' };
  if (win) {
    // no progress records: PowerShell writes them to a redirected stderr as CLIXML
    const script = `[Console]::OutputEncoding = [Text.Encoding]::UTF8\n$ProgressPreference = 'SilentlyContinue'\n${command}\n$ok = $?\nif ($LASTEXITCODE) { exit $LASTEXITCODE } elseif (-not $ok) { exit 1 } else { exit 0 }`;
    const ps = path.join(
      env.SystemRoot ?? process.env.SystemRoot ?? 'C:\\Windows',
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'powershell.exe',
    );
    return spawn(
      ps,
      // the process's own policy only, so npm's .ps1 shims run as they do in a terminal
      [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-EncodedCommand',
        Buffer.from(script, 'utf16le').toString('base64'),
      ],
      { cwd, env: e, windowsHide: true },
    );
  }
  return spawn(env.SHELL || process.env.SHELL || '/bin/sh', ['-c', command], { cwd, env: e, detached: true });
}

/** Stops a command and everything it started. */
export function killCommand(child: ChildProcess) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (win) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
  else
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      child.kill('SIGTERM');
    }
}

/** Whether a process with this number lives. */
export const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
};
/**
 * On Windows the shell of a command dies with the platform and what it had started goes on: the programs that
 * name it as their parent. Only those started in its first minute, as a process number is used again later.
 */
function stopLeft(pid: number, startedAt: number) {
  const each = '"$($_.ProcessId) $([DateTimeOffset]::new($_.CreationDate).ToUnixTimeMilliseconds())"';
  const r = spawnSync(
    'powershell',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `Get-CimInstance Win32_Process -Filter 'ParentProcessId=${Number(pid)}' | ForEach-Object { ${each} }`,
    ],
    { encoding: 'utf8', windowsHide: true },
  );
  for (const l of (r.stdout ?? '').split(/\r?\n/)) {
    const [child, began] = l.trim().split(' ').map(Number);
    if (child && began! > startedAt - 2000 && began! < startedAt + 60_000)
      spawnSync('taskkill', ['/pid', String(child), '/T', '/F'], { windowsHide: true });
  }
}
/** A program left working by a platform that died: stopped, once its command line shows it is that one. */
export function stopOrphan({
  pid,
  mark,
  startedAt,
}: {
  pid: number;
  mark: string;
  /** When it was started, for a command line others may have too: a process number is used again after a while. */
  startedAt?: number;
}) {
  if (!alive(pid)) {
    if (win && startedAt !== undefined) stopLeft(pid, startedAt);
    return;
  }
  const r = win
    ? spawnSync(
        'powershell',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `$p = Get-CimInstance Win32_Process -Filter "ProcessId=${Number(pid)}"; $p.CommandLine; [DateTimeOffset]::new($p.CreationDate).ToUnixTimeMilliseconds()`,
        ],
        { encoding: 'utf8', windowsHide: true },
      )
    : // the start first: a command line before another column is cut short
      spawnSync('ps', ['-ww', '-o', 'lstart=', '-o', 'args=', '-p', String(Number(pid))], {
        encoding: 'utf8',
        env: { ...process.env, LC_ALL: 'C' },
      });
  if (!r.stdout?.includes(mark)) return;
  if (startedAt !== undefined) {
    const said = r.stdout.trim();
    const began = win ? Number(said.split(/\s+/).at(-1)) : Date.parse(said.slice(0, 24));
    if (!(Math.abs(began - startedAt) < 10_000)) return;
  }
  if (win) spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true });
  else
    try {
      // its whole group, when it leads one (startCommand, an install)
      process.kill(-pid, 'SIGTERM');
    } catch {
      process.kill(pid, 'SIGTERM');
    }
}

export type CommandResult = {
  /** The exit code; null when it was stopped or ran out of time. */
  exit: number | null;
  /** Its output, the last lines kept. */
  lines: string[];
  timedOut: boolean;
  stopped: boolean;
};

const MAX_LINES = 400;

/**
 * A stream's output as lines, each stream on its own so their halves never mix, without blank lines and
 * without PowerShell's CLIXML records (its progress, written to a redirected stderr).
 */
export function lineReader(keep: (line: string) => void) {
  let rest = '';
  let clixml = false;
  const line = (l: string) => {
    if (l.startsWith('#< CLIXML')) return;
    if (l.startsWith('<Objs ')) clixml = true;
    if (clixml) {
      if (l.includes('</Objs>')) clixml = false;
      return;
    }
    if (l.trim()) keep(l);
  };
  return {
    take(chunk: Buffer) {
      const parts = (rest + chunk.toString('utf8')).split(/\r?\n/);
      rest = parts.pop() ?? '';
      parts.forEach(line);
    },
    end() {
      if (rest) line(rest);
      rest = '';
    },
  };
}

/**
 * Runs a command to its end, within `timeoutMs`: its lines go to `onLine` as they come, the last ones
 * come back. `started` receives a way to stop it; a stop or the time limit ends it with `exit: null`.
 */
export function runCommand(
  command: string,
  cwd: string,
  o: {
    env: NodeJS.ProcessEnv;
    timeoutMs: number;
    onLine?(line: string): void;
    /** Receives a way to stop it. */
    started?(stop: () => void): void;
  },
): Promise<CommandResult> {
  return new Promise((resolve) => {
    const lines: string[] = [];
    let timedOut = false;
    let stopped = false;
    let child: ChildProcess;
    try {
      child = startCommand(command, cwd, o.env);
    } catch (e) {
      return resolve({ exit: 127, lines: [String((e as Error)?.message ?? e)], timedOut, stopped });
    }
    // a stop from outside is told apart from a failure
    o.started?.(() => {
      stopped = true;
      killCommand(child);
    });
    const keep = (l: string) => {
      lines.push(l);
      if (lines.length > MAX_LINES) lines.shift();
      o.onLine?.(l);
    };
    const readers = [child.stdout, child.stderr].map((stream) => {
      const r = lineReader(keep);
      stream?.on('data', r.take);
      return r;
    });
    child.stdin?.end();
    const timer = setTimeout(() => {
      timedOut = true;
      killCommand(child);
    }, o.timeoutMs);
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ exit: 127, lines: [...lines, String(e.message)], timedOut, stopped });
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      for (const r of readers) r.end();
      resolve({ exit: timedOut || stopped || signal ? null : code, lines, timedOut, stopped });
    });
  });
}

/** How long the project's checks may take in a run's copy (D135); CRAEFTWARE_CHECK_MS changes it (tests). */
export const CHECK_LIMIT = 10 * 60_000;

/** What a program says when a dependency is not there (Node, Python, a shell). */
const MISSING =
  /cannot find (module|package)|err_module_not_found|modulenotfounderror|no module named|command not found|is not recognized as|not found: /i;

/**
 * Whether failed checks look like a copy without its dependencies (D135): a manifest without its install
 * (package.json with dependencies and no node_modules, a Python project without its environment), or the output naming a
 * module or program that is not there. Said in the review when the project has no setup command.
 */
export const lacksDependencies = (copy: string, lines: string[]): boolean =>
  withoutPackages(copy) || MISSING.test(lines.join('\n'));
/** The same from its folders alone: a wrong import says "cannot find module" too. */
export function withoutPackages(copy: string): boolean {
  const has = (f: string) => fs.existsSync(path.join(copy, f));
  if (has('package.json') && !has('node_modules')) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(copy, 'package.json'), 'utf8'));
      if (Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length) return true;
    } catch {
      // not a manifest npm can read: the output decides
    }
  }
  if ((has('pyproject.toml') || has('requirements.txt')) && !has('.venv') && !has('venv')) return true;
  return false;
}
