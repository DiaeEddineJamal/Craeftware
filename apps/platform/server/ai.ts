/*
 * Optional AI (BRIEF §6, DECISIONS.md D65–D69): Claude Code or the Codex CLI, when installed and
 * signed in on this machine, run headless on the user's own subscription (FrescoKit never asks for
 * or sees a key). A run works in a throwaway copy of the project; its changes come back with their
 * diff, and only the files the code tab may write are applied, after the user approves.
 */
import { codexImagesDir } from './harness.js';
import { MEMORY_RULE } from './memory.js';
import { claudeMcp, codexMcp, type Connector } from './connectors.js';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { isReadOnly, writeFile } from './files.js';
import type { Log } from './jobs.js';

export const CLIS = ['claude', 'codex'] as const;
export type CliName = (typeof CLIS)[number];
export type CliInfo = { name: CliName; label: string; version: string; signedIn: boolean; method: string | null };

export type Change = {
  path: string;
  kind: 'added' | 'changed' | 'deleted';
  /** Whether Apply may write it (the code tab's rules); else why not. */
  allowed: boolean;
  reason?: 'file_core' | 'file_forbidden' | 'file_new_outside_custom' | 'file_delete';
  diff: string;
};

export class AiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

const SKIP = new Set(['node_modules', 'dist', '.git', 'uploads']);
const MAX_PROMPT = 4000;
const TIME_LIMIT = 10 * 60_000;

/** The rules every run gets first: Codex doesn't read CLAUDE.md, and both get them the same way. */
export const RULES = `You are changing a FrescoKit client project. Its rules (CLAUDE.md says the same):
- Never edit core/, CLAUDE.md, .github/ or .githooks/: they are FrescoKit's and an upgrade replaces them.
- The client's code goes in custom/: hooks in custom/hooks.ts, routes in custom/routes.ts, modules in custom/modules/ (core/HOOKS.md explains hooks and routes).
- Every user-facing text has French, English and Arabic versions.
- Only edit files; don't run commands.
- Save any image you create under custom/assets/.
${MEMORY_RULE}
`;
export const PREAMBLE = `${RULES}The request:
`;

/** What a CLI reads on stdin: the rules, the conversation so far (D105), then the request, last. */
/** With commands allowed (D115), the rule against running them gives way to one that keeps them in the copy. */
export const rulesFor = (commands = false) =>
  commands
    ? RULES.replace(
        "- Only edit files; don't run commands.\n",
        "- You may run commands (tests, builds, the project's scripts) in this folder only; never outside it, never anything that deploys or publishes.\n",
      )
    : RULES;

export const promptFor = (
  request: string,
  context = '',
  commands = false,
) => `${rulesFor(commands)}${context}The request:
${request}`;

/**
 * A skill picked with / (D115): Claude Code runs a message that starts with /name as that skill;
 * Codex is told to use it by name.
 */
export const withSkill = (cli: CliName, skill: string | undefined, prompt: string) =>
  !skill
    ? prompt
    : cli === 'claude'
      ? `/${skill}\n\n${prompt}`
      : `Use the ${skill} skill for this request.\n\n${prompt}`;

/** Images Codex generated during a run, saved in its own folder: copied into the copy's custom/assets. */
function bringCodexImages(copy: string, since: number) {
  const dir = codexImagesDir();
  const found: string[] = [];
  const walk = (d: string, left: number) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const f = path.join(d, e.name);
      if (e.isDirectory() && left > 0) walk(f, left - 1);
      else if (e.isFile() && /\.(png|jpe?g|webp|gif)$/i.test(e.name) && fs.statSync(f).mtimeMs >= since) found.push(f);
    }
  };
  walk(dir, 2);
  if (!found.length) return;
  const assets = path.join(copy, 'custom', 'assets');
  fs.mkdirSync(assets, { recursive: true });
  for (const f of found) fs.copyFileSync(f, path.join(assets, path.basename(f)));
}

type Exec = { file: string; shell: boolean };

export function createAi(env: NodeJS.ProcessEnv = process.env) {
  const win = process.platform === 'win32';

  /** The executable for a command on PATH, as spawn needs it (a .cmd shim needs a shell on Windows). */
  function which(cmd: string): Exec | null {
    const r = win
      ? spawnSync('where', [cmd], { env, encoding: 'utf8' })
      : spawnSync('sh', ['-c', `command -v ${cmd}`], { env, encoding: 'utf8' });
    if (r.status !== 0) return null;
    const lines = (r.stdout ?? '').split(/\r?\n/).filter(Boolean);
    // the first runnable one in PATH order (on Windows an .exe or a .cmd shim, not an npm sh script)
    const file = win ? lines.find((l) => /\.(exe|cmd|bat)$/i.test(l)) : lines[0];
    return file ? { file, shell: win && /\.(cmd|bat)$/i.test(file) } : null;
  }

  /** Run a CLI with fixed arguments (never user text: that goes on stdin). */
  function start(exec: Exec, args: string[], cwd?: string, extra: Record<string, string> = {}): ChildProcess {
    const e = { ...env, ...extra };
    // through a shell, an argument with spaces (a folder under a name with a space) is quoted
    const quoted = args.map((a) => (/\s/.test(a) && !/"/.test(a) ? `"${a}"` : a));
    return exec.shell
      ? spawn(`"${exec.file}"`, quoted, { cwd, env: e, shell: true, windowsHide: true })
      : spawn(exec.file, args, { cwd, env: e, windowsHide: true });
  }

  function quick(exec: Exec, args: string[]): Promise<{ code: number | null; out: string }> {
    return new Promise((resolve) => {
      const child = start(exec, args);
      let out = '';
      child.stdout?.on('data', (d) => (out += d));
      child.stderr?.on('data', (d) => (out += d));
      child.stdin?.end();
      const timer = setTimeout(() => child.kill(), 15_000);
      child.on('error', () => resolve({ code: -1, out }));
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({ code, out: out.trim() });
      });
    });
  }

  async function detectOne(name: CliName): Promise<CliInfo | null> {
    const exec = which(name);
    if (!exec) return null;
    const v = await quick(exec, ['--version']);
    if (v.code !== 0) return null;
    const version = (/\d+\.\d+\.\d+\S*/.exec(v.out) ?? [v.out.split(/\s+/)[0] ?? ''])[0]!;
    if (name === 'claude') {
      const s = await quick(exec, ['auth', 'status', '--json']);
      let status: { loggedIn?: boolean; authMethod?: string } = {};
      try {
        status = JSON.parse(s.out);
      } catch {
        /* an older CLI: not signed in, as far as we can tell */
      }
      return {
        name,
        label: 'Claude Code',
        version,
        signedIn: status.loggedIn === true,
        method: status.authMethod ?? null,
      };
    }
    const s = await quick(exec, ['login', 'status']);
    const line = s.out.split(/\r?\n/).find((l) => /logged in/i.test(l)) ?? null;
    return {
      name,
      label: 'Codex CLI',
      version,
      signedIn: s.code === 0 && !!line && !/not logged in/i.test(line),
      method: line,
    };
  }

  let cache: { at: number; clis: CliInfo[] } | null = null;
  /** The CLIs installed here, signed in or not; cached a minute. */
  async function detect(refresh = false): Promise<CliInfo[]> {
    if (!refresh && cache && Date.now() - cache.at < 60_000) return cache.clis;
    const clis = (await Promise.all(CLIS.map(detectOne))).filter((c): c is CliInfo => !!c);
    cache = { at: Date.now(), clis };
    return clis;
  }

  type Run = { id: string; root: string; copy: string; child: ChildProcess | null; changes: Change[] | null };
  const runs = new Map<string, Run>();
  const busy = new Set<string>();

  /** Stop a CLI and what it started (on Windows a shim's shell has the CLI as its child). */
  function kill(child: ChildProcess) {
    if (win && child.pid) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
    else child.kill();
  }

  function discard(id: string) {
    const run = runs.get(id);
    if (!run) return;
    runs.delete(id);
    fs.rmSync(run.copy, { recursive: true, force: true });
  }

  /** The project's files, without what it builds or installs, in a new folder made a git repository. */
  function copyProject(root: string): string {
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'frescokit-ai-'));
    fs.cpSync(root, copy, {
      recursive: true,
      filter: (src) => {
        const rel = path.relative(root, src);
        if (!rel) return true;
        const parts = rel.split(path.sep);
        return !parts.some((p) => SKIP.has(p)) && path.basename(src) !== '.env';
      },
    });
    const git = (...args: string[]) => spawnSync('git', args, { cwd: copy, encoding: 'utf8' });
    git('init', '--quiet');
    // the copy's starting point is the index: changes are listed against it, nothing is committed
    git('add', '-A');
    return copy;
  }

  /** What the CLI says it's doing, as short lines for the activity log. */
  function activity(line: string, copy: string): string[] {
    let e: any;
    try {
      e = JSON.parse(line);
    } catch {
      return line.trim() ? [line.trim()] : [];
    }
    const rel = (p: unknown) =>
      typeof p === 'string' ? path.relative(copy, path.resolve(copy, p)).split(path.sep).join('/') : '';
    const short = (s: string) => (s.length > 300 ? `${s.slice(0, 300)}…` : s);
    const out: string[] = [];
    // Claude Code (stream-json)
    if (e.type === 'assistant' && Array.isArray(e.message?.content))
      for (const c of e.message.content) {
        if (c.type === 'text' && c.text?.trim()) out.push(short(c.text.trim()));
        if (c.type === 'tool_use' && String(c.name).startsWith('mcp__')) {
          const [, server, tool] = String(c.name).split('__');
          out.push(`MCP ${server} ${tool ?? ''}`.trim());
        } else if (c.type === 'tool_use')
          // a web search keeps its query and a fetch its address, so the page can show what was looked up (D104)
          out.push(
            `${c.name} ${rel(c.input?.file_path) || c.input?.pattern || c.input?.query || c.input?.url || ''}`.trim(),
          );
      }
    if (e.type === 'result' && e.is_error) throw new AiError(502, 'ai_failed');
    // what the turn used (D115): Claude Code's result, then Codex's turn below
    if (e.type === 'result' && e.usage)
      out.push(
        `usage ${JSON.stringify({
          input:
            (e.usage.input_tokens ?? 0) +
            (e.usage.cache_read_input_tokens ?? 0) +
            (e.usage.cache_creation_input_tokens ?? 0),
          output: e.usage.output_tokens ?? 0,
          ...(typeof e.total_cost_usd === 'number' ? { cost: e.total_cost_usd } : {}),
          ...(e.modelUsage ? { model: Object.keys(e.modelUsage)[0] } : {}),
        })}`,
      );
    // Codex (exec --json)
    if (e.type === 'item.completed' && e.item) {
      if (e.item.type === 'agent_message' && e.item.text) out.push(short(String(e.item.text)));
      if (e.item.type === 'file_change' && Array.isArray(e.item.changes))
        for (const c of e.item.changes) out.push(`${c.kind ?? 'edit'} ${rel(c.path)}`);
      if (e.item.type === 'mcp_tool_call') out.push(`MCP ${e.item.server} ${e.item.tool}`);
      if (e.item.type === 'command_execution' && e.item.command) out.push(`$ ${short(String(e.item.command))}`);
      // its web search (--search, D114): a query searched or a page opened, read like Claude Code's
      if (e.item.type === 'web_search') {
        const url = e.item.action?.url;
        if (e.item.action?.type === 'open_page' && url) out.push(`WebFetch ${url}`);
        else if (e.item.action?.query || (e.item.query && !/^https?:/.test(e.item.query)))
          out.push(`WebSearch ${e.item.action?.query ?? e.item.query}`);
        else if (/^https?:/.test(e.item.query ?? '')) out.push(`WebFetch ${e.item.query}`);
      }
    }
    if (e.type === 'turn.completed' && e.usage)
      out.push(
        `usage ${JSON.stringify({
          input: (e.usage.input_tokens ?? 0) + (e.usage.cached_input_tokens ?? 0),
          output: e.usage.output_tokens ?? 0,
        })}`,
      );
    if (e.type === 'turn.failed' || e.type === 'error') throw new AiError(502, 'ai_failed');
    return out;
  }

  /** The copy's changes against its start, each with its diff and whether Apply may write it. */
  function changes(root: string, copy: string): Change[] {
    const git = (...args: string[]) =>
      spawnSync('git', args, { cwd: copy, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    git('add', '-A', '--intent-to-add');
    const names = git('diff', '--name-status', '--no-renames').stdout.split(/\r?\n/).filter(Boolean);
    return names.map((l) => {
      const [status, file] = l.split('\t') as [string, string];
      const kind = status === 'D' ? 'deleted' : fs.existsSync(path.join(root, file)) ? 'changed' : 'added';
      const diff = git('diff', '--no-color', '--no-renames', '--', file).stdout;
      let reason: Change['reason'];
      if (kind === 'deleted') reason = 'file_delete';
      else if (file === 'core' || file.startsWith('core/') || isReadOnly(root, file)) reason = 'file_core';
      else if (file.split('/').some((p) => SKIP.has(p)) || path.basename(file) === '.env') reason = 'file_forbidden';
      else if (kind === 'added' && !file.startsWith('custom/')) reason = 'file_new_outside_custom';
      return { path: file, kind, allowed: !reason, ...(reason ? { reason } : {}), diff };
    });
  }

  /** The CLI's arguments. The web stays off unless the request asks for it, and then only search and fetch (D104). */
  function argsFor(
    cli: CliName,
    copy: string,
    web = false,
    choice: { model?: string; effort?: string } = {},
    mcp: { claude?: ReturnType<typeof claudeMcp>; codex?: ReturnType<typeof codexMcp> } = {},
    commands = false,
  ): string[] {
    return cli === 'claude'
      ? [
          '-p',
          '--output-format',
          'stream-json',
          '--verbose',
          '--permission-mode',
          'acceptEdits',
          '--allowedTools',
          [
            web ? 'Read,Edit,Write,Glob,Grep,WebSearch,WebFetch' : 'Read,Edit,Write,Glob,Grep',
            ...(commands ? ['Bash'] : []),
            ...(mcp.claude?.allowed ?? []),
          ].join(','),
          '--disallowedTools',
          [...(commands ? [] : ['Bash']), ...(web ? [] : ['WebFetch', 'WebSearch'])].join(',') || 'NotebookEdit',
          // the model and effort picked in the Atelier (D115), checked against Claude Code's own
          ...(choice.model ? ['--model', choice.model] : []),
          ...(choice.effort ? ['--effort', choice.effort] : []),
          // the connectors switched on for this conversation (D115)
          ...(mcp.claude?.args ?? []),
        ]
      : [
          // the web, only when the request allows it (D104): Codex's own live search
          ...(web ? ['--search'] : []),
          'exec',
          '--json',
          ...(choice.model ? ['-m', choice.model] : []),
          ...(choice.effort ? ['-c', `model_reasoning_effort=${choice.effort}`] : []),
          ...(mcp.codex?.args ?? []),
          // not the person's own Codex setup (its MCP servers and plugins start and fail here, its saved
          // reviewer asks for approvals exec cannot give): their sign-in only, no saved session, no approvals
          '--ignore-user-config',
          '--ephemeral',
          '-c',
          'approval_policy=never',
          // without the person's config, Windows needs its sandbox named: the one that needs no setup
          ...(process.platform === 'win32' ? ['-c', 'windows.sandbox=unelevated'] : []),
          '--sandbox',
          'workspace-write',
          '--skip-git-repo-check',
          '-C',
          copy,
          '-',
        ];
  }

  return {
    detect,

    /** A run's working copy, while it is kept (to show an image it made, D114). */
    copyOf: (id: string) => runs.get(id)?.copy ?? null,

    /** Check a request before its job starts: the CLI is here and signed in, the prompt is sane, no run is going. */
    async check(root: string, cli: string, prompt: string) {
      if (!(CLIS as readonly string[]).includes(cli)) throw new AiError(400, 'ai_unknown');
      const info = (await detect()).find((c) => c.name === cli);
      if (!info?.signedIn) throw new AiError(400, 'ai_unavailable');
      if (!prompt.trim() || prompt.length > MAX_PROMPT) throw new AiError(400, 'ai_prompt');
      if (busy.has(root)) throw new AiError(409, 'ai_busy');
    },

    /** Run the CLI in a copy of the project; returns the run and its changes. */
    async run(
      root: string,
      cli: CliName,
      prompt: string,
      log: Log,
      opts: {
        web?: boolean;
        /** The conversation so far, written before the request (D105). */
        context?: string;
        /** An earlier run whose working copy this one carries on (a follow-up, D105). */
        continue?: string | null;
        /** The model and effort picked (D115), checked by harness.ts. */
        model?: string;
        effort?: string;
        /** A skill picked with / (D115), checked by harness.ts. */
        skill?: string;
        /** The connectors switched on (D115), checked by connectors.ts. */
        connectors?: Connector[];
        /** Whether the AI may run commands in its copy (D115). */
        commands?: boolean;
      } = {},
    ): Promise<{ run: string; changes: Change[] }> {
      const exec =
        which(cli) ??
        (() => {
          throw new AiError(400, 'ai_unavailable');
        })();
      busy.add(root);
      const earlier = opts.continue ? runs.get(opts.continue) : undefined;
      const carried = !!earlier && earlier.root === root && !earlier.child;
      const run: Run = carried
        ? earlier!
        : { id: crypto.randomBytes(8).toString('hex'), root, copy: copyProject(root), child: null, changes: null };
      run.changes = null;
      runs.set(run.id, run);
      log(`run ${run.id}`);
      const startedAt = Date.now();
      const conns = opts.connectors ?? [];
      const mcp = cli === 'claude' ? { claude: claudeMcp(conns) } : { codex: codexMcp(conns) };
      try {
        await new Promise<void>((resolve, reject) => {
          const child = start(
            exec,
            argsFor(
              cli,
              run.copy,
              opts.web === true,
              { model: opts.model, effort: opts.effort },
              mcp,
              opts.commands === true,
            ),
            run.copy,
            mcp.codex?.env,
          );
          run.child = child;
          let rest = '';
          let failure: unknown = null;
          const take = (chunk: Buffer) => {
            const lines = (rest + chunk.toString('utf8')).split(/\r?\n/);
            rest = lines.pop() ?? '';
            for (const l of lines)
              try {
                activity(l, run.copy).forEach(log);
              } catch (e) {
                failure = e;
              }
          };
          child.stdout!.on('data', take);
          // the CLI's own diagnostics stay out of the reply: shown only when the run fails
          const stderr: string[] = [];
          child.stderr!.on('data', (d: Buffer) =>
            stderr.push(
              ...d
                .toString('utf8')
                .split(/\r?\n/)
                .filter((l) => l.trim()),
            ),
          );
          const failed = () => stderr.slice(-12).forEach((l) => log(l));
          const timer = setTimeout(() => {
            run.child = null;
            kill(child);
          }, TIME_LIMIT);
          child.on('error', (e) => reject(e));
          child.on('close', (code, signal) => {
            clearTimeout(timer);
            if (rest.trim())
              try {
                activity(rest, run.copy).forEach(log);
              } catch (e) {
                failure = e;
              }
            if (run.child === null) return reject(new AiError(499, 'ai_stopped'));
            if (!signal && !failure && code === 0) return resolve();
            failed();
            reject(failure ?? new AiError(502, 'ai_failed'));
          });
          child.stdin!.end(withSkill(cli, opts.skill, promptFor(prompt, opts.context, opts.commands === true)));
        });
        run.child = null;
        // Codex saves its images in its own folder: those made during the run join the copy (D115)
        if (cli === 'codex') bringCodexImages(run.copy, startedAt);
        run.changes = changes(root, run.copy);
        return { run: run.id, changes: run.changes };
      } catch (e) {
        // a follow-up that fails keeps the copy: the earlier turns' changes are still on it
        if (carried) {
          run.child = null;
          run.changes = changes(root, run.copy);
        } else discard(run.id);
        throw e;
      } finally {
        mcp.claude?.cleanup();
        busy.delete(root);
      }
    },

    /** A run's changes, while its copy is kept (a conversation reopened, D105). */
    changesOf(id: string): Change[] | null {
      const run = runs.get(id);
      return run && !run.child ? (run.changes ?? changes(run.root, run.copy)) : null;
    },

    /**
     * Sign a CLI in with its own login (D108): Claude Code with the Claude subscription, Codex with
     * ChatGPT, never an API key. It opens the browser; what it prints (an address to open when it
     * cannot) goes to the log. Ends when the CLI does, within five minutes.
     */
    async login(cli: string, log: Log): Promise<{ signedIn: boolean }> {
      if (!(CLIS as readonly string[]).includes(cli)) throw new AiError(400, 'ai_unknown');
      const exec =
        which(cli) ??
        (() => {
          throw new AiError(400, 'ai_not_installed');
        })();
      const args = cli === 'claude' ? ['auth', 'login', '--claudeai'] : ['login'];
      await new Promise<void>((resolve) => {
        const child = start(exec, args);
        const out = (d: Buffer) =>
          d
            .toString('utf8')
            .split(/\r?\n/)
            .filter((l) => l.trim())
            .forEach((l) => log(l.trim()));
        child.stdout?.on('data', out);
        child.stderr?.on('data', out);
        child.stdin?.end();
        const timer = setTimeout(() => kill(child), 5 * 60_000);
        child.on('error', () => resolve());
        child.on('close', () => {
          clearTimeout(timer);
          resolve();
        });
      });
      const info = (await detect(true)).find((c) => c.name === cli);
      return { signedIn: !!info?.signedIn };
    },

    /** Stop a run that is still working. */
    cancel(id: string) {
      const run =
        runs.get(id) ??
        (() => {
          throw new AiError(404, 'ai_run_unknown');
        })();
      const child = run.child;
      run.child = null;
      if (child) kill(child);
    },

    /** Write the chosen files the rules allow into the project, then drop the copy. */
    apply(root: string, id: string, files: string[]): { applied: string[] } {
      const run = runs.get(id);
      if (!run || run.root !== root || !run.changes) throw new AiError(404, 'ai_run_unknown');
      const applied: string[] = [];
      for (const c of run.changes)
        if (c.allowed && files.includes(c.path)) {
          writeFile(root, c.path, fs.readFileSync(path.join(run.copy, c.path), 'utf8'));
          applied.push(c.path);
        }
      discard(id);
      return { applied };
    },

    discard,
  };
}
export type Ai = ReturnType<typeof createAi>;
