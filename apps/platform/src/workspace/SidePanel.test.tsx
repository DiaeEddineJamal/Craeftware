/* The right panel as tabs (D203): what opens there, several of a kind, what is kept, the changes, a side chat. */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { A, B, FakeSource, fakeServer, openSinopis, openTab, P, type Call } from '@/test/sinopis';
import { panelKey } from './SidePanel';

// motion's own animations: happy-dom ends them in a way motion does not expect
delete (Element.prototype as { animate?: unknown }).animate;
// the highlighter stays loading, and what only decorates is not drawn: happy-dom can run neither
vi.mock('shiki', () => ({ createHighlighter: () => new Promise(() => {}) }));
vi.mock('thinking-orbs', () => ({ ThinkingOrb: () => <span /> }));
vi.mock('@craeftware/ui/rare/matrix-orb', () => ({ default: () => <span /> }));

let made = 0;
const shells = (c: Call) => {
  if (c.url === `/api/projects/${P}/terminals`)
    return { id: `sh${++made}`, cwd: 'C:/demo', title: 'project', alive: true };
  if (c.url.endsWith('/version')) return null;
  if (c.url === '/api/terminals') return [{ id: 'sh1', cwd: 'C:/demo', title: 'project', alive: true }];
  return undefined;
};
beforeEach(() => {
  made = 0;
  localStorage.setItem('fk-platform-locale', 'en');
  Element.prototype.scrollIntoView = vi.fn();
  // wide enough for the two
  vi.stubGlobal('innerWidth', 1440);
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});
const tabs = () =>
  screen.queryAllByRole('tab').map((x) => `${x.textContent}${x.getAttribute('aria-selected') === 'true' ? '*' : ''}`);
/** Sends a message, answered at once. */
const type = async (text: string) => {
  const message = screen.getByRole('textbox', { name: 'What you want' });
  fireEvent.change(message, { target: { value: text } });
  await act(async () => void fireEvent.keyDown(message, { key: 'Enter' }));
  await waitFor(() => expect(FakeSource.at('/api/jobs/j1/events')).toBeTruthy());
  FakeSource.at('/api/jobs/j1/events').send({ type: 'done', result: {} });
};
const names = () => tabs().map((x) => x.replace('*', ''));

it('opens what is chosen as a tab, several terminals but one Files, and closes them one by one', async () => {
  const { calls } = fakeServer(shells);
  openSinopis(A);
  await openTab('Terminal');
  await openTab('Files');
  await openTab('Terminal');
  expect(tabs()).toEqual(['Terminal', 'Files', 'Terminal 2*']);
  await openTab('Files');
  expect(tabs()).toEqual(['Terminal', 'Files*', 'Terminal 2']);
  await waitFor(() => expect(made).toBe(2));
  // the one in front only is seen; the others stay as they are
  expect(screen.getAllByRole('tabpanel')).toHaveLength(3);
  fireEvent.keyDown(screen.getByRole('tab', { selected: true }), { key: 'ArrowRight' });
  expect(tabs()[2]).toBe('Terminal 2*');
  // what runs in a terminal ends with its tab
  fireEvent.click(screen.getByRole('button', { name: 'Close Terminal 2' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/terminals/sh2')).toBe(true));
  expect(tabs()).toEqual(['Terminal', 'Files*']);
  // one behind closes by its own ×, and the one in front stays there
  fireEvent.click(screen.getByRole('button', { name: 'Close Terminal' }));
  expect(tabs()).toEqual(['Files*']);
  fireEvent.click(screen.getByRole('button', { name: 'Close Files' }));
  expect(screen.queryByRole('complementary', { name: 'Panel' })).toBeNull();
});

it('is hidden and shown by its button, what is in it going on, and is kept for next time with its shells', async () => {
  const { calls } = fakeServer(shells);
  const { unmount } = openSinopis(A);
  await openTab('Terminal');
  await waitFor(() => expect(FakeSource.at('/api/terminals/sh1/events')).toBeTruthy());
  const panel = screen.getByRole('complementary', { name: 'Panel' });
  fireEvent.click(within(panel).getByRole('button', { name: 'Side panel' }));
  expect(panel.className).toContain('hidden');
  expect(FakeSource.at('/api/terminals/sh1/events')).toBeTruthy();
  fireEvent.click(screen.getAllByRole('button', { name: 'Side panel' })[0]!);
  expect(panel.className).not.toMatch(/(^| )hidden/);
  unmount();
  const before = calls.length;
  openSinopis(B);
  expect(await screen.findByRole('tab', { name: 'Terminal' })).toBeTruthy();
  await waitFor(() => expect(FakeSource.at('/api/terminals/sh1/events')).toBeTruthy());
  // the same shell, not another
  expect(calls.slice(before).some((c) => c.url === `/api/projects/${P}/terminals`)).toBe(false);
});

it('shows the changes in a tab beside the conversation, which stays', async () => {
  const s = fakeServer(shells);
  Object.assign(s.conversations[A], {
    run: 'r1',
    turns: [
      {
        id: 't1',
        at: '',
        cli: 'claude',
        prompt: 'Add it',
        web: false,
        said: ['Done.'],
        actions: [],
        files: [{ path: 'a.css', kind: 'added' }],
        outcome: 'pending',
      },
    ],
    review: {
      run: 'r1',
      changes: [
        { path: 'a.css', kind: 'added', allowed: true, diff: '--- /dev/null\n+++ b/a.css\n@@ -0,0 +1 @@\n+a {}\n' },
      ],
    },
  });
  openSinopis(A);
  fireEvent.click(await screen.findByRole('button', { name: 'Review the changes' }));
  expect(tabs()).toEqual(['Changes*']);
  const review = await screen.findByRole('region', { name: 'Proposed changes' });
  expect(within(review).getByRole('button', { name: 'Apply (1)' })).toBeTruthy();
  expect(screen.getByText('Done.')).toBeTruthy();
  // another conversation has none
  fireEvent.click(await screen.findByRole('treeitem', { name: /Fonts/ }));
  expect(await screen.findByText('No changes to review')).toBeTruthy();
  // and it is not kept for next time
  expect(JSON.parse(localStorage.getItem(panelKey(P))!).tabs).toHaveLength(1);
  cleanup();
  openSinopis(A);
  await screen.findByText('Done.');
  expect(names()).toEqual([]);
});

it('asks beside the work, about the conversation it was opened from, and forgets with its tab', async () => {
  const { calls, conversations } = fakeServer((c) =>
    c.method === 'POST' && /\/side\/[0-9a-f]{12}$/.test(c.url) ? { job: 'j9' } : undefined,
  );
  openSinopis(A);
  await openTab('Side chat');
  const side = screen.getByRole('region', { name: 'Side chat' });
  const box = within(side).getByRole('textbox', { name: 'Ask a question' });
  fireEvent.change(box, { target: { value: 'What is it for?' } });
  await act(async () => void fireEvent.keyDown(box, { key: 'Enter' }));
  const sent = calls.find((c) => c.method === 'POST' && c.url.includes('/side/'))!;
  expect(sent.body).toEqual({ question: 'What is it for?', cli: 'claude', conversation: A });
  await waitFor(() => expect(FakeSource.at('/api/jobs/j9/events')).toBeTruthy());
  const job = FakeSource.at('/api/jobs/j9/events');
  job.send({ type: 'live', at: 0, text: 'For the ' });
  job.send({ type: 'live', at: 8, text: 'hero' });
  expect(within(side).getByText('For the hero')).toBeTruthy();
  job.send({ type: 'line', text: `said ${JSON.stringify('For the hero.')}` });
  job.send({ type: 'done', result: {} });
  fireEvent.click(within(side).getByRole('button', { name: 'Put in my message' }));
  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'What you want' }).value).toBe('For the hero.');
  expect(conversations[A].turns).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: 'Close Side chat' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url === sent.url)).toBe(true));
});

it('keeps the AI in one browser, whichever the person looks at, and leaves them where they are typing', async () => {
  fakeServer(shells);
  openSinopis(A);
  await waitFor(() => expect(FakeSource.at(`/api/projects/${P}/browser/commands`)).toBeTruthy());
  const ai = (id: string) =>
    FakeSource.at(`/api/projects/${P}/browser/commands`).send({
      id,
      action: 'click',
      args: {},
      agent: 'Claude',
      conversation: A,
    });
  // its first look brings a browser in front
  ai('c1');
  expect(tabs()).toEqual(['Browser*']);
  // the person opens another, then a terminal: the next commands take neither from them
  await openTab('Browser');
  await openTab('Terminal');
  ai('c2');
  expect(tabs()).toEqual(['Browser', 'Browser 2', 'Terminal*']);
  const kept = JSON.parse(localStorage.getItem(panelKey(P))!);
  expect(kept.driven).toBe(kept.tabs[0].id);
  // the page it looks at keeps its size behind the others
  expect(screen.getAllByRole('tabpanel', { hidden: true })[0]!.className).toContain('invisible');
});

it('keeps what was unticked when the AI goes on, and cannot be applied meanwhile', async () => {
  const s = fakeServer((c) => (c.url.endsWith('/turns') ? { job: 'j1', turn: 't2' } : shells(c)));
  const change = (path: string) => ({
    path,
    kind: 'added',
    allowed: true,
    diff: `--- /dev/null\n+++ b/${path}\n@@ -0,0 +1 @@\n+a\n`,
  });
  Object.assign(s.conversations[A], {
    run: 'r1',
    turns: [
      {
        id: 't1',
        at: '',
        cli: 'claude',
        prompt: 'Add',
        web: false,
        said: ['Done.'],
        actions: [],
        files: [{ path: 'a.css', kind: 'added' }],
        outcome: 'pending',
      },
    ],
    review: { run: 'r1', changes: [change('a.css'), change('b.css')] },
  });
  openSinopis(A);
  fireEvent.click(await screen.findByRole('button', { name: 'Review the changes' }));
  const box = await screen.findByRole('checkbox', { name: 'b.css' });
  fireEvent.click(box);
  expect(screen.getByRole('button', { name: 'Apply (1)' })).toBeTruthy();
  const message = screen.getByRole('textbox', { name: 'What you want' });
  fireEvent.change(message, { target: { value: 'And more' } });
  await act(async () => void fireEvent.keyDown(message, { key: 'Enter' }));
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Apply (1)' }).disabled).toBe(true));
  await waitFor(() => expect(FakeSource.at('/api/jobs/j1/events')).toBeTruthy());
  FakeSource.at('/api/jobs/j1/events').send({ type: 'done', result: {} });
  await waitFor(() =>
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Apply (1)' }).disabled).toBe(false),
  );
  expect(screen.getByRole('checkbox', { name: 'b.css' }).getAttribute('aria-checked')).toBe('false');
});

it('deletes a file of the project only once it is ticked, and not for a pull request (D206)', async () => {
  const applied = { applied: ['a.css', 'old.css'], deleted: ['old.css'], merged: [] };
  const s = fakeServer((c) => (c.url.endsWith('/apply') ? applied : undefined));
  const changes = [
    { path: 'a.css', kind: 'added', allowed: true, diff: '--- /dev/null\n+++ b/a.css\n@@ -0,0 +1 @@\n+a\n' },
    {
      ...{ path: 'old.css', kind: 'deleted', allowed: true, reason: 'file_delete' },
      diff: '--- a/old.css\n+++ /dev/null\n@@ -1 +0,0 @@\n-o\n',
    },
  ];
  const last = { id: 't1', at: '', cli: 'claude', prompt: 'Rename', web: false, said: ['Done.'], actions: [] };
  Object.assign(s.conversations[A], {
    run: 'r1',
    turns: [{ ...last, files: changes.map(({ path, kind }) => ({ path, kind })), outcome: 'pending' }],
    review: { run: 'r1', changes },
  });
  openSinopis(A);
  fireEvent.click(await screen.findByRole('button', { name: 'Review the changes' }));
  const box = await screen.findByRole('checkbox', { name: 'old.css' });
  expect(box.getAttribute('aria-checked')).toBe('false');
  expect(screen.getByText('Tick to delete this file from the project. Otherwise it stays.')).toBeTruthy();
  // left as it is, Apply says what goes with the copy
  fireEvent.click(screen.getByRole('button', { name: 'Apply (1)' }));
  expect(await screen.findByText(/cannot be brought back: old\.css/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(box);
  fireEvent.click(screen.getByRole('button', { name: 'Apply (2)' }));
  await waitFor(() =>
    expect(s.calls.find((c) => c.url.endsWith('/apply'))?.body).toEqual({
      files: ['a.css'],
      deletions: ['old.css'],
      force: false,
    }),
  );
  expect(await screen.findByText('1 file written to the project. Review and commit them.')).toBeTruthy();
  expect(screen.getByText('1 file deleted from the project.')).toBeTruthy();
});

it('takes no tick for a change as one for its deletion, and says what only the last Undo has (D206)', async () => {
  const s = fakeServer((c) =>
    c.url.endsWith('/apply')
      ? { applied: [], deleted: [], merged: [] }
      : c.url.endsWith('/turns')
        ? { job: 'j1' }
        : undefined,
  );
  const last = { id: 't1', at: '', cli: 'claude', prompt: 'Rename', web: false, said: ['Done.'], actions: [] };
  const change = (kind: string) => ({ path: 'core/a.ts', kind, allowed: true, reason: 'file_core', diff: '' });
  const other = { path: 'b.ts', kind: 'changed', allowed: true, diff: '' };
  const undo = { id: 'u', at: '', files: ['x'], turns: [], only: ['never.txt'] };
  Object.assign(s.conversations[A], {
    ...{ run: 'r1', undo, turns: [{ ...last, files: [], outcome: 'pending' }] },
    review: { run: 'r1', changes: [change('changed'), other] },
  });
  openSinopis(A);
  fireEvent.click(await screen.findByRole('button', { name: 'Review the changes' }));
  fireEvent.click(await screen.findByRole('checkbox', { name: 'core/a.ts' }));
  // the next answer deletes it
  s.conversations[A].review = { run: 'r1', changes: [change('deleted'), other] };
  await type('And more');
  await waitFor(() =>
    expect(screen.getByRole('checkbox', { name: 'core/a.ts' }).getAttribute('aria-checked')).toBe('false'),
  );
  expect(
    screen.getByText(/Tick to delete this file from the project\. Otherwise it stays\. Part of the core/),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole('checkbox', { name: 'core/a.ts' }));
  await waitFor(() =>
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Apply (2)' }).disabled).toBe(false),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Apply (2)' }));
  expect(await screen.findByText(/After this one, they cannot be brought back: never\.txt/)).toBeTruthy();
  expect(s.calls.some((c) => c.url.endsWith('/apply'))).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Apply anyway' }));
  await waitFor(() =>
    expect(s.calls.find((c) => c.url.endsWith('/apply'))?.body).toEqual({
      ...{ files: ['b.ts'], deletions: ['core/a.ts'], force: false },
    }),
  );
});
