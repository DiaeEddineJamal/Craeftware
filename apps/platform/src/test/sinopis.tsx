/* The whole Sinopis page for tests, on a stand-in for the server: its conversations, the events it sends
 * (jobs, the AIs' questions), and what the page asks of it. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { vi } from 'vitest';
import { newQueryClient, Providers } from '@/App';
import { Shell } from '@/Shell';
import { AiPage } from '@/workspace/AiHelper';

export const P = 'aaaaaaaaaaaa';
export const A = 'c00000000001';
export const B = 'c00000000002';

export class FakeSource {
  static all: FakeSource[] = [];
  onmessage: ((m: { data: string }) => void) | null = null;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readyState = 1;
  closed = false;
  constructor(public url: string) {
    FakeSource.all.push(this);
  }
  close() {
    this.closed = true;
  }
  send(e: unknown) {
    act(() => this.onmessage?.({ data: JSON.stringify(e) }));
  }
  /** The open stream of an address. */
  static at = (url: string) => FakeSource.all.filter((s) => s.url.split('?')[0] === url && !s.closed).at(-1)!;
}

export type Call = { method: string; url: string; body?: any };

/** `answer`: the test's own answers, tried first (a value, a Response, or undefined to fall through). */
export function fakeServer(answer: (c: Call) => unknown = () => undefined) {
  FakeSource.all = [];
  const calls: Call[] = [];
  const conversation = (id: string, title: string) => ({
    id,
    title,
    createdAt: '2026-12-21T10:00:00.000Z',
    updatedAt: '2026-12-21T10:00:00.000Z',
    turns: [] as unknown[],
    run: null,
    review: null,
  });
  const conversations: Record<string, any> = { [A]: conversation(A, 'Colours'), [B]: conversation(B, 'Fonts') };
  vi.stubGlobal('EventSource', FakeSource);
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:preview', revokeObjectURL: () => {} }));
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body && typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
      const call = { method: init?.method ?? 'GET', url, body };
      calls.push(call);
      const own = await answer(call);
      if (own instanceof Response) return own;
      const json = (b: unknown) =>
        new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
      if (own !== undefined) return json(own);
      if (url === '/api/projects') return json([{ id: P, name: 'demo', kind: 'template', found: true }]);
      if (url === `/api/projects/${P}`) return json({ id: P, name: 'demo', kind: 'template', found: true });
      if (url === '/api/ai')
        return json([
          { name: 'claude', label: 'Claude Code', version: '2', signedIn: true, method: null },
          { name: 'codex', label: 'Codex CLI', version: '1', signedIn: true, method: null },
        ]);
      if (url === '/api/ai/models') return json({ claude: [], codex: [] });
      if (url === `/api/projects/${P}/conversations`)
        return call.method === 'POST'
          ? json((conversations.c00000000003 = conversation('c00000000003', '')))
          : json(Object.values(conversations).map((c) => ({ ...c, turns: c.turns.length })));
      const one = new RegExp(`^/api/projects/${P}/conversations/([0-9a-f]{12})$`).exec(url)?.[1];
      if (one && conversations[one]) return json(conversations[one]);
      if (url.endsWith('/ai/skills')) return json({ claude: [], codex: [] });
      if (/connectors|\/folders|terminals/.test(url)) return json([]);
      if (url.endsWith('/atelier/context'))
        return json({ instructions: '', memory: [], shared: [], proposals: [], everyone: null, claude: [] });
      if (url.includes('/atelier/activity'))
        return json({
          ...{ project: 'C:/demo', copy: null, git: null, repo: null, variables: [], waiting: [], working: [] },
          used: { input: 0, output: 0, cost: 0 },
        });
      return json({});
    }),
  );
  return { calls, conversations };
}

/** The page on a conversation (or a new one), with a way to go to another. */
export function openSinopis(cid = '') {
  const router = createMemoryRouter(
    // in the platform's frame, whose sidebar holds the conversations (D177)
    [{ element: <Shell />, children: [{ path: '/atelier/:id/:cid?', element: <AiPage /> }] }],
    { initialEntries: [`/atelier/${P}/${cid}`] },
  );
  const view = render(
    <Providers client={newQueryClient()}>
      <RouterProvider router={router} />
    </Providers>,
  );
  return { ...view, router, go: (id: string) => act(async () => void (await router.navigate(`/atelier/${P}/${id}`))) };
}

export const box = () => screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'What you want' });

/** Opens something beside the conversation, from the bar's button or the + of the panel (D203). */
export async function openTab(name: string) {
  const more = screen.queryByRole('button', { name: 'Open another tab' });
  fireEvent.click(more ?? (await screen.findByRole('button', { name: 'Side panel' })));
  fireEvent.click(await screen.findByRole('menuitem', { name }));
}
