/* Chat (D198): its list, a message sent, an artifact that opens by itself, its versions, a private chat, its memory. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newQueryClient, Providers, routes } from '@/App';
import { FakeSource, fakeServer, type Call } from '@/test/sinopis';
import { rowsOf } from './Artifacts';
import { CHATS } from './chats';

const C = 'c00000000009';
const D = 'd00000000009';
const at = `/api/projects/${CHATS}/conversations`;
const artifact = {
  ...{ id: 'a1', path: 'plan.md', kind: 'document', title: 'The plan', updatedAt: '2026-12-27T10:00:00.000Z' },
  versions: [{ n: 1, at: '2026-12-27T10:00:00.000Z', by: 'ai' }],
};
const turn = (more: object) => ({
  ...{ id: 't1', at: '2026-12-27T10:00:00.000Z', cli: 'claude', prompt: 'Write a plan', web: true },
  ...{ said: ['Here it is.'], actions: [], files: [], outcome: 'answered' },
  ...more,
});
let chat: Record<string, any>;
let calls: Call[];
beforeEach(() => {
  localStorage.setItem('fk-platform-locale', 'en');
  Element.prototype.scrollIntoView = vi.fn();
  chat = {
    id: C,
    title: 'Plans',
    createdAt: '',
    updatedAt: new Date().toISOString(),
    turns: [],
    run: null,
    review: null,
    artifacts: [],
  };
  ({ calls } = fakeServer(({ method, url, body }) => {
    if (url === '/api/session') return { setup: true, frescokit: '0.13.0' };
    if (url === at && method === 'POST') {
      chat = { ...chat, ...body };
      return chat;
    }
    if (url === at)
      return [
        { ...chat, turns: 1, clis: ['claude'], folder: null, pinned: false },
        {
          id: D,
          title: 'Kept near',
          updatedAt: '2025-01-01T00:00:00.000Z',
          pinned: true,
          folder: null,
          clis: [],
          turns: 1,
        },
      ];
    if (url === `${at}/${C}/turns`) return { job: 'j1', turn: 't1' };
    if (url === `${at}/${C}`) return method === 'DELETE' ? { ok: true } : chat;
    if (url.startsWith(`/api/chats/${C}/artifacts/a1`))
      return method === 'PUT' ? {} : { text: `# The plan\n\nVersion ${url.split('n=')[1]}` };
    if (url === '/api/chats/memory')
      return {
        paused: false,
        sensitive: false,
        notes: [{ id: 'n1', topic: 'Work', text: 'Runs a bakery.', at: '', by: 'ai' }],
      };
    if (url === '/api/chats/artifacts') return [{ ...artifact, versions: 1, chat: C, from: 'Plans' }];
    return undefined;
  }));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});
const open = (path: string) => {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <Providers client={newQueryClient()}>
      <RouterProvider router={router} />
    </Providers>,
  );
  return router;
};
const box = () => screen.findByRole('textbox', { name: 'What you want' });

it('lists the chats by age, with nothing of a project in the page', async () => {
  open('/chat');
  expect(await screen.findByText('What are we thinking about?')).toBeTruthy();
  const nav = screen.getByRole('navigation', { name: 'Chats' });
  expect(within(within(nav).getByRole('region', { name: 'Pinned' })).getByText('Kept near')).toBeTruthy();
  expect(within(within(nav).getByRole('region', { name: 'Today' })).getByText('Plans')).toBeTruthy();
  for (const name of ['Terminal', 'Browser', 'Files']) expect(screen.queryByRole('button', { name })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Plan' }));
  expect(((await box()) as HTMLTextAreaElement).value).toBe('Make me a plan for ');
});

it('sends a message, and opens what it makes beside it', async () => {
  const router = open('/chat');
  const input = await box();
  fireEvent.change(input, { target: { value: 'Write a plan' } });
  chat.turns = [turn({ outcome: 'working', said: [] })];
  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() => expect(router.state.location.pathname).toBe(`/chat/${C}`));
  expect(calls.find((c) => c.url === at && c.method === 'POST')!.body).toEqual({ private: false, forgetful: false });
  await waitFor(() => expect(calls.some((c) => c.url === `${at}/${C}` && c.method === 'GET')).toBe(true));
  chat = { ...chat, turns: [turn({ artifacts: [{ id: 'a1', n: 1 }] })], artifacts: [artifact] };
  await waitFor(() => expect(FakeSource.at('/api/jobs/j1/events')).toBeTruthy());
  FakeSource.at('/api/jobs/j1/events').send({ type: 'done', result: {} });
  const panel = await screen.findByRole('region', { name: 'Artifacts' });
  expect(await within(panel).findByText('Version 1')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Open The plan' })).toBeTruthy();
});

it('shows an earlier version and brings it back', async () => {
  const versions = [1, 2].map((n) => ({ n, at: '', by: n === 2 ? 'you' : 'ai' }));
  chat = { ...chat, turns: [turn({ artifacts: [{ id: 'a1', n: 1 }] })], artifacts: [{ ...artifact, versions }] };
  open(`/chat/${C}?artifact=a1`);
  const panel = await screen.findByRole('region', { name: 'Artifacts' });
  expect(await within(panel).findByText('Version 2')).toBeTruthy();
  fireEvent.click(within(panel).getByRole('button', { name: 'Previous version' }));
  expect(await within(panel).findByText('Version 1')).toBeTruthy();
  fireEvent.click(within(panel).getByRole('button', { name: 'Bring this version back' }));
  await waitFor(() =>
    expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ text: '# The plan\n\nVersion 1', over: 2 }),
  );
  fireEvent.click(within(panel).getByRole('button', { name: 'Close the artifact' }));
  expect(screen.queryByRole('region', { name: 'Artifacts' })).toBeNull();
});

it('offers Code when an answer needs a project', async () => {
  chat = { ...chat, turns: [turn({ needs: 'Build the page.' })] };
  open(`/chat/${C}`);
  expect(await screen.findByText('Build the page.')).toBeTruthy();
  fireEvent.click(screen.getAllByRole('button', { name: 'Continue in Code' }).at(-1)!);
  expect(await screen.findByRole('dialog', { name: 'Continue in Code' })).toBeTruthy();
});

it('drops a private chat once it is left', async () => {
  chat = { ...chat, private: true, turns: [turn({})] };
  const router = open(`/chat/${C}`);
  await screen.findByText('Here it is.');
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  await router.navigate('/chat/memory');
  await waitFor(() => expect(calls.find((c) => c.method === 'DELETE')?.url).toBe(`${at}/${C}`));
  expect(await screen.findByText('Runs a bakery.')).toBeTruthy();
});

it('reads a table as it is written', () => {
  expect(rowsOf('a,b\n"x, y","say ""hi"""\n')).toEqual([
    ['a', 'b'],
    ['x, y', 'say "hi"'],
  ]);
  expect(rowsOf('a;b\n1;2')).toEqual([
    ['a', 'b'],
    ['1', '2'],
  ]);
});
