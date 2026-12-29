/*
 * Codex, live (DECISIONS.md D208): `codex app-server`, the protocol of its own apps, in place of `codex exec`. Its
 * words come as it writes them, it reads a message while it works, and it asks before a command. What it says is
 * turned into the lines of `codex exec --json`, so everything that reads those (the review, the usage, the limits, the
 * helpers) is the same for both ways.
 *
 * OpenAI calls it experimental: anything unexpected before the request has started leaves it `unready`, and the caller
 * goes back to `codex exec`.
 */
import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { PassThrough, Writable } from 'node:stream';

/** The first version this was tried with. */
export const LIVE_FROM = '0.179.0';
/** How long it has to be ready, and to leave once it is done. */
const READY = 30_000;
const LEAVE = 3_000;

type Asked = {
  /**
   * The person's word on a command, as it would run; `whole` when that is all of what it does, run in its folder;
   * `powershell` when that shell runs it.
   */
  command(command: string, whole: boolean, powershell: boolean): Promise<boolean>;
  /** Whether a file is one of its folder. */
  inside(file: string): boolean;
};
export type LiveChild = ChildProcess & {
  /** Why it could not start this way: nothing was asked of the AI yet. */
  unready?: string;
  /** Settled once it hears messages, or never will. */
  opened: Promise<void>;
  /** A message for the turn at work; false when it is over. */
  tell(text: string): boolean;
};

type Params = {
  cwd: string;
  sandbox: string;
  model?: string;
  effort?: string;
  tier?: string;
  resume?: string;
  images: string[];
  ephemeral: boolean;
  /** Without the person's own Codex setup. */
  apart: boolean;
};
/** The command line of `codex exec`, said the other way; null when it holds something not known here. */
export function liveArgs(args: string[]): { args: string[]; params: Params } | null {
  const config: string[] = [];
  const p: Params = { cwd: '', sandbox: 'read-only', images: [], ephemeral: false, apart: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (['exec', '--json', '--skip-git-repo-check', '-'].includes(a)) continue;
    if (a === '--search') config.push('-c', 'web_search=live');
    else if (a === '--ephemeral') p.ephemeral = true;
    else if (a === '--ignore-user-config') p.apart = true;
    else if (a === '-C') p.cwd = args[++i]!;
    else if (a === '-m') p.model = args[++i]!;
    else if (a === '-i') p.images.push(args[++i]!);
    else if (a === '--sandbox') p.sandbox = args[++i]!;
    else if (a === 'resume') p.resume = args[++i]!;
    else if (a === '-c') {
      const [, key, value] = /^([^=]+)=([\s\S]*)$/.exec(args[++i]!) ?? [];
      if (key === 'model_reasoning_effort') p.effort = value;
      else if (key === 'service_tier') p.tier = value;
      else if (key !== 'approval_policy') config.push('-c', args[i]!);
    } else return null;
  }
  // its folder is on the command line, which finds it again if the platform dies
  return { args: ['-C', p.cwd, 'app-server', ...config], params: p };
}

/**
 * The person's own settings that change nothing here once those below are said again: only how their Codex looks, or
 * what a request always gives. With any other (another provider, a profile), `codex exec` can leave them out and this
 * cannot.
 */
const KNOWN = new Set([
  ...['model', 'model_reasoning_effort', 'model_reasoning_summary', 'model_verbosity', 'service_tier', 'personality'],
  ...['notify', 'desktop', 'marketplaces', 'plugins', 'mcp_servers', 'windows', 'projects', 'notice', 'tui', 'history'],
  ...['analytics', 'hide_agent_reasoning', 'show_raw_agent_reasoning', 'file_opener', 'check_for_update_on_startup'],
  ...['approval_policy', 'sandbox_mode', 'web_search', 'cli_auth_credentials_store', 'mcp_oauth_credentials_store'],
]);

/** The computer's own shells: a program of that name in the project is not one. */
const SHELLS =
  /^"?(?:[a-z]:[\\/]+windows[\\/]+(?:system32|sysnative)[\\/]+windowspowershell[\\/]+v1\.0[\\/]+powershell\.exe|[a-z]:[\\/]+program files[\\/]+powershell[\\/]+\d+[\\/]+pwsh\.exe|\/(?:usr\/)?bin\/(?:ba|z)?sh)"? (?:-NoProfile )?(?:-Command|-l?c) ([\s\S]+)$/i;
/** What a shell was given to run, out of the line that starts the shell; null when it is not said for certain. */
export function shellLine(line: string): string | null {
  const given = SHELLS.exec(line)?.[1];
  if (!given) return null;
  if (/^'[^']*'$/.test(given)) return given.slice(1, -1);
  if (/^"(?:[^"\\]|\\[\s\S])*"$/.test(given)) return given.slice(1, -1).replace(/\\(["\\$`])/g, '$1');
  return /^[\w./:=-]+$/.test(given) ? given : null;
}

/** Whether a path is inside a folder, links followed: what is written there stays there. */
export function isInside(folder: string, file: string): boolean {
  const real = (p: string): string => {
    try {
      return fs.realpathSync.native(p);
    } catch {
      const up = path.dirname(p);
      return up === p ? p : path.join(real(up), path.basename(p));
    }
  };
  // a stream of a file, or a device, is no file of the folder
  if (path.basename(file).includes(':')) return false;
  const rel = path.relative(real(folder), real(path.resolve(folder, file)));
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return false;
  // what git and Codex themselves are set by would have them run something, later and unasked
  return !rel.split(/[\\/]/).some((p) => /^\.(?:git|codex)$/i.test(p.replace(/[. ]+$/, '')));
}

const snake = (s: string) => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/** An item, as `codex exec` says it; null for what it does not say. */
function itemOf(x: any): object | null {
  if (x.type === 'agentMessage') return { type: 'agent_message', text: x.text };
  if (x.type === 'commandExecution')
    return {
      ...{ type: 'command_execution', command: x.command, exit_code: x.exitCode },
      aggregated_output: x.aggregatedOutput ?? '',
    };
  if (x.type === 'fileChange')
    return {
      type: 'file_change',
      changes: x.status === 'completed' ? x.changes.map((c: any) => ({ path: c.path, kind: c.kind?.type })) : [],
    };
  if (x.type === 'mcpToolCall') return { type: 'mcp_tool_call', server: x.server, tool: x.tool };
  if (x.type === 'webSearch')
    return { type: 'web_search', query: x.query, action: x.action && { ...x.action, type: snake(x.action.type) } };
  if (x.type === 'collabAgentToolCall')
    return { type: 'collab_tool_call', tool: snake(x.tool), receiver_thread_ids: x.receiverThreadIds };
  // its newer helpers, which say when they start
  if (x.type === 'subAgentActivity' && x.kind === 'started')
    return { type: 'collab_tool_call', tool: 'spawn_agent', receiver_thread_ids: [x.agentThreadId] };
  return null;
}

/**
 * `codex app-server`, started, as if it were `codex exec`: the request is what its input is given, once closed; it says
 * the same lines, and ends when the request has.
 */
export function codexLive(
  child: ChildProcess,
  p: Params,
  asked: Asked | null,
  kill: (child: ChildProcess) => void,
): LiveChild {
  const out = new PassThrough();
  const errors = new PassThrough();
  const live = new EventEmitter() as LiveChild;
  let prompt = '';
  let given: (text: string) => void;
  const request = new Promise<string>((r) => (given = r));
  const stdin = new Writable({
    write: (chunk, _e, done) => {
      prompt += String(chunk);
      done();
    },
    final: (done) => {
      given(prompt);
      done();
    },
  });
  Object.assign(live, { stdout: out, stderr: errors, stdin, pid: child.pid, kill: () => child.kill() });
  Object.defineProperty(live, 'exitCode', { get: () => child.exitCode });
  const say = (e: object) => out.write(`${JSON.stringify(e)}\n`);

  let n = 0;
  const waits = new Map<number, { ok(r: any): void; no(e: Error): void }>();
  const write = (m: object) => child.stdin!.writable && child.stdin!.write(`${JSON.stringify(m)}\n`);
  const send = (method: string, params: object) =>
    new Promise<any>((ok, no) => {
      waits.set(++n, { ok, no });
      write({ id: n, method, params });
    });

  let ready = false;
  let open: () => void;
  live.opened = new Promise((r) => (open = r));
  let thread = '';
  let turn = '';
  /** Said while no turn could take it: the next one starts with it. */
  const more: string[] = [];
  /** Messages on their way to the turn at work, whose answer is not there yet. */
  let flying = 0;
  /** How the last turn ended, until what follows is known. */
  let ended: any = null;
  let code: number | null = null;
  let usage: any;
  const changes = new Map<string, any[]>();

  const finish = (exit: number) => {
    if (code !== null) return;
    code = exit;
    child.stdin!.end();
    setTimeout(() => child.exitCode === null && kill(child), LEAVE).unref();
  };
  const text = (t: string) => ({ type: 'text', text: t, text_elements: [] });
  const begin = async (input: object[]) => {
    ended = null;
    turn = (await send('turn/start', { threadId: thread, input })).turn.id;
    // what came while it started
    for (const t of more.splice(0)) pass(t);
  };
  const broke = (e: Error) => {
    if (code !== null) return;
    say({ type: 'turn.failed', error: { message: e.message } });
    finish(1);
  };
  /** The turn is over, and so is the request, unless something was said that it did not read. */
  const conclude = () => {
    if (!ended || flying) return;
    if (ended.status === 'completed' && more.length) return void begin(more.splice(0).map(text)).catch(broke);
    if (ended.status !== 'completed')
      return broke(new Error(ended.error?.message ?? 'The turn ended before its answer.'));
    say({
      type: 'turn.completed',
      usage: { input_tokens: usage?.inputTokens ?? 0, output_tokens: usage?.outputTokens ?? 0 },
    });
    finish(0);
  };
  const pass = (t: string) => {
    flying++;
    send('turn/steer', { threadId: thread, expectedTurnId: turn, input: [text(t)] })
      // it had just ended
      .catch(() => void more.push(t))
      .finally(() => {
        flying--;
        conclude();
      });
  };
  live.tell = (t) => {
    // not before it has started: it may have to start another way
    if (!ready || code !== null || !child.stdin!.writable) return false;
    if (turn && !ended) pass(t);
    else more.push(t);
    return true;
  };

  /** What it asks: each gets an answer, or it would wait for ever. */
  const answer = async (method: string, x: any): Promise<object> => {
    if (method === 'item/commandExecution/requestApproval') {
      const line = typeof x.command === 'string' ? x.command : '';
      // what it would type in a program at work is not said
      if (!line || x.kind === 'writeStdin') return { decision: 'decline' };
      const plain = shellLine(line);
      const at = path.resolve(p.cwd, String(x.cwd ?? p.cwd));
      const home = path.relative(p.cwd, at) === '';
      const whole = plain !== null && home;
      const powershell = home && /^"?[^"]*(?:powershell|pwsh)\.exe"? /i.test(line);
      const shown = home ? (plain ?? line) : `cd "${at}"\n${plain ?? line}`;
      const yes = await asked?.command(whole ? plain! : shown, whole, whole && powershell);
      return { decision: yes ? 'accept' : 'decline' };
    }
    if (method === 'item/fileChange/requestApproval') {
      // allowed, a change is made with no sandbox: only in its folder, and only one whose files are known
      const files = (changes.get(x.itemId) ?? []).flatMap((c) => [c.path, c.kind?.move_path]).filter(Boolean);
      return { decision: files.length && !x.grantRoot && files.every((f) => asked?.inside(f)) ? 'accept' : 'decline' };
    }
    if (method === 'item/permissions/requestApproval') return { permissions: {}, scope: 'turn' };
    if (method === 'item/tool/requestUserInput') return { answers: {} };
    if (method === 'mcpServer/elicitation/request') return { action: 'decline', content: null, _meta: null };
    throw new Error('Not available here.');
  };

  const take = (m: any) => {
    if (m.method === undefined) {
      const w = waits.get(m.id);
      waits.delete(m.id);
      if (m.error) w?.no(new Error(String(m.error.message ?? 'It refused.')));
      else w?.ok(m.result);
      return;
    }
    const x = m.params ?? {};
    if (m.id !== undefined) {
      void answer(m.method, x).then(
        (result) => write({ id: m.id, result }),
        (e) => write({ id: m.id, error: { code: -32601, message: e.message } }),
      );
      return;
    }
    // any word shows that it is alive
    out.write('\n');
    // what a patch would change is known before it is asked, a helper's too
    if (x.item?.type === 'fileChange' && m.method === 'item/started') changes.set(x.item.id, x.item.changes);
    if (x.item && m.method === 'item/completed') changes.delete(x.item.id);
    // a helper's thread has its own
    if (!thread || x.threadId !== thread) return;
    if (m.method === 'turn/started') turn = x.turn.id;
    else if (m.method === 'item/started') {
      if (x.item.type === 'agentMessage')
        say({ type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'text' } } });
      else if (['commandExecution', 'mcpToolCall'].includes(x.item.type))
        say({ type: 'item.started', item: itemOf(x.item) });
    } else if (m.method === 'item/agentMessage/delta')
      say({
        type: 'stream_event',
        event: { type: 'content_block_delta', delta: { type: 'text_delta', text: x.delta } },
      });
    else if (m.method === 'item/completed') {
      const item = itemOf(x.item);
      if (item) say({ type: 'item.completed', item });
    } else if (m.method === 'turn/plan/updated')
      say({
        type: 'item.updated',
        item: {
          type: 'todo_list',
          items: x.plan.map((s: any) => ({ text: s.step, completed: s.status === 'completed' })),
        },
      });
    else if (m.method === 'thread/tokenUsage/updated') usage = x.tokenUsage.total;
    // it tries again by itself; when it gives up, its turn says so
    else if (m.method === 'error' && x.willRetry)
      say({ type: 'error', message: [x.error.message, x.error.additionalDetails].filter(Boolean).join(' ') });
    else if (m.method === 'turn/completed' && x.turn.id === turn) {
      ended = x.turn;
      conclude();
    }
  };

  const off = (why: string) => {
    if (ready || live.unready) return;
    live.unready = why;
    if (child.exitCode === null) kill(child);
  };
  const late = setTimeout(() => off('late'), READY);
  child.stdin!.on('error', () => {});
  child.stderr!.pipe(errors);
  readline.createInterface({ input: child.stdout! }).on('line', (l) => {
    let m: any;
    try {
      m = JSON.parse(l);
    } catch {
      return;
    }
    try {
      take(m);
    } catch (e) {
      // its protocol is not the one known here
      if (ready) broke(e as Error);
      else off(String(e));
    }
  });
  child.on('error', (e) => live.emit('error', e));
  child.on('close', (exit, signal) => {
    clearTimeout(late);
    open();
    if (!ready) live.unready ??= 'closed';
    for (const w of waits.values()) w.no(new Error('It ended.'));
    // after its last words are read
    out.end();
    out.on('end', () => live.emit('close', code ?? (exit || 1), code === null ? signal : null));
  });

  const setup = async () => {
    const clientInfo = { name: 'craeftware', title: 'Cræftware', version: '1' };
    await send('initialize', { clientInfo });
    write({ method: 'initialized' });
    /*
     * Its folder is not trusted: without a word, starting a thread there trusts it, for good, in the person's own
     * settings, and what the project says of Codex (servers, hooks) would run, unasked and outside its sandbox.
     */
    const untrusted = { trust_level: 'untrusted' };
    const projects: Record<string, object> = { [path.resolve(p.cwd)]: untrusted };
    const config: Record<string, unknown> = { projects };
    let { model, effort } = p;
    if (p.apart) {
      const { layers } = await send('config/read', { includeLayers: true, cwd: p.cwd });
      const own = Object.assign({}, ...layers.filter((l: any) => l.name.type === 'user').map((l: any) => l.config));
      const other = Object.keys(own).find((k) => !KNOWN.has(k));
      if (other) throw new Error(`own setting ${other}`);
      config.notify = [];
      // a copy may be known by its project, trusted for the person's own use
      for (const name of Object.keys(own.projects ?? {})) projects[name] = untrusted;
      for (const name of Object.keys(own.plugins ?? {}))
        config.plugins = { ...(config.plugins ?? {}), [name]: { enabled: false } };
      for (const name of Object.keys(own.mcp_servers ?? {})) {
        if (!/^[\w-]+$/.test(name)) throw new Error('own server');
        config[`mcp_servers.${name}.enabled`] = false;
      }
      if (!model || !effort) {
        const { data } = await send('model/list', {});
        const m = data.find((x: any) => (model ? x.model === model : x.isDefault));
        // the model picked is not in its list: it says what it makes of it
        if (!m && !model) throw new Error('no model');
        model ??= m.model;
        effort ??= m?.defaultReasoningEffort;
      }
    }
    if (effort) config.model_reasoning_effort = effort;
    const settings = {
      ...{ cwd: p.cwd, sandbox: p.sandbox, config, model },
      approvalPolicy: asked ? 'untrusted' : 'never',
      ...(p.tier || p.apart ? { serviceTier: p.tier ?? 'default' } : {}),
    };
    if (!p.resume) return send('thread/start', { ...settings, ephemeral: p.ephemeral });
    return send('thread/resume', { ...settings, threadId: p.resume, excludeTurns: true }).catch((e) => {
      // its session is gone: not a fault of this way of running it
      ready = true;
      errors.write(`Error: thread/resume failed: ${e.message}\n`);
      finish(1);
      return null;
    });
  };
  setup()
    .then(async (r) => {
      if (!r || live.unready) return;
      thread = r.thread.id;
      ready = true;
      open();
      clearTimeout(late);
      say({ type: 'thread.started', thread_id: thread });
      await begin([text(await request), ...p.images.map((i) => ({ type: 'localImage', path: i }))]).catch(broke);
    })
    .catch((e) => off(String(e?.message ?? e)));
  return live;
}
