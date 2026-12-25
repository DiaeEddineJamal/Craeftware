// How the fake CLIs review changes (DECISIONS.md D189): what they were given is kept in `review.json` beside them,
// and the words of the person's request choose the answer.
import fs from 'node:fs';
import path from 'node:path';

export async function review(cli, args, prompt, say) {
  fs.writeFileSync(
    path.join(import.meta.dirname, 'review.json'),
    JSON.stringify({ cli, args, prompt, cwd: process.cwd() }),
  );
  if (prompt.includes('review slowly')) await new Promise((r) => setTimeout(r, 30_000));
  const findings = prompt.includes('all is well')
    ? []
    : [
        { file: '.\\core\\x.ts', line: 1, severity: 'high', title: 'x is wrong', why: 'It should be 2.' },
        { file: 'notes.txt', line: 0, severity: 'odd', title: 'Notes are thin', why: '' },
      ];
  const answer = prompt.includes('answer in prose') ? 'It looks fine to me.' : JSON.stringify({ findings });
  if (cli === 'claude') {
    const usage = { input_tokens: 1, output_tokens: 1 };
    say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Let me look at it.' }] } });
    say({ type: 'assistant', message: { content: [{ type: 'text', text: answer }] } });
    return say({ type: 'result', subtype: 'success', is_error: false, result: answer, usage });
  }
  say({ type: 'item.completed', item: { type: 'agent_message', text: answer } });
  say({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } });
}
