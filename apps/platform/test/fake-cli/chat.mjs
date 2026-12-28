/*
 * A chat with either fake AI (DECISIONS.md D198). The request says what it does: `write <file>: <text>` (with \n for
 * a line), `reply <<…>>`, `past <words>` through the past-chats server. What it was given is left in last-chat.json,
 * beside this program.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

export const isChat = (text) => text.includes("in Sinopis's Chat");

export async function chat(prompt, args, cwd, servers) {
  const server = servers?.['past-chats'];
  fs.writeFileSync(
    path.join(import.meta.dirname, 'last-chat.json'),
    JSON.stringify({ prompt, args, cwd, files: fs.readdirSync(cwd).filter((f) => !f.startsWith('.')) }),
  );
  const request = prompt.split('The request:\n').at(-1);
  const written = [...request.matchAll(/write ([\w.-]+): (.+)/g)].map(([, file, text]) => {
    fs.writeFileSync(path.join(cwd, file), text.replaceAll('\\n', '\n'));
    return path.join(cwd, file);
  });
  const said = [...request.matchAll(/reply <<([\s\S]*?)>>/g)].map((m) => m[1]);
  const words = /past (.+)/.exec(request)?.[1];
  if (words && server) {
    const { command, args: rest, env } = server;
    const tool = spawn(command, rest, { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'ignore'] });
    const ask = { name: 'search_past_chats', arguments: { words } };
    said.push(
      await new Promise((resolve) => {
        readline.createInterface({ input: tool.stdout }).on('line', (l) => {
          tool.kill();
          resolve(JSON.parse(l).result.content[0].text);
        });
        tool.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: ask })}\n`);
      }),
    );
  } else if (words) said.push('no past chats here');
  // `ask <question>`: the person, through Sinopis's question tool; `misuse <tool>`: another of that server's
  const [, how, what] = /\b(ask|misuse) (.+)/.exec(request) ?? [];
  if (how && servers?.['atelier-browser']) {
    const { command, args: rest, env } = servers['atelier-browser'];
    const tool = spawn(command, rest, { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'ignore'] });
    const call = (id, method, params) =>
      tool.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    const answers = await new Promise((resolve) => {
      const got = [];
      readline.createInterface({ input: tool.stdout }).on('line', (l) => {
        const { id, result } = JSON.parse(l);
        got[id] = id === 1 ? result.tools.map((x) => x.name).join(',') : result.content[0].text;
        if (got[1] && got[2]) resolve(got);
      });
      call(1, 'tools/list', {});
      const name = how === 'ask' ? 'ask_person' : what;
      call(2, 'tools/call', { name, arguments: { question: what, options: ['One', 'Two'] } });
    });
    tool.kill();
    said.push(`tools: ${answers[1]}; answer: ${answers[2]}`);
  }
  if (request.includes('then fail')) return { written, said, failed: true };
  return { written, said: said.length ? said : ['Hello.'] };
}
