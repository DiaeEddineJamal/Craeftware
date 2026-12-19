// A fake Claude Code for tests (DECISIONS.md D69): answers the status calls and, in print mode,
// edits files in its folder and reports them as stream-json, like the real one. Never calls an AI.
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const say = (e) => process.stdout.write(JSON.stringify(e) + '\n');
if (args[0] === '--version') {
  console.log('9.9.9 (Claude Code)');
} else if (args[0] === 'auth' && args[1] === 'status') {
  console.log(JSON.stringify({ loggedIn: !process.env.FAKE_AI_SIGNED_OUT, authMethod: 'claude.ai' }));
} else if (args[0] === '-p') {
  let prompt = '';
  process.stdin.on('data', (d) => (prompt += d));
  process.stdin.on('end', async () => {
    const request = prompt.split('The request:\n')[1] ?? '';
    say({ type: 'system', subtype: 'init' });
    if (!prompt.includes('Never edit core/')) process.exit(3);
    if (request.includes('slow')) await new Promise((r) => setTimeout(r, 60_000));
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
    say({ type: 'result', subtype: 'success', is_error: false, result: 'Done.' });
  });
} else {
  process.exit(2);
}
