// A fake Claude Code for tests (DECISIONS.md D69): answers the status calls and, in print mode,
// edits files in its folder and reports them as stream-json, like the real one. Never calls an AI.
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { chat, isChat } from './chat.mjs';
import { review } from './review.mjs';

const args = process.argv.slice(2);
/*
 * Its sessions (D141), beside this program: each keeps its folder, the messages it was given, and how it was
 * resumed. As with the real one, a session is found from its own folder only, and the cost and the models'
 * use it reports are the whole session's.
 */
const resumeId = args.includes('--resume') ? args[args.indexOf('--resume') + 1] : null;
const sessionFile = (id) => path.join(import.meta.dirname, 'sessions', `${id}.json`);
const session = { id: resumeId ?? crypto.randomUUID(), cli: 'claude', cwd: process.cwd(), messages: [], args: [] };
/** Takes a message into the session; everything the session was given so far. */
const remember = (message) => {
  session.messages.push(message);
  session.args.push(args);
  fs.mkdirSync(path.dirname(sessionFile(session.id)), { recursive: true });
  // whole, then in place: a test may be reading it
  const part = path.join(import.meta.dirname, `${session.id}.part`);
  fs.writeFileSync(part, JSON.stringify(session));
  // Windows refuses while the test reads it: a moment later it can
  for (let n = 0; ; n++)
    try {
      fs.renameSync(part, sessionFile(session.id));
      break;
    } catch (e) {
      if (n === 100) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  return session.messages.join('\n');
};
/** Calls a tool of the atelier-browser server it was given (D139), through that server, as the real one does. */
const callTool = (name, input) =>
  new Promise((resolve) => {
    const config = JSON.parse(fs.readFileSync(args[args.indexOf('--mcp-config') + 1], 'utf8'));
    const { command, args: rest, env } = config.mcpServers['atelier-browser'];
    const server = spawn(command, rest, { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'ignore'] });
    readline.createInterface({ input: server.stdout }).on('line', (l) => {
      server.stdin.end();
      server.kill();
      resolve(JSON.parse(l).result.content[0].text);
    });
    server.stdin.write(
      `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: input } })}\n`,
    );
  });
const say = (e) => process.stdout.write(JSON.stringify(e) + '\n');
/** What goes on after its answer (D187). */
let later;
/** A text as the real one writes it with --include-partial-messages (D149): piece by piece, then whole. */
const write = async (text, { every = 20, whole = true } = {}) => {
  const event = (e) => say({ type: 'stream_event', event: e, session_id: session.id, parent_tool_use_id: null });
  if (args.includes('--include-partial-messages')) {
    event({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
    for (const piece of text.match(/.{1,12}/gs)) {
      event({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: piece } });
      await new Promise((r) => setTimeout(r, every));
    }
  }
  if (whole)
    say({
      type: 'assistant',
      message: { content: [{ type: 'text', text }], usage: { input_tokens: 10, output_tokens: 5 } },
    });
};
// `update` makes it 9.9.10 (D176)
const updated = path.join(import.meta.dirname, 'updated.txt');
if (args[0] === 'update') {
  fs.writeFileSync(updated, '');
  console.log('Successfully updated from 9.9.9 to version 9.9.10');
} else if (args[0] === '--version') {
  console.log(`${fs.existsSync(updated) ? '9.9.10' : '9.9.9'} (Claude Code)`);
} else if (args[0] === 'auth' && args[1] === 'status') {
  console.log(JSON.stringify({ loggedIn: !process.env.FAKE_AI_SIGNED_OUT, authMethod: 'claude.ai' }));
} else if (args[0] === 'mcp' && args[1] === 'list') {
  console.log(process.env.FAKE_AI_CONNECTORS ?? '');
} else if (args[0] === '-p') {
  const main = async (prompt) => {
    // the history import's summary (D127): facts, and which CLI's sessions it was given
    if (prompt.startsWith('List at most 8 one-line facts')) {
      const saw = ['CLAUDE-SESSION', 'CODEX-SESSION'].filter((m) => prompt.includes(m)).join('+') || 'nothing';
      say({
        type: 'assistant',
        message: { content: [{ type: 'text', text: `- claude saw ${saw}\n- The site uses Postgres` }] },
      });
      say({
        type: 'result',
        subtype: 'success',
        is_error: false,
        result: 'Done.',
        usage: { input_tokens: 1, output_tokens: 1 },
      });
      return;
    }
    // Compact (D116), which gives it no tools and keeps no session (D141)
    if (/^(\/compact|Summarize)/.test(prompt)) {
      // one that takes long, to be stopped (D205)
      const said = resumeId ? fs.readFileSync(sessionFile(resumeId), 'utf8') : prompt;
      if (said.includes('much to sum up')) await new Promise((r) => setTimeout(r, 60_000));
    }
    if (prompt.startsWith('Summarize this conversation')) {
      const bare = args[args.indexOf('--tools') + 1] === '' && args.includes('--no-session-persistence');
      say({
        type: 'assistant',
        message: { content: [{ type: 'text', text: `A summary${bare ? '' : ', with tools'}.` }] },
      });
      return say({ type: 'result', subtype: 'success', is_error: false, usage: { input_tokens: 1, output_tokens: 1 } });
    }
    // its own session compacted (D202): it goes on under the same id, and the summary comes back as a message
    if (prompt.startsWith('/compact')) {
      const kept =
        resumeId && fs.existsSync(sessionFile(resumeId)) && JSON.parse(fs.readFileSync(sessionFile(resumeId)));
      if (!kept || kept.cwd !== process.cwd()) process.exit(1);
      say({ type: 'system', subtype: 'init', session_id: resumeId });
      say({ type: 'system', subtype: 'compact_boundary', session_id: resumeId });
      const summary = `\nSummary:\nClaude's own summary of ${kept.messages.length} message(s).`;
      say({ type: 'user', message: { role: 'user', content: `This session is being continued.\n${summary}` } });
      return say({ type: 'result', subtype: 'success', is_error: false, usage: { input_tokens: 1, output_tokens: 1 } });
    }
    // a question beside the work (D203): what it knows, and that it only reads
    const beside = /The question:\n([\s\S]*)$/.exec(prompt)?.[1] ?? (resumeId ? prompt : '');
    if (beside && !args.includes('--input-format')) {
      const knows = resumeId ? JSON.parse(fs.readFileSync(sessionFile(resumeId), 'utf8')) : null;
      const own = args.includes('--fork-session') ? crypto.randomUUID() : session.id;
      if (knows || !resumeId) fs.writeFileSync(sessionFile(own), JSON.stringify({ ...(knows ?? session), id: own }));
      say({ type: 'system', subtype: 'init', session_id: own });
      const text = `Beside: ${beside} (${knows ? `${knows.messages.length} known` : 'told'}, ${args[args.indexOf('--tools') + 1]})`;
      say({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
      return say({ type: 'result', subtype: 'success', is_error: false, usage: { input_tokens: 1, output_tokens: 1 } });
    }
    // another AI's changes to review (D189), with the same answers from either
    if (prompt.startsWith('Review the changes below')) return review('claude', args, prompt, say);
    const history = remember(prompt);
    // a message that only carries the request on a resumed session is the request
    const request = prompt.split('The request:\n')[1] ?? (resumeId ? prompt : '');
    say({ type: 'system', subtype: 'init', session_id: session.id });
    // a plan first (D189): it only reads, and its answer is the plan
    if (request.startsWith('The person asked for a plan') && args[args.indexOf('--permission-mode') + 1] === 'plan') {
      const text = `1. Write core/x.ts.\n2. ${'Look at it again. '.repeat(120)}\n3. The last step.\nNEXT: Go? | Yes | No`;
      say({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
      return say({ type: 'result', subtype: 'success', is_error: false, usage: { input_tokens: 1, output_tokens: 1 } });
    }
    // a chat, with no project (D198)
    if (isChat(history) || args.includes('--no-session-persistence')) {
      const config = args.includes('--mcp-config')
        ? JSON.parse(fs.readFileSync(args[args.indexOf('--mcp-config') + 1]))
        : {};
      const { written, said, failed } = await chat(prompt, args, process.cwd(), config.mcpServers);
      for (const file_path of written)
        say({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Write', input: { file_path } }] } });
      for (const text of said) await write(text);
      const usage = { input_tokens: 10, output_tokens: 5 };
      say({ type: 'result', subtype: failed ? 'error' : 'success', is_error: !!failed, result: 'Done.', usage });
      if (failed) process.exit(1);
      return;
    }
    // what the project's checks found, sent back (D209): one more file each time, or nothing when it says so
    if (prompt.includes('failed after your work')) {
      if (!fs.existsSync('stubborn.txt')) fs.writeFileSync(`try-${fs.readdirSync('.').length}.txt`, 'fixed\n');
      const usage = { input_tokens: 10, output_tokens: 5 };
      await write(prompt.includes('NOT FIXED YET') ? 'I saw NOT FIXED YET.' : 'I saw nothing.');
      return say({ type: 'result', subtype: 'success', is_error: false, result: 'Done.', usage });
    }
    // looks something up, its service slow to answer, and is refused an edit (D207)
    if (request.includes('look it up')) {
      say({
        type: 'system',
        subtype: 'api_retry',
        attempt: 1,
        max_retries: 10,
        error_status: 529,
        error: 'overloaded',
      });
      const use = (id, name, input) =>
        say({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } });
      const result = (tool_use_id, content, is_error) =>
        say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id, content, is_error }] } });
      use('w1', 'WebSearch', { query: 'lime plaster' });
      const links = [
        { title: 'Lime, explained', url: 'https://a.org/lime/?utm_source=x' },
        { title: 'Never linked', url: 'https://b.org/o' },
      ];
      result(
        'w1',
        `Web search results for query: "lime plaster"\n\nLinks: ${JSON.stringify(links)}\n\nREMINDER: cite them.`,
      );
      use('f1', 'WebFetch', { url: 'https://c.org/opened' });
      use('f2', 'WebFetch', { url: 'https://c.org/blocked' });
      result('f2', 'Request failed with status code 403', true);
      use('e1', 'Edit', { file_path: 'C:/elsewhere/x.txt' });
      result('e1', 'That folder is not yours.', true);
      const text =
        '**CONVERSATION TITLE:** Lime plaster at home\n\nIt breathes. [Lime](https://www.a.org/lime) Also https://d.org/unseen.';
      await write(text);
      const denials = [
        { tool_name: 'Edit', tool_use_id: 'e1', tool_input: { file_path: 'C:/elsewhere/x.txt' } },
        { tool_name: 'Bash', tool_use_id: 'b9', tool_input: { command: 'rm x' } },
      ];
      return say({ type: 'result', subtype: 'success', is_error: false, result: text, permission_denials: denials });
    }
    // an error of its own, in its own words (D205)
    if (request.includes('stay a while')) await new Promise((r) => setTimeout(r, 60_000));
    const broke = /break with "(.*)"/.exec(request)?.[1];
    if (broke) {
      say({ type: 'result', subtype: 'error', is_error: true, result: broke });
      process.exit(1);
    }
    // its usage limit (D154), as the real one says it: "hit the limit for 3 seconds"; reached until then only,
    // so the same request goes through afterwards
    const limited = /hit the limit for (\d+) seconds?/.exec(request);
    const until = path.join(import.meta.dirname, 'limit.txt');
    if (limited && !fs.existsSync(until))
      fs.writeFileSync(until, String(Math.ceil(Date.now() / 1000) + Number(limited[1])));
    if (limited && Number(fs.readFileSync(until, 'utf8')) > Date.now() / 1000) {
      const resetsAt = Number(fs.readFileSync(until, 'utf8'));
      say({
        type: 'rate_limit_event',
        rate_limit_info: {
          ...{ status: 'rejected', resetsAt, rateLimitType: 'five_hour' },
          unifiedWindows: { five_hour: { utilization: 1, resetsAt, status: 'rejected' } },
        },
      });
      say({ type: 'result', subtype: 'success', is_error: true, result: "You've hit your session limit" });
      process.exit(1);
    }
    // its own summing up, when the conversation grew too long (D141)
    if (request.includes('compact yourself')) say({ type: 'system', subtype: 'compact_boundary' });
    // what its working folder holds (D130): where it is, a .env, an uncommitted draft
    if (request.includes('show copy')) {
      const cwd = process.cwd();
      const draft = path.join(cwd, 'draft.md');
      say({
        type: 'assistant',
        message: {
          content: [
            {
              type: 'text',
              text: `copy: env=${fs.existsSync(path.join(cwd, '.env'))} draft=${fs.existsSync(draft) ? fs.readFileSync(draft, 'utf8').trim() : 'none'} worktree=${fs.statSync(path.join(cwd, '.git')).isFile()}`,
            },
          ],
        },
      });
    }
    // a note for every project (D197), and what it was told of the shared ones
    if (request.includes('know me everywhere'))
      say({
        type: 'assistant',
        message: { content: [{ type: 'text', text: 'Understood.\nMEMORY FOR ALL: Prefers short answers.' }] },
      });
    if (request.includes('show shared'))
      say({
        type: 'assistant',
        message: {
          content: [
            {
              type: 'text',
              text: `shared: ${/for every project:\n((?:- .*\n)+)/.exec(prompt)?.[1]?.trim() ?? 'none'} | everyone: ${/for everyone \(AGENTS\.md\)(?: are now)?:\n(.*)/.exec(prompt)?.[1] ?? 'none'}`,
            },
          ],
        },
      });
    // helpers (D195), as the real one tells of them: two it waits for, or one that goes on after its answer
    const crew = /start (two helpers|a helper behind|a workflow)/.exec(request)?.[1];
    if (crew) {
      const system = (subtype, x) => say({ type: 'system', subtype, ...x });
      const call = (id, name, input, helper = null) =>
        say({
          type: 'assistant',
          parent_tool_use_id: helper,
          message: { content: [{ type: 'tool_use', id, name, input }], usage: { input_tokens: 9, output_tokens: 1 } },
        });
      const result = (id, content, helper = null) =>
        say({
          type: 'user',
          parent_tool_use_id: helper,
          message: { content: [{ type: 'tool_result', tool_use_id: id, content }] },
        });
      const begin = (task_id, tool_use_id, description, more = {}) =>
        system('task_started', {
          ...{ task_id, tool_use_id, description, prompt: `Please: ${description}`, task_type: 'local_agent' },
          ...{ is_backgrounded: false, ...more },
        });
      const usage = { total_tokens: 1200, tool_uses: 2, duration_ms: 3400 };
      if (crew === 'two helpers') {
        call('h1', 'Agent', { description: 'Read the hooks', prompt: 'Please: Read the hooks' });
        call('h2', 'Agent', { description: 'Check the texts', prompt: 'Please: Check the texts' });
        begin('t1', 'h1', 'Read the hooks');
        begin('t2', 'h2', 'Check the texts');
        call('r1', 'Read', { file_path: 'custom/hooks.ts' }, 'h1');
        call('c1', 'Bash', { command: 'ls custom' }, 'h1');
        result('c1', 'hooks.ts\nroutes.ts', 'h1');
        say({
          type: 'assistant',
          parent_tool_use_id: 'h1',
          message: { content: [{ type: 'text', text: 'Words of the helper alone.' }] },
        });
        system('task_progress', { task_id: 't2', description: 'Reading fr.json', usage });
        if (request.includes('and hold them')) await new Promise((r) => setTimeout(r, 60_000));
        call('b1', 'SubagentHandback', { message: 'The hooks are **fine**.' }, 'h1');
        system('task_notification', { task_id: 't1', status: 'completed', summary: 'done', usage });
        result('h1', [{ type: 'text', text: 'This report was delivered to you as a message.' }]);
        system('task_notification', { task_id: 't2', status: 'failed', summary: 'No texts here.', usage });
        result('h2', '[Subagent hand-back] The text below is for you. No texts here.');
      } else {
        const flow = crew === 'a workflow';
        call('w1', flow ? 'Workflow' : 'Agent', { description: 'Behind', run_in_background: true });
        begin('t9', 'w1', 'Behind', {
          is_backgrounded: true,
          ...(flow ? { task_type: 'local_workflow', workflow_name: 'review-all' } : {}),
        });
        result('w1', 'Started in the background.');
        const agents = (...states) => [
          { type: 'workflow_phase', index: 0, title: 'Review' },
          ...states.map((state, index) => ({
            ...{ type: 'workflow_agent', index, label: `reviewer ${index + 1}`, phaseIndex: 0, state },
            ...(state === 'queued' ? {} : { startedAt: 1_700_000_000_000, model: 'claude-x', tokens: 50 }),
            ...(state === 'done' ? { durationMs: 900, resultPreview: 'Nothing wrong.' } : {}),
          })),
        ];
        const progress = (list) =>
          system('task_progress', { task_id: 't9', description: 'Working', usage, workflow_progress: list });
        if (flow) progress(agents('start', 'queued'));
        // stopped from outside, as its control requests ask
        const stopped = new Promise((r) => {
          globalThis.stopTask = (id) => id === 't9' && r(true);
        });
        later = async () => {
          let timer;
          const wait = new Promise((r) => {
            timer = setTimeout(() => r(false), request.includes('for long') ? 60_000 : 1500);
          });
          const by = await Promise.race([wait, stopped]);
          clearTimeout(timer);
          if (flow && !by) progress(agents('done', 'done'));
          system('task_notification', {
            task_id: 't9',
            status: by ? 'stopped' : 'completed',
            summary: 'All read.',
            usage,
          });
          say({
            type: 'assistant',
            message: { content: [{ type: 'text', text: by ? 'It was stopped.' : 'What came of it: all is well.' }] },
          });
          say({ type: 'result', subtype: 'success', is_error: false, result: 'Done.' });
        };
      }
    }
    // an output longer than its line takes (D195)
    if (request.includes('print a lot')) {
      const long = Array.from({ length: 2000 }, (_, i) => `line ${i + 1}`).join('\n');
      say({
        type: 'assistant',
        message: { content: [{ type: 'tool_use', id: 'big', name: 'Bash', input: { command: 'print a lot' } }] },
      });
      say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'big', content: long }] } });
    }
    // where a variable's value is (D136): `scan for A` says whether the prompt or a file of its folder holds it
    const scan = /scan for ([A-Z0-9_]+)/.exec(request);
    if (scan) {
      const value = process.env[scan[1]];
      const inFiles = (dir) =>
        fs.readdirSync(dir, { withFileTypes: true }).some((e) => {
          const f = path.join(dir, e.name);
          if (e.isDirectory()) return e.name !== '.git' && inFiles(f);
          return !!value && fs.readFileSync(f, 'utf8').includes(value);
        });
      say({
        type: 'assistant',
        message: {
          content: [
            {
              type: 'text',
              text: `scan: env=${!!value} prompt=${!!value && prompt.includes(value)} files=${inFiles(process.cwd())}`,
            },
          ],
        },
      });
    }
    // the variables it was started with (D136): `show vars A,B` gives each value, or none
    const vars = /show vars ([A-Za-z0-9_,]+)/.exec(request);
    if (vars)
      say({
        type: 'assistant',
        message: {
          content: [
            {
              type: 'text',
              text: `vars: ${vars[1]
                .split(',')
                .map((n) => `${n}=${process.env[n] ?? 'none'}`)
                .join(' ')}`,
            },
          ],
        },
      });
    // the tools defined and allowed (D120: ultracode needs Workflow in both)
    if (request.includes('show tools')) {
      const value = (f) => (args.includes(f) ? args[args.indexOf(f) + 1] : 'none');
      say({
        type: 'assistant',
        message: {
          content: [{ type: 'text', text: `tools: ${value('--tools')} | allowed: ${value('--allowedTools')}` }],
        },
      });
    }
    // whose setup it loads, and the connectors it is told not to start (D184)
    if (request.includes('show sources')) {
      const file = args.includes('--settings') ? args[args.indexOf('--settings') + 1] : null;
      const denied = file ? (JSON.parse(fs.readFileSync(file, 'utf8')).deniedMcpServers ?? []) : [];
      const text = `sources: ${args[args.indexOf('--setting-sources') + 1]} | off: ${denied.map((d) => d.serverName).join(',') || 'none'}`;
      say({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
    }
    // the clashes of a pull request (D183)
    const clashes = [...prompt.matchAll(/^- (\.atelier\/merge\/.+)$/gm)].map((m) => m[1]);
    for (const f of request.includes('half') ? clashes.slice(0, -1) : clashes) {
      const at = path.join(process.cwd(), f);
      fs.writeFileSync(at, fs.readFileSync(at, 'utf8').replace(/^(<{7}|={7}|>{7}).*\n/gm, ''));
    }
    if (clashes.length) {
      say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Both sides are kept.' }] } });
      return say({ type: 'result', subtype: 'success', is_error: false, usage: { input_tokens: 1, output_tokens: 1 } });
    }
    // what it asks Sinopis to do for it (D184): "use project_pull"
    const [, asked, settled] = /use (project_\w+)(?: settled (\S+))?/.exec(request) ?? [];
    if (asked) {
      const answer = await callTool(asked, settled ? { settled: [settled] } : {});
      say({ type: 'assistant', message: { content: [{ type: 'text', text: `tool: ${answer}` }] } });
    }
    // a project from scratch (D126): no Craeftware manifest, neutral rules; it writes a core/ file of its own
    if (!fs.existsSync(path.join(process.cwd(), 'core', 'manifest.json'))) {
      if (!history.includes('You are working on the project in this folder')) process.exit(3);
      const said = [
        prompt.includes('Craeftware client project') ? 'template rules' : 'scratch rules',
        prompt.includes('"backoffice"') ? 'backoffice' : 'no backoffice',
        prompt.includes('French, English and Arabic') ? 'languages' : 'no languages',
        // what its working copy left out (D126)
        ['.venv', 'target', 'src'].filter((f) => fs.existsSync(path.join(process.cwd(), f))).join('+') || 'nothing',
      ].join(', ');
      say({ type: 'assistant', message: { content: [{ type: 'text', text: said }] } });
      // which of the named paths its working copy holds (D135): "show files a,b/c"
      const named = /show files (\S+)/.exec(request)?.[1];
      if (named)
        say({
          type: 'assistant',
          message: {
            content: [
              {
                type: 'text',
                text: `files: ${
                  named
                    .split(',')
                    .filter((f) => fs.existsSync(path.join(process.cwd(), f)))
                    .join(',') || 'none'
                }`,
              },
            ],
          },
        });
      // deletes and renames (D206): "delete old.txt", "rename old.txt to new.txt"
      for (const [, f] of request.matchAll(/\bdelete (\S+)/g))
        fs.rmSync(path.join(process.cwd(), f), { recursive: true });
      for (const [, a, b] of request.matchAll(/\brename (\S+) to (\S+)/g)) {
        fs.mkdirSync(path.dirname(path.join(process.cwd(), b)), { recursive: true });
        fs.renameSync(path.join(process.cwd(), a), path.join(process.cwd(), b));
      }
      // writes into a path the project's list leaves out (D135): "write into secret/new.txt"
      const into = /write into (\S+)/.exec(request)?.[1];
      if (into) {
        fs.mkdirSync(path.dirname(path.join(process.cwd(), into)), { recursive: true });
        fs.writeFileSync(path.join(process.cwd(), into), 'from the AI\n');
      }
      // changes a file again, over several requests (D148): "append WORD to notes.txt"
      const more = /append (\w+) to (\S+)/.exec(request);
      if (more) fs.appendFileSync(path.join(process.cwd(), more[2]), `${more[1]}\n`);
      // puts its work in its copy's git, as an AI may: "then commit"
      if (request.includes('then commit'))
        for (const a of [
          ['add', '-A'],
          ['-c', 'user.name=ai', '-c', 'user.email=ai@x', 'commit', '-qm', 'done'],
        ])
          spawnSync('git', a, { cwd: process.cwd() });
      // what it was told of the project's checks and dev server (D135)
      if (request.includes('show rules'))
        say({
          type: 'assistant',
          message: {
            content: [
              {
                type: 'text',
                text: `checks: ${/The project's checks: `([^`]+)`/.exec(prompt)?.[1] ?? 'none'} | dev: ${/The project's dev server is `([^`]+)`, at (\S+)\.\n/.exec(prompt)?.slice(1).join(' @ ') ?? 'none'} | start from Sinopis: ${prompt.includes('call project_run')}`,
              },
            ],
          },
        });
      // a while at work, so two runs can overlap (D130)
      const seconds = /take (\d+) seconds/.exec(request)?.[1];
      if (seconds || request.includes('take a moment'))
        await new Promise((r) => setTimeout(r, seconds ? seconds * 1000 : 1500));
      fs.mkdirSync(path.join(process.cwd(), 'core'), { recursive: true });
      fs.writeFileSync(path.join(process.cwd(), 'core', 'x.ts'), 'export const x = 1;\n');
      say({
        type: 'assistant',
        message: { content: [{ type: 'tool_use', name: 'Write', input: { file_path: 'core/x.ts' } }] },
      });
      say({
        type: 'result',
        subtype: 'success',
        is_error: false,
        result: 'Done.',
        usage: { input_tokens: 1, output_tokens: 1 },
      });
      void later?.();
      return;
    }
    if (!history.includes('You are changing a Craeftware client project')) process.exit(3);
    // a template run reports whether it got the back office's browser rule (D126)
    if (request.includes('show browser rule'))
      say({
        type: 'assistant',
        message: {
          content: [{ type: 'text', text: prompt.includes('"backoffice"') ? 'backoffice' : 'no backoffice' }],
        },
      });
    // what it was given (D115): the model and effort flags, and a skill as the message's first line
    // the connectors it was given (D115): the servers in its --mcp-config, and their tools allowed
    if (request.includes('show connectors')) {
      const file = args.includes('--mcp-config') ? args[args.indexOf('--mcp-config') + 1] : null;
      const servers = file ? Object.keys(JSON.parse(fs.readFileSync(file, 'utf8')).mcpServers) : [];
      const allowed = (args[args.indexOf('--allowedTools') + 1] ?? '').split(',').filter((x) => x.startsWith('mcp__'));
      say({
        type: 'assistant',
        message: {
          content: [
            {
              type: 'text',
              text: `connectors: ${servers.join(',') || 'none'} allowed: ${allowed.join(',') || 'none'}`,
            },
          ],
        },
      });
    }
    // a hand-over to Codex (D116)
    if (request.includes('hand over'))
      say({
        type: 'assistant',
        message: { content: [{ type: 'text', text: 'My part is done.\nHANDOFF @Codex: add a route for the essais' }] },
      });
    // a hand-over over several lines, its marker in bold (D121)
    if (request.includes('detailed hand-over'))
      say({
        type: 'assistant',
        message: {
          content: [
            {
              type: 'text',
              text: 'Here is the prompt.\n\n**HANDOFF @Codex:** Cinematic image:\n- a lighthouse at dusk\n- wide lens, 35 mm',
            },
          ],
        },
      });
    if (request.includes('show choices')) {
      const flag = (f) => (args.includes(f) ? `${f} ${args[args.indexOf(f) + 1]}` : '');
      const skill = prompt.startsWith('/') ? prompt.split('\n')[0] : 'no skill';
      say({
        type: 'assistant',
        message: {
          content: [
            {
              type: 'text',
              text: [flag('--model'), flag('--effort'), flag('--permission-mode'), flag('--settings'), skill]
                .filter(Boolean)
                .join(' | '),
            },
          ],
        },
      });
    }
    // the request exactly as it reached it, a note for the AI included (D128)
    if (request.includes('echo request'))
      say({
        type: 'assistant',
        message: { content: [{ type: 'text', text: `request: ${request.trim().replace(/\n+/g, ' | ')}` }] },
      });
    // the flag settings it was given (D116, D120): the --settings file's content
    if (request.includes('show settings')) {
      const file = args.includes('--settings') ? args[args.indexOf('--settings') + 1] : null;
      const text = file ? fs.readFileSync(file, 'utf8') : 'none';
      const count = args.filter((a) => a === '--settings').length;
      say({ type: 'assistant', message: { content: [{ type: 'text', text: `settings x${count}: ${text}` }] } });
    }
    // the data folder it was given (D134): Sinopis's setting, or the environment's
    if (request.includes('show env'))
      say({
        type: 'assistant',
        message: {
          content: [{ type: 'text', text: `env: CLAUDE_CONFIG_DIR=${process.env.CLAUDE_CONFIG_DIR ?? 'none'}` }],
        },
      });
    // whether the module format the rules point at is in its copy (D129)
    if (request.includes('show atelier'))
      say({
        type: 'assistant',
        message: {
          content: [
            {
              type: 'text',
              text: `module types: ${fs.existsSync(path.join(process.cwd(), '.atelier', 'modules.d.ts'))}`,
            },
          ],
        },
      });
    // a question for the person, then a permission (D139): each waits for the answer
    const question = /ask me (.+)/.exec(request)?.[1];
    if (question) {
      const answer = await callTool('ask_person', { question, options: ['Yes', 'No'] });
      say({ type: 'assistant', message: { content: [{ type: 'text', text: `answer: ${answer}` }] } });
    }
    if (request.includes('get permission')) {
      const answer = await callTool('approve', { tool_name: 'Bash', input: { command: 'npm test' } });
      say({ type: 'assistant', message: { content: [{ type: 'text', text: `permission: ${answer}` }] } });
    }
    // some work, then a long wait: stopped or stalled, its work is kept (D129)
    if (request.includes('edit then wait')) {
      fs.appendFileSync(path.join(process.cwd(), 'custom', 'hooks.ts'), '\n// half-done by the fake Claude Code\n');
      say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Started on the hooks.' }] } });
      await new Promise((r) => setTimeout(r, 60_000));
    }
    // a choice at the end of its reply (D180)
    if (request.includes('offer a choice'))
      say({
        type: 'assistant',
        message: {
          content: [{ type: 'text', text: 'Two ways are open.\nNEXT: Which one? | The short one | The long one' }],
        },
      });
    // its words as it writes them (D149): two texts, or one cut short by Stop
    if (request.includes('write slowly')) {
      await write('First, the **plaster** goes on the wall while it is still wet.\nMEMORY: The walls are lime.', {
        every: 80,
      });
      say({
        type: 'assistant',
        message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: 'README.md' } }] },
      });
      await write('Then the colours, before it dries.', { every: 80 });
    }
    if (request.includes('write and wait')) {
      await write('Half of a sentence', { whole: false });
      await new Promise((r) => setTimeout(r, 60_000));
    }
    // a command left in the background (D187): the real one stays open after its answer until it ends
    const behind = /leave a (server|job|watcher)/.exec(request)?.[1];
    if (behind) {
      const file = path.join(import.meta.dirname, `${session.id}.output`);
      fs.writeFileSync(file, behind === 'server' ? 'Local: http://localhost:5999/\n' : 'working\n');
      const tasks = (list) => say({ type: 'system', subtype: 'background_tasks_changed', tasks: list });
      tasks([{ task_id: 'b1', task_type: 'local_bash', description: behind }]);
      const content = `Command running in background with ID: b1. Output is being written to: ${file}. You will be notified.`;
      say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'x', content }] } });
      later = async () => {
        await new Promise((r) => setTimeout(r, behind === 'job' ? 3000 : 60_000));
        tasks([]);
        say({ type: 'assistant', message: { content: [{ type: 'text', text: 'The job ended well.' }] } });
        say({ type: 'result', subtype: 'success', is_error: false, result: 'Done.' });
      };
    }
    // a tool this version of Sinopis does not know (D187)
    if (request.includes('use a new tool'))
      say({
        type: 'assistant',
        message: {
          content: [
            { type: 'tool_use', name: 'Teleport', input: {} },
            { type: 'tool_use', name: 'Agent', input: { description: 'Look around' } },
          ],
        },
      });
    if (/\bslow\b/.test(request)) await new Promise((r) => setTimeout(r, 60_000));
    if (request.includes('take a moment')) await new Promise((r) => setTimeout(r, 1500));
    if (request.includes('fail')) {
      say({ type: 'result', subtype: 'error', is_error: true });
      process.exit(1);
    }
    const cwd = process.cwd();
    const hooks = path.join(cwd, 'custom', 'hooks.ts');
    // with the web allowed (D104), it looks something up first, like the real one would
    const allowed = args[args.indexOf('--allowedTools') + 1] ?? '';
    if (allowed.includes('WebSearch')) {
      const query = request.split('\n')[0];
      say({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'WebSearch', input: { query } }] } });
      for (const url of ['https://docs.nestjs.com/techniques/events', 'https://developer.mozilla.org/en-US/docs/Web'])
        say({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'WebFetch', input: { url } }] } });
    }
    // how much of the shared conversation (D105) it was given
    const earlier = (prompt.match(/^\d+\. Request \(answered by /gm) ?? []).length;
    if (earlier)
      say({
        type: 'assistant',
        message: { content: [{ type: 'text', text: `I can see ${earlier} earlier requests.` }] },
      });
    say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Looking at the hooks.' }] } });
    fs.appendFileSync(hooks, `\n// written by the fake Claude Code: ${request.split('\n')[0]}\n`);
    say({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: hooks } }] } });
    fs.mkdirSync(path.join(cwd, 'custom', 'notes'), { recursive: true });
    fs.writeFileSync(path.join(cwd, 'custom', 'notes', 'ai.md'), '# Notes\n');
    say({
      type: 'assistant',
      message: { content: [{ type: 'tool_use', name: 'Write', input: { file_path: 'custom/notes/ai.md' } }] },
    });
    // two it must not get: a core file, and a new file outside custom/
    fs.appendFileSync(path.join(cwd, 'core', 'server.ts'), '\n// a quick fix in core\n');
    fs.writeFileSync(path.join(cwd, 'AI.md'), 'outside custom\n');
    // memory (D115): it saves a note when asked to remember, and says what it was given to remember
    if (request.includes('remember'))
      say({
        type: 'assistant',
        message: { content: [{ type: 'text', text: 'Noted.\nMEMORY: The client prefers dark mode.' }] },
      });
    if (prompt.includes('What you remember about this project')) {
      const remembered =
        prompt.split('What you remember about this project and the person:\n')[1]?.split('\n')[0] ?? '';
      say({ type: 'assistant', message: { content: [{ type: 'text', text: `I remember: ${remembered}` }] } });
    }
    if (prompt.includes("The person's instructions for this project:"))
      say({ type: 'assistant', message: { content: [{ type: 'text', text: 'I have your instructions.' }] } });
    say({
      type: 'result',
      subtype: 'success',
      is_error: false,
      result: 'Done.',
      usage: { input_tokens: 120, output_tokens: 30 },
      total_cost_usd: 0.002 * session.messages.length,
      modelUsage: {
        'fake-model': { inputTokens: 120 * session.messages.length, outputTokens: 30, contextWindow: 200000 },
      },
    });
    void later?.();
  };
  if (resumeId) {
    const known = fs.existsSync(sessionFile(resumeId))
      ? JSON.parse(fs.readFileSync(sessionFile(resumeId), 'utf8'))
      : null;
    if (known?.cwd !== process.cwd()) {
      process.stderr.write(`No conversation found with session ID: ${resumeId}\n`);
      say({ type: 'result', subtype: 'error_during_execution', is_error: true, usage: { input_tokens: 0 } });
      process.exit(1);
    }
    Object.assign(session, known);
  }
  if (args.includes('--input-format')) {
    // stream-json input (D116): the request first, then messages sent while it works (steering)
    let first = true;
    let folds = false;
    let done = Promise.resolve();
    readline.createInterface({ input: process.stdin }).on('line', (line) => {
      if (!line.trim()) return;
      const { message, request: control } = JSON.parse(line);
      // what the platform asks of the program itself, not of the AI (D195)
      if (control?.subtype === 'stop_task') return void globalThis.stopTask?.(control.task_id);
      const content = message?.content;
      const text = Array.isArray(content) ? content.map((c) => c.text ?? '').join('') : String(content ?? '');
      if (first) {
        first = false;
        folds = text.includes('take in what comes');
        done = main(text);
      } else if (folds)
        // taken into the answer under way, as the real one does during a command: no answer of its own
        say({ type: 'assistant', message: { content: [{ type: 'text', text: `Taken in: ${text}` }] } });
      else
        done = done.then(() => {
          say({ type: 'assistant', message: { content: [{ type: 'text', text: `Noted while working: ${text}` }] } });
          say({ type: 'result', subtype: 'success', is_error: false, result: 'Done.' });
        });
    });
  } else {
    let prompt = '';
    process.stdin.on('data', (d) => (prompt += d));
    process.stdin.on('end', () => void main(prompt));
  }
} else {
  process.exit(2);
}
