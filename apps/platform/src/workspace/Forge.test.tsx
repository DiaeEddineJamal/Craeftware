/* Forge's thread and composer on beUI's Chat App parts (D133): a saved turn as beUI's Messages with its
 * activity, its table and how it ended; the composer (beUI's Prompt Input) sending, steering while the AI
 * works and stopping it, its + menu, the @mentions and an attached file inside the box. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newQueryClient, Providers } from '@/App';
import { Session, type Cli } from './AiHelper';
import { AttachmentsProvider } from './Attachments';
import { readActivity, stepsOf, type Turn } from './Thread';

// the highlighter stays loading (happy-dom cannot read shiki's inlined wasm)
vi.mock('shiki', () => ({ createHighlighter: () => new Promise(() => {}) }));
// the orbs draw on a canvas happy-dom has not
vi.mock('thinking-orbs', () => ({ ThinkingOrb: () => <span data-testid="orb" /> }));
MotionGlobalConfig.skipAnimations = true;

const P = 'aaaaaaaaaaaa';
const C = 'c00000000001';
const clis: Cli[] = [
  { name: 'claude', label: 'Claude Code', version: '2', signedIn: true, method: null },
  { name: 'codex', label: 'Codex CLI', version: '1', signedIn: true, method: null },
];

const saved: Turn = {
  id: 't1',
  at: '2026-12-21T10:04:00.000Z',
  cli: 'claude',
  prompt: 'List the routes for @Codex',
  web: true,
  said: ['Here they are:\n\n| Route | Method |\n|---|---|\n| /news | GET |\n| /essais | POST |'],
  actions: [
    'run r0',
    'Read custom/routes.ts',
    'Read custom/routes.ts',
    'Grep essais',
    'Edit custom/hooks.ts',
    'WebSearch nest routes',
    'WebFetch https://docs.nestjs.com/controllers',
  ],
  files: [{ path: 'custom/hooks.ts', kind: 'changed' }],
  outcome: 'applied',
  applied: ['custom/hooks.ts'],
  model: 'sonnet',
  usage: { input: 1000, output: 200 },
  steered: ['only the public ones'],
  memory: ['Routes live in custom/routes.ts'],
};

let conversation: { id: string; title: string; turns: Turn[]; run: null; review: null } | null;
let calls: { method: string; url: string; body?: any }[];
let sources: FakeSource[];
/** Holds the answer to a new request until the test lets it go. */
let hold: Promise<void> | null;

class FakeSource {
  onmessage: ((m: { data: string }) => void) | null = null;
  closed = false;
  constructor(public url: string) {
    sources.push(this);
  }
  close() {
    this.closed = true;
  }
  send(e: unknown) {
    act(() => this.onmessage?.({ data: JSON.stringify(e) }));
  }
}

beforeEach(() => {
  localStorage.setItem('fk-platform-locale', 'en');
  conversation = { id: C, title: 'Routes', turns: [saved], run: null, review: null };
  calls = [];
  sources = [];
  hold = null;
  vi.stubGlobal('EventSource', FakeSource);
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:preview', revokeObjectURL: () => {} }));
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = init?.body && typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
      calls.push({ method, url, body });
      const json = (b: unknown, status = 200) =>
        new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
      if (url === '/api/ai/models') return json({ claude: [], codex: [] });
      if (url === `/api/projects/${P}/ai/skills`)
        return json({ claude: [{ name: 'review', description: 'Look over the changes' }], codex: [] });
      if (url === '/api/ai') return json(clis);
      if (url === `/api/projects/${P}/conversations/${C}`) return json(conversation);
      if (url.endsWith('/turns')) {
        await hold;
        return json({ job: 'j1' });
      }
      if (url.endsWith('/steer')) return json({ mode: 'live' });
      if (url.includes('/atelier/uploads')) return json({ upload: 'u1', name: 'brief.pdf', size: 2048 });
      if (url.startsWith('/api/connectors') || url.endsWith('/conversations')) return json([]);
      if (url.endsWith('/atelier/context'))
        return json({ instructions: '', memory: [], shared: [], proposals: [], everyone: null, claude: [] });
      return json({});
    }),
  );
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

function forge(cid: string | undefined = C) {
  render(
    <Providers client={newQueryClient()}>
      <MemoryRouter initialEntries={[`/atelier/${P}/${cid ?? ''}`]}>
        <AttachmentsProvider>
          <Session projectId={P} cid={cid} clis={clis} />
        </AttachmentsProvider>
      </MemoryRouter>
    </Providers>,
  );
}

const box = () => screen.getByRole('textbox', { name: 'What you want' }) as HTMLTextAreaElement;
const type = (text: string) => fireEvent.change(box(), { target: { value: text, selectionStart: text.length } });

describe('a saved turn', () => {
  it('is a group of beUI messages: the request in a bubble, the reply with its header, steps, table and end', async () => {
    forge();
    const turn = await screen.findByRole('group', { name: saved.prompt });
    const [request, reply] = Array.from(turn.querySelectorAll<HTMLElement>('[data-slot="message"]'));
    expect(request!.dataset.from).toBe('user');
    expect(reply!.dataset.from).toBe('assistant');
    // the request in beUI's bubble, @Codex in its colour, and what was sent while the AI worked
    const bubble = request!.querySelector('[data-slot="message-bubble-content"]')!;
    expect(bubble.textContent).toBe(saved.prompt);
    expect(within(request!).getByText('@Codex').style.color).toBeTruthy();
    expect(within(request!).getByText('Sent while it worked')).toBeTruthy();
    expect(within(request!).getByText('only the public ones')).toBeTruthy();
    // the header: the CLI, the model, the time
    const header = reply!.querySelector('[data-slot="message-header"]')!;
    expect(header.textContent).toContain('Claude Code');
    expect(header.textContent).toContain('sonnet');
    expect(header.querySelector('time')!.getAttribute('dateTime')).toBe(saved.at);
    // the reply's table still draws, and the rail previews the reply's words alone (D122)
    const table = within(reply!).getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(reply!.querySelector('[data-slot="message-content"]')!.textContent).toContain('Here they are:');
    // how it ended and what it used, in the footer
    const footer = reply!.querySelector('[data-slot="message-footer"]')!;
    expect(footer.textContent).toContain('1 file applied');
    expect(footer.textContent).toContain('tokens');
    expect(within(reply!).getByText(/Routes live in custom\/routes.ts/)).toBeTruthy();
    // the page it opened, as a source under the words
    expect(within(reply!).getByRole('button', { name: /1 source/ })).toBeTruthy();
  });

  it('folds what the AI did into beUI’s Agent Activity, and opens it', async () => {
    forge();
    const summary = await screen.findByRole('button', { name: /Read 1 file/ });
    expect(summary.textContent).toContain('Changed 1 file');
    expect(summary.textContent).toContain('1 search in the project');
    expect(summary.textContent).toContain('1 web search');
    expect(summary.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(summary);
    const steps = screen.getByRole('region', { name: /Read 1 file/ });
    expect(within(steps).getByText('Edited')).toBeTruthy();
    expect(within(steps).getByText('custom/hooks.ts')).toBeTruthy();
    expect(within(steps).getByText('nest routes')).toBeTruthy();
    expect(within(steps).getByRole('link', { name: /docs.nestjs.com\/controllers/ })).toBeTruthy();
  });

  it('reads the activity lines as steps: one per file in a row, pages under their search', () => {
    expect(stepsOf(saved.actions).map((s) => s.kind)).toEqual(['read', 'grep', 'edit', 'web']);
    expect(stepsOf(['WebFetch https://a.dev', 'add src/x.ts', 'delete y.ts', 'TodoWrite'])).toEqual([
      { id: 's0', kind: 'page', target: 'https://a.dev' },
      { id: 's1', kind: 'write', target: 'src/x.ts' },
      { id: 's2', kind: 'delete', target: 'y.ts' },
    ]);
  });

  it('says in words what Sinopis’s own tools did, and names a connector’s readably (D187)', () => {
    const lines = [
      'ToolSearch select:mcp__x__y',
      'MCP atelier-browser project_pull',
      'MCP atelier-browser browser_open',
      'MCP atelier-browser browser_screenshot',
      'MCP claude_ai_Notion notion-search',
      'MCP mcp__linear__get_issue',
      'MCP Teleport',
    ];
    expect(stepsOf(lines).map((s) => [s.kind, 'target' in s ? s.target : ''])).toEqual([
      ['own', 'pull'],
      ['own', 'browser'],
      ['tool', 'Notion · notion search'],
      ['tool', 'linear · get issue'],
      ['tool', 'Teleport'],
    ]);
  });

  it('knows what is running until its result comes (D187)', () => {
    const doing = (x: object) => `doing ${JSON.stringify(x)}`;
    expect(readActivity([doing({ command: 'npm ci' })])).toMatchObject({
      state: 'running',
      detail: 'npm ci',
      text: '',
    });
    const ended = `tool ${JSON.stringify({ command: 'npm ci', output: '', exit: 0 })}`;
    expect(readActivity([doing({ command: 'npm ci' }), ended])).toMatchObject({ state: 'thinking', detail: undefined });
    const ours = readActivity([doing({ tool: 'atelier-browser project_run' })]);
    expect(ours).toMatchObject({ state: 'using', own: 'run', detail: undefined, text: '' });
  });
});

describe('the composer', () => {
  it('sends a request, shows the turn at work, steers it and stops it', async () => {
    forge();
    await screen.findByRole('group', { name: saved.prompt });
    type('Add a contact page');
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/turns'))).toBe(true));
    const turn = calls.find((c) => c.url.endsWith('/turns'))!;
    expect(turn.body).toMatchObject({ cli: 'claude', prompt: 'Add a contact page' });
    expect(box().value).toBe('');
    await waitFor(() => expect(sources.some((s) => s.url === '/api/jobs/j1/events')).toBe(true));
    const job = sources.find((s) => s.url === '/api/jobs/j1/events')!;
    job.send({ type: 'line', text: 'run r1' });
    // working: the orb and beUI's shimmer with the state, then the steps and the words as they come
    const live = screen.getByRole('group', { name: 'Add a contact page' });
    expect(within(live).getByRole('status').textContent).toContain('Thinking');
    job.send({ type: 'line', text: 'Read src/App.tsx' });
    job.send({ type: 'line', text: 'Looking at **the router**.' });
    expect(within(live).getByText('Reading the project')).toBeTruthy();
    expect(within(live).getByText('the router').tagName).toBe('STRONG');

    // typed while it works: the button sends, to /steer
    type('use the blue one');
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/steer'))).toBe(true));
    expect(calls.find((c) => c.url.endsWith('/steer'))!.body).toEqual({ text: 'use the blue one' });
    expect(await within(live).findByText('use the blue one')).toBeTruthy();

    // an empty box stops it
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(calls.some((c) => c.url === `/api/projects/${P}/conversations/${C}/stop`)).toBe(true));
  });

  it('keeps a message typed while a request is on its way, instead of sending a second request', async () => {
    forge();
    await screen.findByRole('group', { name: saved.prompt });
    let release = () => {};
    hold = new Promise((r) => (release = r));
    type('Add a contact page');
    fireEvent.keyDown(box(), { key: 'Enter' });
    await waitFor(() => expect(calls.filter((c) => c.url.endsWith('/turns'))).toHaveLength(1));
    // it shows in the thread at once, before the platform has answered (D174)
    expect(screen.getByRole('group', { name: 'Add a contact page' })).toBeTruthy();
    type('make it blue');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(box().value).toBe('make it blue');
    expect(calls.filter((c) => c.url.endsWith('/turns') || c.url.endsWith('/steer'))).toHaveLength(1);
    // once the run has started, the same message steers it
    await act(async () => release());
    await waitFor(() => expect(sources.some((s) => s.url === '/api/jobs/j1/events')).toBe(true));
    fireEvent.keyDown(box(), { key: 'Enter' });
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/steer'))).toBe(true));
  });

  it('takes a request the platform refused out of the thread, and puts it back in the box', async () => {
    forge();
    await screen.findByRole('group', { name: saved.prompt });
    let refuse = (_e: Error) => {};
    hold = new Promise((_r, no) => (refuse = no));
    type('Add a contact page');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(await screen.findByRole('group', { name: 'Add a contact page' })).toBeTruthy();
    await act(async () => refuse(new Error('down')));
    await waitFor(() => expect(box().value).toBe('Add a contact page'));
    expect(screen.queryByRole('group', { name: 'Add a contact page' })).toBeNull();
  });

  it('opens the + menu; Slash commands opens beUI’s list of the skills', async () => {
    forge();
    await screen.findByRole('group', { name: saved.prompt });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('button', { name: /Add files or photos/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Slash commands' }));
    expect(box().value).toBe('/');
    const list = await screen.findByRole('listbox', { name: 'Skills' });
    expect(within(list).getByRole('option').textContent).toContain('/review');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(box().value).toBe('/review ');
    // the skill stays in the text, coloured by the layer behind it
    expect(document.querySelector('[data-slot="prompt-input-decoration"] mark')!.textContent).toBe('/review');
  });

  it('offers the AIs after @, and colours the mention once picked', async () => {
    forge();
    await screen.findByRole('group', { name: saved.prompt });
    type('ask @');
    const list = screen.getByRole('listbox', { name: 'AIs and files' });
    expect(
      within(list)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['@ClaudeAsk Claude Code', '@CodexAsk Codex CLI']);
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(box().value).toBe('ask @Codex ');
    expect(document.querySelector('[data-slot="prompt-input-decoration"] mark')!.textContent).toBe('@Codex');
  });

  it('attaches a pasted file as a card inside the box, and sends it with the request', async () => {
    forge();
    await screen.findByRole('group', { name: saved.prompt });
    const file = new File(['%PDF'], 'brief.pdf', { type: 'application/pdf' });
    fireEvent.paste(box(), { clipboardData: { files: [file] } });
    const form = box().closest('form')!;
    expect(await within(form).findByText('brief.pdf')).toBeTruthy();
    type('Read the brief');
    fireEvent.keyDown(box(), { key: 'Enter' });
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/turns'))).toBe(true));
    expect(calls.find((c) => c.url.endsWith('/turns'))!.body).toMatchObject({
      files: ['u1'],
      attachments: [{ upload: 'u1', name: 'brief.pdf', size: 2048 }],
    });
  });
});
