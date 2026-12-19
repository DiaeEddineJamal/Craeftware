// A fake Codex CLI for tests (DECISIONS.md D69): answers the status calls and, in exec mode, edits a
// file and reports it as JSON events, like the real one. Never calls an AI.
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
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
  process.stdin.on('end', () => {
    if (!prompt.includes('Never edit core/')) process.exit(3);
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
