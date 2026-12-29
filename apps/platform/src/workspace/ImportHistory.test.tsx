/* The import step (D127): its groups, what cannot be read, what is disabled, and only what is ticked sent. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newQueryClient, Providers } from '@/App';
import { Dialog, DialogContent } from '@craeftware/ui/dialog';
import { ImportStep, type ImportScan } from './ImportHistory';

// motion's Web Animations path meets happy-dom's cancelled animations when a box toggles: its JS path instead
delete (Element.prototype as { animate?: unknown }).animate;

const recent = new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString();
const old = new Date(Date.now() - 200 * 24 * 3600 * 1000).toISOString();
const scan = (o: Partial<ImportScan> = {}): ImportScan => ({
  sessions: [
    {
      cli: 'claude',
      id: 'c1',
      title: 'Login page',
      at: recent,
      size: 12_000,
      worktree: false,
      readable: true,
      imported: false,
    },
    {
      cli: 'codex',
      id: 'x1',
      title: 'Contact form',
      at: recent,
      size: 4000,
      worktree: true,
      readable: true,
      imported: false,
    },
    {
      cli: 'claude',
      id: 'c2',
      title: 'Old idea',
      at: old,
      size: 900,
      worktree: false,
      readable: true,
      imported: false,
    },
    {
      cli: 'claude',
      id: 'c3',
      title: 'Already here',
      at: recent,
      size: 900,
      worktree: false,
      readable: true,
      imported: true,
    },
  ],
  instructions: [
    { file: 'CLAUDE.md', size: 200, readBy: ['claude'], suggested: false },
    { file: 'AGENTS.md', size: 300, readBy: ['codex'], suggested: true },
    { file: '.cursorrules', size: 9000, readBy: [], suggested: true },
  ],
  room: 1000,
  skills: { claude: [{ name: 'deploy', description: 'Ship it' }], codex: [] },
  other: { cursor: true, windsurf: false },
  ...o,
});

function mount(s: ImportScan, routes: Record<string, (body: any) => [number, unknown]> = {}) {
  localStorage.setItem('fk-platform-locale', 'en');
  const sent: { key: string; body: any }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const key = `${init.method ?? 'GET'} ${url}`;
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      sent.push({ key, body });
      const [status, json] = routes[key]?.(body) ?? [404, { error: 'x' }];
      return new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json' } });
    }),
  );
  const onDone = vi.fn();
  render(
    <Providers client={newQueryClient()}>
      <Dialog open onOpenChange={() => {}}>
        <DialogContent>
          <ImportStep projectId="p1" scan={s} onDone={onDone} />
        </DialogContent>
      </Dialog>
    </Providers>,
  );
  return { sent, onDone };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const box = (name: string | RegExp) => screen.getByRole('checkbox', { name });
const checked = (name: string | RegExp) => box(name).getAttribute('aria-checked') === 'true';

describe('the import step', () => {
  it('shows the groups and says plainly what cannot be read', async () => {
    mount(scan());
    expect(await screen.findByText('Bring in what the AIs know')).toBeTruthy();
    expect(screen.getByText('Conversations')).toBeTruthy();
    expect(screen.getByText('Instruction files')).toBeTruthy();
    expect(screen.getByText('Worktree')).toBeTruthy();
    expect(screen.getByText('deploy')).toBeTruthy();
    expect(screen.getByText('They stay in the folder; Claude Code finds them by itself.')).toBeTruthy();
    expect(screen.getByText(/Cursor keeps its chats in its own database/)).toBeTruthy();
    expect(screen.queryByText(/Windsurf keeps its chats/)).toBeNull();
    expect(screen.getByText(/Chats on claude.ai and chatgpt.com stay online/)).toBeTruthy();
    expect(screen.getByText(/Claude Code already reads this file/)).toBeTruthy();
  });

  it('ticks recent sessions and suggested files that fit, and disables what is in or too long', async () => {
    mount(scan());
    await screen.findByText('Login page');
    expect(checked('Login page')).toBe(true);
    expect(checked('Contact form')).toBe(true);
    expect(checked('Old idea')).toBe(false);
    expect(box('Already here').hasAttribute('disabled')).toBe(true);
    expect(checked('Already here')).toBe(true);
    expect(screen.getByText('Already in Sinopis')).toBeTruthy();
    expect(checked('CLAUDE.md')).toBe(false);
    expect(checked('AGENTS.md')).toBe(true);
    expect(box('.cursorrules').hasAttribute('disabled')).toBe(true);
    expect(screen.getByText(/Too long for the room left \(9000 characters\)/)).toBeTruthy();
    expect(screen.getByText(/700 characters left/)).toBeTruthy();
    // the summary is off by default
    expect(checked(/Also add a short summary/)).toBe(false);
  });

  it('gives only the title its own direction, and file names left to right', async () => {
    mount(scan());
    const title = await screen.findByText('Login page');
    expect(title.tagName).toBe('BDI');
    expect(title.getAttribute('dir')).toBe('auto');
    // the row itself follows the page's direction
    expect(box('Login page').closest('[dir="auto"]')).toBe(null);
    const file = screen.getByText('.cursorrules');
    expect(file.tagName).toBe('BDI');
    expect(file.getAttribute('dir')).toBe('ltr');
    expect(file.className).toContain('font-mono');
  });

  it('sends only what is ticked, then reports what came in', async () => {
    const events = vi.fn();
    vi.stubGlobal(
      'EventSource',
      class {
        onmessage: ((m: { data: string }) => void) | null = null;
        constructor() {
          events();
          setTimeout(() =>
            this.onmessage?.({
              data: JSON.stringify({
                type: 'done',
                result: { conversations: 1, skipped: 0, failed: 0, instructions: 0, notes: 0, unsummarized: [] },
              }),
            }),
          );
        }
        close() {}
      },
    );
    const { sent, onDone } = mount(scan(), {
      'POST /api/projects/p1/atelier/import': () => [200, { job: 'j1' }],
    });
    await screen.findByText('Login page');
    fireEvent.click(box('Contact form'));
    fireEvent.click(box('AGENTS.md'));
    fireEvent.click(box(/Also add a short summary/));
    fireEvent.click(screen.getByRole('button', { name: 'Bring in' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(sent.find((s) => s.key === 'POST /api/projects/p1/atelier/import')?.body).toEqual({
      sessions: [{ cli: 'claude', id: 'c1' }],
      instructions: [],
      summary: true,
    });
    expect(events).toHaveBeenCalledOnce();
  });

  it('select none, then nothing to bring in', async () => {
    mount(scan({ instructions: [] }));
    await screen.findByText('Login page');
    fireEvent.click(screen.getByRole('button', { name: 'Select none' }));
    expect(checked('Login page')).toBe(false);
    expect(screen.getByRole('button', { name: 'Bring in' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    expect(checked('Old idea')).toBe(true);
  });

  it('says when nothing was found, with only a way out', async () => {
    const { onDone } = mount(scan({ sessions: [], instructions: [], skills: { claude: [], codex: [] } }));
    expect(await screen.findByText('No earlier AI work was found for this folder.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Bring in' })).toBeNull();
    fireEvent.click(
      within(screen.getByRole('dialog'))
        .getAllByRole('button', { name: 'Close' })
        .find((b) => b.textContent === 'Close')!,
    );
    expect(onDone).toHaveBeenCalled();
  });
});
