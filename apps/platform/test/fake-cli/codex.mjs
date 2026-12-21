// A fake Codex CLI for tests (DECISIONS.md D69): answers the status calls and, in exec mode, edits a
// file and reports it as JSON events, like the real one. Never calls an AI.
import fs from 'node:fs';
import path from 'node:path';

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
} else if (args[0] === 'exec') {
  const cwd = args[args.indexOf('-C') + 1];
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
    // a project from scratch (D126): neutral rules; it writes one file of its own
    if (!fs.existsSync(path.join(cwd, 'core', 'manifest.json'))) {
      if (!prompt.includes('You are working on the project in this folder')) process.exit(3);
      fs.writeFileSync(path.join(cwd, 'codex.txt'), 'from codex\n');
      say({ type: 'item.completed', item: { type: 'agent_message', text: 'scratch rules' } });
      say({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } });
      return;
    }
    if (!prompt.includes('You are changing a FrescoKit client project')) process.exit(3);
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
    say({ type: 'turn.completed' });
  });
} else {
  process.exit(2);
}
