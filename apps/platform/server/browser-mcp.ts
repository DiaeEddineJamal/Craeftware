/*
 * atelier-browser (DECISIONS.md D116): the MCP server Craeftware gives Claude Code and Codex in every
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

// kept short: their definitions go to the AI with every request (D153)
const text = { type: 'string' };
const tool = (name: string, description: string, properties: object = {}, ...required: string[]) => ({
  name,
  description,
  inputSchema: { type: 'object', properties, ...(required.length ? { required } : {}) },
});
const ref = { type: 'string', description: 'From browser_snapshot, like "e12"' };
const ALL = [
  tool(
    'ask_person',
    'Ask the person and wait for the answer, when the request is unclear or a choice is theirs. Give short options when the choices are clear.',
    { question: text, options: { type: 'array', items: text }, multiple: { type: 'boolean' } },
    'question',
  ),
  tool(
    'ask_secret',
    'Ask the person for a password or key: typed in a private card, kept as a variable of the project, never shown to you. name: like STRIPE_KEY.',
    { name: text, why: text },
    'name',
    'why',
  ),
  tool(
    'approve',
    'For the CLI: asks the person to allow a tool use.',
    { tool_name: text, input: { type: 'object' } },
    'tool_name',
  ),
  tool(
    'browser_open',
    'Open a page in Sinopis\'s browser and read it: "backoffice" (the project\'s, started if needed) or "localhost:PORT/path".',
    { target: text },
    'target',
  ),
  tool('browser_snapshot', 'Read the page: address, title, text, and elements with their refs.'),
  tool('browser_screenshot', 'See the visible page as an image. To read text, browser_snapshot costs less.'),
  tool('browser_view', "Set the page's width and light or dark mode.", {
    width: { enum: ['phone', 'tablet', 'desktop'] },
    dark: { type: 'boolean' },
  }),
  tool('browser_wait', 'Wait until a text or a CSS selector shows (or is gone), 20 s at most.', {
    text,
    selector: text,
    gone: { type: 'boolean' },
  }),
  tool('browser_logs', "The page's console errors and failed requests since it loaded."),
  tool('browser_click', 'Click an element.', { ref }, 'ref'),
  tool(
    'browser_type',
    'Type into a field; submit presses Enter after.',
    { ref, text, submit: { type: 'boolean' } },
    'ref',
    'text',
  ),
  tool('browser_press', 'Press a key (Enter, Escape, Tab…).', { key: text }, 'key'),
  tool('browser_scroll', 'Scroll the page.', { direction: { enum: ['down', 'up'] } }, 'direction'),
  tool('browser_navigate', 'Go to a path on the same site, like "/admin/pages".', { path: text }, 'path'),
  tool('browser_back', 'Go back a page.'),
  tool(
    'project_run',
    'Install the project if needed, start it, open it in the browser and read the page. It stays on after you finish.',
  ),
  tool('project_try', 'Run your working copy as it is now and open it in the browser. Again after other changes.', {
    path: text,
  }),
  tool(
    'project_pull',
    'Pull the project and your working copy up to date; your changes are kept. settled: files an earlier pull said clash, once you merged them.',
    { settled: { type: 'array', items: text } },
  ),
];

/** In a chat, the question alone (D207). */
const TOOLS = process.env.FK_TOOLS === 'ask' ? ALL.slice(0, 1) : ALL;

const send = (msg: object) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');

async function call(name: string, args: Record<string, unknown>) {
  const action = name === 'ask_person' ? 'ask' : name === 'ask_secret' ? 'secret' : name.replace(/^browser_/, '');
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
  // a picture goes as one, so the AI sees it (D153)
  const image = /^data:(image\/(?:png|jpeg));base64,(.+)$/.exec(
    (r.ok && (r.data as { image?: string } | undefined)?.image) || '',
  );
  if (image) return { content: [{ type: 'image', data: image[2], mimeType: image[1] }] };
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
    void call(TOOLS.find((x) => x.name === m.params?.name)?.name ?? 'none', m.params?.arguments ?? {})
      .then((result) => send({ id: m.id, result }))
      .catch((e) =>
        send({
          id: m.id,
          result: { content: [{ type: 'text', text: `Failed: ${String(e?.message ?? e)}` }], isError: true },
        }),
      );
  else if (m.id !== undefined) send({ id: m.id, result: {} });
});
