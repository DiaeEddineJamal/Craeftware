// Codex's live protocol, pretended (D208): `codex app-server` over the pretend `codex exec`, so every test of Codex
// goes through it. What only this way can do (words as they come, a message while it works, a question) is asked for
// in the request: `live says`, `live waits`, `live runs <command>`, `live patches <file>`.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const kept = (name) => path.join(import.meta.dirname, name);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function live(args) {
  const config = args.slice(3);
  const write = (m) => process.stdout.write(`${JSON.stringify(m)}\n`);
  let n = 0;
  const asked = new Map();
  const ask = (method, params) =>
    new Promise((r) => {
      asked.set(++n, r);
      write({ id: n, method, params });
    });
  let at;
  let threadId;
  let turn;
  /** What was said to the turn at work. */
  let steered = [];
  const tell = (method, params) => write({ method, params: { threadId, ...params } });
  const item = (x) => {
    const id = crypto.randomUUID();
    tell('item/started', { item: { id, ...x } });
    return { id, done: (more = {}) => tell('item/completed', { item: { id, ...x, ...more } }) };
  };
  const says = async (text, slowly) => {
    const it = item({ type: 'agentMessage', text: '' });
    for (const w of slowly ? text.split(/(?<= )/) : [text]) {
      tell('item/agentMessage/delta', { itemId: it.id, delta: w });
      if (slowly) await wait(250);
    }
    it.done({ text });
  };

  /** What `codex exec` says, said this way. */
  const camel = {
    agent_message: (x) => ({ type: 'agentMessage', text: x.text }),
    command_execution: (x) => ({
      ...{ type: 'commandExecution', command: x.command, exitCode: x.exit_code, status: 'completed' },
      aggregatedOutput: x.aggregated_output,
    }),
    file_change: (x) => ({
      ...{ type: 'fileChange', status: 'completed' },
      changes: x.changes.map((c) => ({ path: c.path, kind: { type: c.kind }, diff: '' })),
    }),
    mcp_tool_call: (x) => ({ type: 'mcpToolCall', server: x.server, tool: x.tool }),
    web_search: (x) => ({
      ...{ type: 'webSearch', query: x.query },
      action: x.action && { ...x.action, type: x.action.type.replace(/_(\w)/g, (_, c) => c.toUpperCase()) },
    }),
    collab_tool_call: (x) => ({
      ...{ type: 'collabAgentToolCall', tool: x.tool.replace(/_(\w)/g, (_, c) => c.toUpperCase()) },
      receiverThreadIds: x.receiver_thread_ids,
    }),
  };
  const run = (prompt, images) =>
    new Promise((resolve) => {
      const line = [
        ...(config.includes('web_search=live') ? ['--search'] : []),
        ...['exec', '--json'],
        ...(at.model && at.model !== 'gpt-default' ? ['-m', at.model] : []),
        ...(at.config?.model_reasoning_effort && at.config.model_reasoning_effort !== 'medium'
          ? ['-c', `model_reasoning_effort=${at.config.model_reasoning_effort}`]
          : []),
        ...(at.serviceTier && at.serviceTier !== 'default' ? ['-c', `service_tier=${at.serviceTier}`] : []),
        ...config.filter((a, i) => a !== 'web_search=live' && config[i + 1] !== 'web_search=live'),
        ...images.flatMap((i) => ['-i', i]),
        ...(at.config?.notify ? ['--ignore-user-config'] : []),
        ...(at.ephemeral ? ['--ephemeral'] : []),
        ...['-c', `approval_policy=${at.approvalPolicy}`],
        ...['--sandbox', at.sandbox, '--skip-git-repo-check', '-C', at.cwd],
        ...(at.resumed ? ['resume', at.resumed] : []),
        '-',
      ];
      const child = spawn(process.execPath, [kept('codex.mjs'), ...line], {
        stdio: ['pipe', 'pipe', 'inherit'],
        env: { ...process.env, FAKE_THREAD: threadId, FAKE_LIVE: '1' },
      });
      let failure;
      let ended = false;
      readline.createInterface({ input: child.stdout }).on('line', (l) => {
        const e = JSON.parse(l);
        if (e.type === 'item.started' && camel[e.item.type])
          tell('item/started', { item: { id: 'x', ...camel[e.item.type](e.item) } });
        if ((e.type === 'item.updated' || e.type === 'item.completed') && e.item.type === 'todo_list')
          tell('turn/plan/updated', {
            plan: e.item.items.map((x) => ({ step: x.text, status: x.completed ? 'completed' : 'pending' })),
          });
        else if (e.type === 'item.completed' && camel[e.item.type]) item(camel[e.item.type](e.item)).done();
        if (e.type === 'turn.completed') {
          ended = true;
          const { input_tokens: inputTokens, output_tokens: outputTokens } = e.usage;
          tell('thread/tokenUsage/updated', { tokenUsage: { total: { inputTokens, outputTokens } } });
        }
        if (e.type === 'error') tell('error', { error: { message: e.message }, willRetry: true });
        if (e.type === 'turn.failed') failure = e.error;
      });
      child.on('close', () => resolve(failure ?? (ended ? null : { message: 'stream disconnected' })));
      child.stdin.end(prompt);
    });

  const work = async (id, input) => {
    const text = input.map((x) => x.text ?? '').join('\n');
    const images = input.flatMap((x) => (x.type === 'localImage' ? [x.path] : []));
    tell('turn/started', { turn: { id } });
    const own = text.includes('The request:\n') ? text.slice(text.lastIndexOf('The request:\n') + 13) : text;
    let error = null;
    if (/live (says|waits|runs|patches)/.test(own)) {
      // `… @ <folder>`: in another one
      const [, command, there = '.'] = /live runs (.+?)(?: @ (.+))?$/m.exec(own) ?? [];
      const [, file] = /live patches (.+)/.exec(own) ?? [];
      if (own.includes('live says')) await says('one two three four five six', true);
      if (own.includes('live waits')) {
        await says('waiting');
        for (let i = 0; i < 100 && !steered.length; i++) await wait(100);
        await says(`read: ${steered.join(' + ')}`);
      }
      if (command) {
        const line = `"C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -Command '${command}'`;
        const it = item({ type: 'commandExecution', command: line, status: 'inProgress' });
        const { decision } = await ask('item/commandExecution/requestApproval', {
          ...{ threadId, turnId: id, itemId: it.id, kind: 'command', command: line },
          cwd: path.resolve(at.cwd, there),
        });
        it.done({ aggregatedOutput: '', exitCode: decision === 'accept' ? 0 : null });
        await says(`${command}: ${decision}`);
      }
      if (file) {
        const change = [{ path: path.resolve(at.cwd, file), kind: { type: 'add' }, diff: 'x' }];
        const it = item({ type: 'fileChange', changes: change, status: 'inProgress' });
        const { decision } = await ask('item/fileChange/requestApproval', { threadId, turnId: id, itemId: it.id });
        if (decision === 'accept') fs.writeFileSync(change[0].path, 'x\n');
        it.done({ status: decision === 'accept' ? 'completed' : 'declined' });
        await says(`${file}: ${decision}`);
      }
      tell('thread/tokenUsage/updated', { tokenUsage: { total: { inputTokens: 5, outputTokens: 5 } } });
    } else {
      error = await run(text, images);
      // a later turn of the same thread goes on from it
      at.resumed = threadId;
      // read at its next call to its model
      while (!error && steered.length) error = await run(steered.splice(0).join('\n'), []);
    }
    turn = null;
    tell('turn/completed', { turn: { id, status: error ? 'failed' : 'completed', error } });
  };

  const answers = {
    initialize: () => ({}),
    'config/read': () => {
      const own = kept('codex-config.json');
      return {
        layers: [
          { name: { type: 'user' }, config: fs.existsSync(own) ? JSON.parse(fs.readFileSync(own, 'utf8')) : {} },
        ],
      };
    },
    'model/list': () => ({ data: [{ model: 'gpt-default', isDefault: true, defaultReasoningEffort: 'medium' }] }),
    'thread/start': (p) => {
      at = p;
      threadId = crypto.randomUUID();
      return { thread: { id: threadId } };
    },
    'thread/resume': (p) => {
      if (!fs.existsSync(path.join(import.meta.dirname, 'sessions', `${p.threadId}.json`)))
        throw new Error(`no rollout found for thread id ${p.threadId}`);
      at = { ...p, resumed: p.threadId };
      threadId = p.threadId;
      return { thread: { id: threadId } };
    },
    'turn/start': (p) => {
      turn = crypto.randomUUID();
      steered = [];
      const id = turn;
      setImmediate(() => void work(id, p.input));
      return { turn: { id } };
    },
    'turn/steer': (p) => {
      if (p.expectedTurnId !== turn) throw new Error('no active turn to steer');
      steered.push(p.input[0].text);
      return { turnId: turn };
    },
  };
  return new Promise((resolve) => {
    const input = readline.createInterface({ input: process.stdin });
    input.on('line', (l) => {
      const m = JSON.parse(l);
      if (m.method === undefined) return asked.get(m.id)?.(m.result);
      if (m.id === undefined) return;
      try {
        if (m.method === 'thread/start')
          fs.writeFileSync(kept('live.json'), JSON.stringify({ args, params: m.params }));
        write({ id: m.id, result: answers[m.method](m.params) });
      } catch (e) {
        write({ id: m.id, error: { code: -32600, message: e.message } });
      }
    });
    input.on('close', () => {
      resolve();
      process.exit(0);
    });
  });
}
