// A fake Codex CLI for tests (DECISIONS.md D69): answers the status calls and, in exec mode, edits a
// file and reports it as JSON events, like the real one. Never calls an AI.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { chat, isChat } from './chat.mjs';
import { live } from './codex-live.mjs';
import { review } from './review.mjs';

// top-level switches (--search) come before the command, as with the real one
const searching = process.argv.includes('--search');
const args = process.argv.slice(2).filter((a) => a !== '--search');
const say = (e) => process.stdout.write(JSON.stringify(e) + '\n');
if (args[0] === '--version') {
  console.log('codex-cli 9.9.9');
} else if (args[0] === 'login' && args[1] === 'status') {
  if (process.env.FAKE_AI_SIGNED_OUT) {
    console.log('Not logged in');
    process.exit(1);
  }
  console.log('Logged in using ChatGPT');
} else if (args[2] === 'app-server' && !process.env.FAKE_CODEX_NO_LIVE) {
  await live(args);
} else if (args[0] === 'exec') {
  /*
   * Its sessions (D141), as the real one treats them: `-C` and `--sandbox` count only before `resume`; without
   * them a resumed session works in its first folder, read only. What it reports is the whole session's use,
   * and its session file in CODEX_HOME says what its last call held.
   */
  const at = args.indexOf('resume');
  const own = at < 0 ? args : args.slice(0, at);
  const resumeId = at < 0 ? null : args[at + 1];
  const file = (id) => path.join(import.meta.dirname, 'sessions', `${id}.json`);
  if (resumeId && !fs.existsSync(file(resumeId))) {
    process.stderr.write(`Error: thread/resume failed: no rollout found for thread id ${resumeId}\n`);
    process.exit(1);
  }
  const known = resumeId ? JSON.parse(fs.readFileSync(file(resumeId), 'utf8')) : null;
  const cwd = own.includes('-C') ? own[own.indexOf('-C') + 1] : known.cwd;
  const sandbox = own.includes('--sandbox') ? own[own.indexOf('--sandbox') + 1] : 'read-only';
  const session = known ?? {
    id: process.env.FAKE_THREAD ?? crypto.randomUUID(),
    cli: 'codex',
    cwd,
    messages: [],
    args: [],
  };
  const finish = () => {
    const calls = session.messages.length;
    if (process.env.CODEX_HOME) {
      const rollout = path.join(process.env.CODEX_HOME, 'sessions', '2026', `rollout-x-${session.id}.jsonl`);
      const info = { last_token_usage: { input_tokens: 700 + calls } };
      fs.mkdirSync(path.dirname(rollout), { recursive: true });
      fs.appendFileSync(rollout, JSON.stringify({ type: 'event_msg', payload: { type: 'token_count', info } }) + '\n');
    }
    say({ type: 'turn.completed', usage: { input_tokens: 1000 * calls, output_tokens: 10 * calls } });
  };
  let prompt = '';
  process.stdin.on('data', (d) => (prompt += d));
  process.stdin.on('end', async () => {
    // the history import's summary (D127): facts, and which CLI's sessions it was given
    if (prompt.startsWith('List at most 8 one-line facts')) {
      const saw = ['CLAUDE-SESSION', 'CODEX-SESSION'].filter((m) => prompt.includes(m)).join('+') || 'nothing';
      say({ type: 'item.completed', item: { type: 'agent_message', text: `1. codex saw ${saw}` } });
      say({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } });
      return;
    }
    // another AI's changes to review (D189), with the same answers from either
    if (prompt.startsWith('Review the changes below')) return review('codex', args, prompt, say);
    session.messages.push(prompt);
    session.args.push(args);
    const history = session.messages.join('\n');
    if (!args.includes('--ephemeral')) {
      fs.mkdirSync(path.dirname(file(session.id)), { recursive: true });
      const part = path.join(import.meta.dirname, `${session.id}.part`);
      fs.writeFileSync(part, JSON.stringify(session));
      // Windows refuses while the test reads it: a moment later it can
      for (let n = 0; ; n++)
        try {
          fs.renameSync(part, file(session.id));
          break;
        } catch (e) {
          if (n === 100) throw e;
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
        }
    }
    say({ type: 'thread.started', thread_id: session.id });
    // a picture, where the real one keeps those of this thread (D202)
    if (/The request:\n(.*\n)*draw a camel|^draw a camel/.test(prompt) && process.env.CODEX_HOME) {
      const pictures = path.join(process.env.CODEX_HOME, 'generated_images', session.id);
      fs.mkdirSync(pictures, { recursive: true });
      fs.writeFileSync(path.join(pictures, 'camel.png'), 'a camel');
    }
    if (sandbox === 'read-only') {
      say({ type: 'item.completed', item: { type: 'agent_message', text: 'read only: nothing written' } });
      return finish();
    }
    // its usage limit (D154), as the real one says it
    if (prompt.includes('codex is at its limit')) {
      const message = "You've hit your usage limit. Try again later.";
      say({ type: 'error', message });
      say({ type: 'turn.failed', error: { message } });
      process.exit(1);
    }
    // a cut it gets over, or not (D205)
    if (prompt.includes('the network drops'))
      say({ type: 'error', message: 'Reconnecting... 1/5 (stream disconnected before completion)' });
    if (prompt.includes('the network drops for good')) process.exit(0);
    // the variables it was started with (D136): `show vars A,B` gives each value, or none
    const vars = /show vars ([A-Za-z0-9_,]+)/.exec(prompt);
    if (vars)
      say({
        type: 'item.completed',
        item: {
          type: 'agent_message',
          text: `vars: ${vars[1]
            .split(',')
            .map((n) => `${n}=${process.env[n] ?? 'none'}`)
            .join(' ')}`,
        },
      });
    // a chat, with no project (D198)
    if (isChat(history)) {
      const { written, said } = await chat(prompt, args, cwd);
      if (written.length)
        say({
          type: 'item.completed',
          item: { type: 'file_change', changes: written.map((p) => ({ path: p, kind: 'add' })) },
        });
      for (const text of said) say({ type: 'item.completed', item: { type: 'agent_message', text } });
      return finish();
    }
    // a project from scratch (D126): neutral rules; it writes one file of its own
    if (!fs.existsSync(path.join(cwd, 'core', 'manifest.json'))) {
      if (!history.includes('You are working on the project in this folder')) process.exit(3);
      fs.writeFileSync(path.join(cwd, 'codex.txt'), 'from codex\n');
      say({ type: 'item.completed', item: { type: 'agent_message', text: 'scratch rules' } });
      say({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } });
      return;
    }
    if (!history.includes('You are changing a Craeftware client project')) process.exit(3);
    // the real one, with the person's own config, warns about approvals and fails to start their MCP servers (D114)
    if (!args.includes('--ignore-user-config') || !args.includes('approval_policy=never')) {
      process.stderr.write('WARNING: This thread is configured to ask a human for approval.\n');
      process.stderr.write(
        '2026-12-20T06:05:15Z ERROR codex_mcp::connection_manager: MCP tool call failed during startup\n',
      );
    }
    // with --search (D114), it looks something up first, like the real one would
    if (searching) {
      say({
        type: 'item.completed',
        item: { type: 'web_search', query: 'nest events', action: { type: 'search', query: 'nest events' } },
      });
      say({
        type: 'item.completed',
        item: {
          type: 'web_search',
          query: 'https://docs.nestjs.com/techniques/events',
          action: { type: 'open_page', url: 'https://docs.nestjs.com/techniques/events' },
        },
      });
    }
    // the connectors it was given (D115): its -c mcp_servers overrides
    if (prompt.includes('show connectors')) {
      const servers = [...new Set(args.filter((a) => a.startsWith('mcp_servers.')).map((a) => a.split('.')[1]))];
      const approved = args.filter((a) => a.endsWith('default_tools_approval_mode=approve')).length;
      say({
        type: 'item.completed',
        item: { type: 'agent_message', text: `connectors: ${servers.join(',') || 'none'} approved: ${approved}` },
      });
    }
    // whether it was kept from the person's own configuration, and its data folder (D134)
    if (prompt.includes('show flags'))
      say({
        type: 'item.completed',
        item: {
          type: 'agent_message',
          text: `flags: ignore-user-config=${args.includes('--ignore-user-config')} CODEX_HOME=${process.env.CODEX_HOME ?? 'none'}`,
        },
      });
    // the features it was given (D120): its -c features.* overrides
    if (prompt.includes('show features')) {
      const features = args.filter((a) => a.startsWith('features.'));
      say({
        type: 'item.completed',
        item: { type: 'agent_message', text: `features: ${features.join(',') || 'none'}` },
      });
    }
    // an image asked for: it takes a moment (the generation animation shows), then adds one (D114)
    if (/image/.test(prompt.split('The request:')[1] ?? prompt)) {
      await new Promise((resolve) => setTimeout(resolve, Number(process.env.FAKE_AI_IMAGE_MS ?? 0)));
      fs.mkdirSync(path.join(cwd, 'custom', 'assets'), { recursive: true });
      fs.writeFileSync(
        path.join(cwd, 'custom', 'assets', 'hero.png'),
        Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
          'base64',
        ),
      );
      say({
        type: 'item.completed',
        item: { type: 'file_change', changes: [{ path: path.join(cwd, 'custom', 'assets', 'hero.png'), kind: 'add' }] },
      });
    }
    fs.appendFileSync(path.join(cwd, 'custom', 'routes.ts'), '\n// written by the fake Codex\n');
    say({
      type: 'item.completed',
      item: { type: 'file_change', changes: [{ path: path.join(cwd, 'custom', 'routes.ts'), kind: 'update' }] },
    });
    // how much of the shared conversation (D105) it was given
    const earlier = (prompt.match(/^\d+\. Request \(answered by /gm) ?? []).length;
    if (earlier)
      say({ type: 'item.completed', item: { type: 'agent_message', text: `I can see ${earlier} earlier requests.` } });
    say({ type: 'item.completed', item: { type: 'agent_message', text: 'Done.' } });
    finish();
  });
} else {
  process.exit(2);
}
