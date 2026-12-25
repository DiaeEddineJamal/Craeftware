/* Forge's sidebar on beUI's full AI Sidebar (D132): folders and pins, a move into another project refused by
 * the server and rolled back, the menu's Move to, and rename in place. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newQueryClient, Providers } from '@/App';
import { ArchivedDialog } from './Archived';
import { buildTree, ProjectTree, type ConvFolder, type ConvSummary } from './Atelier';

const A = 'aaaaaaaaaaaa';
const B = 'bbbbbbbbbbbb';
const at = (n: number) => `2026-12-2${n}T10:00:00.000Z`;

let convs: Record<string, ConvSummary[]>;
let folders: Record<string, ConvFolder[]>;
let calls: { method: string; url: string; body?: any }[];

beforeEach(() => {
  localStorage.setItem('fk-platform-locale', 'en');
  convs = {
    [A]: [
      { id: 'c00000000001', title: 'Loose', updatedAt: at(3) },
      { id: 'c00000000002', title: 'Pinned one', updatedAt: at(2), pinned: true },
      { id: 'c00000000003', title: 'In docs', updatedAt: at(1), folder: 'f00000000001' },
    ],
    [B]: [{ id: 'c00000000004', title: 'Other chat', updatedAt: at(1), folder: 'f00000000002' }],
  };
  folders = {
    [A]: [{ id: 'f00000000001', name: 'Docs', parent: null }],
    [B]: [{ id: 'f00000000002', name: 'Theirs', parent: null }],
  };
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, url, body });
      const json = (b: unknown, status = 200) =>
        new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
      if (url === '/api/projects')
        return json([
          { id: A, name: 'Alpha', path: '/a', found: true, kind: 'scratch' },
          { id: B, name: 'Beta', path: '/b', found: true, kind: 'template' },
        ]);
      const m = url.match(/^\/api\/projects\/(\w+)\/(conversations|folders)(?:\/(\w+))?$/)!;
      const [, pid, what, id] = m;
      if (method === 'GET') return json(what === 'folders' ? folders[pid!] : convs[pid!]);
      // the server's rule: a conversation stays in its project
      if (body?.project && body.project !== pid) return json({ error: 'move_other_project' }, 400);
      if (what === 'folders' && method === 'POST') {
        const f = { id: 'f00000000009', name: body.name, parent: body.parent ?? null };
        folders[pid!] = [...folders[pid!]!, f];
        return json(f);
      }
      if (what === 'conversations' && method === 'PATCH') {
        const c = convs[pid!]!.find((x) => x.id === id)!;
        if (body.folder !== undefined) c.folder = body.folder;
        if (body.pinned !== undefined) c.pinned = body.pinned;
        if (body.archived !== undefined) c.archived = body.archived ? at(4) : undefined;
        if (body.title !== undefined) c.title = body.title;
        return json(c);
      }
      if (what === 'folders' && method === 'PATCH') {
        const f = folders[pid!]!.find((x) => x.id === id)!;
        if (body.name !== undefined) f.name = body.name;
        return json(f);
      }
      return json({ ok: true });
    }),
  );
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

/** Where the router is: a menu action must not open the row it belongs to. */
function Where() {
  return <output aria-label="where">{useLocation().pathname}</output>;
}

function tree(cid?: string) {
  render(
    <Providers client={newQueryClient()}>
      <MemoryRouter>
        <ProjectTree projectId={A} cid={cid} query="" />
        <Where />
      </MemoryRouter>
    </Providers>,
  );
  return screen.findByRole('treeitem', { name: /Loose/ });
}

const rows = () => screen.getAllByRole('treeitem').map((r) => r.textContent?.trim());
const row = (name: string) => screen.getByRole('treeitem', { name: new RegExp(name) });

describe('the tree', () => {
  it('shows pinned conversations first with beUI’s bookmark, then folders, then the rest', () => {
    const items = buildTree(
      [{ id: A, name: 'Alpha' }],
      [convs[A]],
      [[...folders[A]!, { id: 'f00000000003', name: 'Archive', parent: 'f00000000001' }]],
      '',
      'Untitled',
    );
    expect(items[0]!.children!.map((x) => [x.label, x.kind])).toEqual([
      ['Pinned one', 'bookmark'],
      ['Docs', 'folder'],
      ['Loose', 'file'],
    ]);
    // a folder in a folder, before the conversations filed there
    expect(items[0]!.children![1]!.children!.map((x) => x.label)).toEqual(['Archive', 'In docs']);
  });

  it('keeps, while searching, the matches and the folders on the way to them', () => {
    const [p] = buildTree([{ id: A, name: 'Alpha' }], [convs[A]], [folders[A]], 'docs', 'Untitled');
    // "Docs" matches by name: with all it holds
    expect(p!.children!.map((x) => x.label)).toEqual(['Docs']);
    const [q] = buildTree([{ id: A, name: 'Alpha' }], [convs[A]], [folders[A]], 'in d', 'Untitled');
    expect(q!.children!.map((x) => [x.label, x.children?.map((c) => c.label)])).toEqual([['Docs', ['In docs']]]);
  });

  it('renders the projects, folders and pins, and opens a folder', async () => {
    await tree();
    expect(rows()).toEqual(['Alpha', 'Pinned one', 'Docs', 'Loose', 'Beta']);
    expect(row('Docs').getAttribute('aria-level')).toBe('2');
    fireEvent.click(row('Docs'));
    expect(await screen.findByRole('treeitem', { name: /In docs/ })).toBeTruthy();
    expect(row('In docs').getAttribute('aria-level')).toBe('3');
  });

  it('shows which conversations have a pull request, how it stands, and what waits for review (D185)', async () => {
    convs[A] = [
      { id: 'c00000000001', title: 'Open one', updatedAt: at(3), pull: { number: 7, state: 'open' }, review: true },
      { id: 'c00000000002', title: 'Merged one', updatedAt: at(2), pull: { number: 8, state: 'merged' } },
      { id: 'c00000000003', title: 'Loose', updatedAt: at(1) },
    ];
    await tree();
    expect(within(row('Open one')).getByRole('img', { name: /^Pull request 7, open · / })).toBeTruthy();
    expect(within(row('Merged one')).getByRole('img', { name: 'Pull request 8, merged' })).toBeTruthy();
    expect(within(row('Loose')).queryByRole('img', { name: /Pull request/ })).toBeNull();
  });

  it('puts a conversation away from its menu, with the way back, and lists it (D188)', async () => {
    await tree();
    fireEvent.click(within(row('Loose')).getByRole('button', { name: 'Actions for Loose' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(screen.queryByRole('treeitem', { name: /Loose/ })).toBeNull());
    expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({ body: { archived: true } });
    // a search still finds it
    const [p] = buildTree([{ id: A, name: 'Alpha' }], [convs[A]], [folders[A]], 'loose', 'Untitled');
    expect(p!.children!.map((x) => x.label)).toEqual(['Loose']);
    render(
      <Providers client={newQueryClient()}>
        <MemoryRouter>
          <ArchivedDialog open onClose={() => {}} />
        </MemoryRouter>
      </Providers>,
    );
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.click(await dialog.findByRole('button', { name: 'Bring “Loose” back' }));
    expect(await dialog.findByText('No archived conversation.')).toBeTruthy();
    expect(convs[A]![0]!.archived).toBeUndefined();
  });

  it('rolls back a conversation dropped into another project, saying why', async () => {
    await tree();
    fireEvent.click(row('Beta'));
    const target = await screen.findByRole('treeitem', { name: /Theirs/ });
    const dataTransfer = { setData: () => {}, effectAllowed: '' };
    fireEvent.dragStart(row('Loose'), { dataTransfer });
    // happy-dom gives rows no size: the drop lands after the folder, in Beta
    fireEvent.dragOver(target, { dataTransfer });
    await act(async () => {
      fireEvent.drop(target, { dataTransfer });
    });
    expect(
      await screen.findByText(/A conversation stays in its project: its context, working copy and memory/),
    ).toBeTruthy();
    // asked of the server with where it was dropped, refused, and back where it was
    expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({
      url: `/api/projects/${A}/conversations/c00000000001`,
      body: { project: B },
    });
    await waitFor(() => expect(rows()).toEqual(['Alpha', 'Pinned one', 'Docs', 'Loose', 'Beta', 'Theirs']));
    expect(convs[A]!.find((c) => c.id === 'c00000000001')!.folder).toBeUndefined();
  });

  it('moves a conversation to a folder of its project from its menu, and pins it', async () => {
    await tree();
    fireEvent.click(within(row('Loose')).getByRole('button', { name: 'Actions for Loose' }));
    const moveTo = await screen.findByRole('group', { name: 'Move to' });
    // its own project's folders only; not Beta's
    expect(within(moveTo).queryByRole('button', { name: 'Theirs' })).toBeNull();
    fireEvent.click(within(moveTo).getByRole('button', { name: 'Docs' }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({
        url: `/api/projects/${A}/conversations/c00000000001`,
        body: { project: A, folder: 'f00000000001' },
      }),
    );
    await waitFor(() => expect(rows()).toEqual(['Alpha', 'Pinned one', 'Docs', 'Beta']));
    // the menu's click stayed the menu's: the conversation was not opened on the way
    expect(screen.getByLabelText('where').textContent).toBe('/');
    fireEvent.click(within(row('Pinned one')).getByRole('button', { name: 'Actions for Pinned one' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Unpin' }));
    await waitFor(() =>
      expect(calls.filter((c) => c.method === 'PATCH').at(-1)).toMatchObject({ body: { pinned: false } }),
    );
  });

  it('renames a conversation and a folder in place', async () => {
    await tree();
    fireEvent.doubleClick(row('Loose'));
    const input = await screen.findByRole('textbox', { name: 'Rename Loose' });
    fireEvent.change(input, { target: { value: 'Better name' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({
        url: `/api/projects/${A}/conversations/c00000000001`,
        body: { title: 'Better name' },
      }),
    );
    expect(await screen.findByRole('treeitem', { name: /Better name/ })).toBeTruthy();

    fireEvent.click(within(row('Docs')).getByRole('button', { name: 'Actions for Docs' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Rename' }));
    const folder = await screen.findByRole('textbox', { name: 'Rename Docs' });
    fireEvent.change(folder, { target: { value: 'Specs' } });
    fireEvent.keyDown(folder, { key: 'Enter' });
    await waitFor(() =>
      expect(calls.filter((c) => c.method === 'PATCH').at(-1)).toMatchObject({
        url: `/api/projects/${A}/folders/f00000000001`,
        body: { name: 'Specs' },
      }),
    );
  });

  it('makes a new folder from a project’s menu and names it in place', async () => {
    await tree();
    fireEvent.click(within(row('Alpha')).getByRole('button', { name: 'Actions for Alpha' }));
    fireEvent.click(await screen.findByRole('button', { name: 'New folder' }));
    expect(await screen.findByRole('textbox', { name: 'Rename New folder' })).toBeTruthy();
    expect(calls.find((c) => c.method === 'POST')).toMatchObject({
      url: `/api/projects/${A}/folders`,
      body: { name: 'New folder', parent: null },
    });
  });
});
