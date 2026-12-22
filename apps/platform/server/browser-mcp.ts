/*
 * atelier-browser (DECISIONS.md D116): the MCP server FrescoKit gives Claude Code and Codex in every
 * Atelier run, so they can use the Atelier's browser as Claude's desktop app lets Claude use its own.
 * Stdio JSON-RPC; each tool call goes to the platform (FK_URL, with FK_TOKEN), which hands it to the
 * browser panel open in the person's window and returns what happened. No dependency: run by node.
 */
import readline from 'node:readline';

const URL_BASE = process.env.FK_URL ?? '';
const TOKEN = process.env.FK_TOKEN ?? '';
const PROJECT = process.env.FK_PROJECT ?? '';
const AGENT = process.env.FK_AGENT ?? 'claude';
/** The conversation this run belongs to (D139): its questions are shown there and nowhere else. */
const CONVERSATION = process.env.FK_CONVERSATION || null;

const ref = { ref: { type: 'string', description: 'An element reference from browser_snapshot, such as "e12".' } };
const TOOLS = [
  {
    name: 'ask_person',
    description:
      'Ask the person a question and wait for the answer, when the request is unclear or a choice is theirs. Give short options when there are clear choices; they can also answer in their own words.',
    inputSchema: {
      type: 'object',
      properties: {
        question: { type: 'string' },
        options: { type: 'array', items: { type: 'string' } },
        multiple: { type: 'boolean' },
      },
      required: ['question'],
    },
  },
  {
    name: 'approve',
    description: 'Asks the person to allow or deny a tool use (used by the CLI for permissions).',
    inputSchema: {
      type: 'object',
      properties: { tool_name: { type: 'string' }, input: { type: 'object' } },
      required: ['tool_name'],
    },
  },
  {
    name: 'browser_open',
    description:
      'Open a page in Sinopis\'s browser, beside the conversation. "backoffice" opens the project\'s back office (started if it is not running); "localhost:PORT/path" opens a local server.',
    inputSchema: { type: 'object', properties: { target: { type: 'string' } }, required: ['target'] },
  },
  {
    name: 'browser_snapshot',
    description:
      'Read the open page: its address, title, visible text and interactive elements with references to click or type into.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'browser_click',
    description: 'Click an element of the open page, by its reference from browser_snapshot.',
    inputSchema: { type: 'object', properties: ref, required: ['ref'] },
  },
  {
    name: 'browser_type',
    description:
      'Type text into a field of the open page (its reference from browser_snapshot); submit presses Enter after.',
    inputSchema: {
      type: 'object',
      properties: { ...ref, text: { type: 'string' }, submit: { type: 'boolean' } },
      required: ['ref', 'text'],
    },
  },
  {
    name: 'browser_press',
    description: 'Press a key in the open page (Enter, Escape, Tab, ArrowDown…).',
    inputSchema: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'] },
  },
  {
    name: 'browser_scroll',
    description: 'Scroll the open page down or up.',
    inputSchema: {
      type: 'object',
      properties: { direction: { type: 'string', enum: ['down', 'up'] } },
      required: ['direction'],
    },
  },
  {
    name: 'browser_navigate',
    description: 'Go to another path on the same site, such as "/admin/pages".',
    inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
  },
  {
    name: 'browser_back',
    description: 'Go back to the previous page.',
    inputSchema: { type: 'object', properties: {} },
  },
];

const send = (msg: object) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');

async function call(name: string, args: Record<string, unknown>) {
  const action = name === 'ask_person' ? 'ask' : name.replace(/^browser_/, '');
  const res = await fetch(`${URL_BASE}/api/projects/${PROJECT}/browser/command`, {
    method: 'POST',
    headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ action, args, agent: AGENT, conversation: CONVERSATION }),
  });
  const r = (await res.json().catch(() => ({ ok: false, error: `The platform answered ${res.status}.` }))) as {
    ok: boolean;
    data?: unknown;
    error?: string;
  };
  if (name === 'approve') {
    // Claude Code's --permission-prompt-tool reads this JSON
    const allow = r.ok && (r.data as { allow?: boolean } | undefined)?.allow === true;
    const decision = allow
      ? { behavior: 'allow', updatedInput: (args.input as object) ?? {} }
      : { behavior: 'deny', message: r.error ?? 'The person did not allow it.' };
    return { content: [{ type: 'text', text: JSON.stringify(decision) }] };
  }
  const text = r.ok
    ? typeof r.data === 'string'
      ? r.data
      : JSON.stringify(r.data ?? 'done', null, 2)
    : `Failed: ${r.error}`;
  return { content: [{ type: 'text', text }], isError: !r.ok };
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
        serverInfo: { name: 'atelier-browser', version: '1.0.0' },
      },
    });
  else if (m.method === 'tools/list') send({ id: m.id, result: { tools: TOOLS } });
  else if (m.method === 'tools/call')
    void call(String(m.params?.name ?? ''), m.params?.arguments ?? {})
      .then((result) => send({ id: m.id, result }))
      .catch((e) =>
        send({
          id: m.id,
          result: { content: [{ type: 'text', text: `Failed: ${String(e?.message ?? e)}` }], isError: true },
        }),
      );
  else if (m.id !== undefined) send({ id: m.id, result: {} });
});
