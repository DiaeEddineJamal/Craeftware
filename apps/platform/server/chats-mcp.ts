/*
 * past-chats (DECISIONS.md D198): the MCP server either AI gets in a chat, to look in the person's other chats when
 * they refer to one. Stdio JSON-RPC; each call goes to the platform. No dependency: run by node.
 */
import readline from 'node:readline';

const text = { type: 'string' };
const TOOLS = [
  {
    name: 'search_past_chats',
    description: "Search the person's other chats for words they used. Gives each match with its chat's id.",
    inputSchema: { type: 'object', properties: { words: text }, required: ['words'] },
  },
  {
    name: 'read_past_chat',
    description:
      'Read one of the other chats, by the id search_past_chats gave. A long one comes by pages, the last first: ask for another page, or for the one that says some words.',
    inputSchema: {
      type: 'object',
      properties: { chat: text, page: { type: 'number' }, words: text },
      required: ['chat'],
    },
  },
];
const send = (msg: object) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');

async function call(name: string, args: Record<string, unknown>) {
  const res = await fetch(`${process.env.FK_URL}/api/chats/past`, {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.FK_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ ...args, action: name, from: process.env.FK_CONVERSATION }),
  });
  const r = (await res.json().catch(() => null)) as { text?: string } | null;
  return { content: [{ type: 'text', text: r?.text ?? `Failed: ${res.status}` }], isError: !res.ok };
}

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  let m: { id?: number | string; method?: string; params?: any };
  try {
    m = JSON.parse(line);
  } catch {
    return;
  }
  if (m.method === 'initialize')
    send({
      id: m.id,
      result: {
        protocolVersion: m.params?.protocolVersion ?? '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'past-chats', version: '1.0.0' },
      },
    });
  else if (m.method === 'tools/list') send({ id: m.id, result: { tools: TOOLS } });
  else if (m.method === 'tools/call')
    void call(String(m.params?.name ?? ''), m.params?.arguments ?? {})
      .catch((e) => ({ content: [{ type: 'text', text: `Failed: ${String(e?.message ?? e)}` }], isError: true }))
      .then((result) => send({ id: m.id, result }));
  else if (m.id !== undefined) send({ id: m.id, result: {} });
});
