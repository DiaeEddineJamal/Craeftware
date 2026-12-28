/* News of the conversations wherever the person is (D205): how one ended, a question, and what was not seen. */
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { toast } from '@frescokit/ui/toast';
import { newQueryClient, Providers } from '@/App';
import { Shell } from '@/Shell';
import { CHATS } from './chats';

const P = 'aaaaaaaaaaaa';
const Q = 'bbbbbbbbbbbb';
const C = 'c00000000001';
let projects: { id: string; name: string; kind: string; path: string; found: boolean }[];
let lists: Record<string, any[]>;
const conv = (more: object = {}) => ({ id: C, title: 'Hero', updatedAt: '2026-12-28T10:00:00.000Z', ...more });
const project = (id: string, name: string) => ({ id, name, kind: 'scratch', path: `C:/${name}`, found: true });
beforeEach(() => {
  localStorage.setItem('fk-platform-locale', 'en');
  projects = [project(P, 'Alpha')];
  lists = { [P]: [conv()], [CHATS]: [] };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const id = /projects\/(\w+)\/conversations$/.exec(url)?.[1];
      const data = url === '/api/projects' ? projects : id ? lists[id] : /folders$|connectors/.test(url) ? [] : {};
      return new Response(JSON.stringify(data ?? { error: 'gone' }), {
        status: data ? 200 : 500,
        headers: { 'content-type': 'application/json' },
      });
    }),
  );
});
afterEach(() => {
  toast.dismiss();
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});
const open = async (path: string) => {
  const client = newQueryClient();
  const router = createMemoryRouter([{ element: <Shell />, children: [{ path: '*', element: <i /> }] }], {
    initialEntries: [path],
  });
  render(
    <Providers client={client}>
      <RouterProvider router={router} />
    </Providers>,
  );
  await waitFor(() => expect(localStorage.getItem('fk-seen')).toContain(`${P}:${C}`));
  /** The platform's lists as they are now. */
  const again = async (change: () => void) => {
    change();
    await act(() => client.invalidateQueries());
  };
  return { router, again };
};
const places = () => within(screen.getByRole('navigation', { name: 'Studio, Chat or Code' }));
const seen = () => JSON.parse(localStorage.getItem('fk-seen')!) as Record<string, string>;

it.each(['/', '/chat', '/atelier'])('says from %s how a conversation ended, once', async (path) => {
  const { again } = await open(path);
  await again(() => (lists[P] = [conv({ running: true })]));
  await again(() => (lists[P] = [conv({ last: { id: 't1', how: 'failed' }, review: true })]));
  expect(await screen.findAllByText('“Hero” failed.')).toHaveLength(1);
  expect(screen.queryByText(/is done/)).toBeNull();
  // begun and ended between two looks
  await again(() => (lists[P] = [conv({ last: { id: 't2', how: 'done' } })]));
  expect(await screen.findAllByText('“Hero” is done.')).toHaveLength(1);
});

it('marks Code while a question or something new waits there, until it is opened', async () => {
  lists[P] = [conv({ last: { id: 't0', how: 'failed' } })];
  const { again, router } = await open('/chat');
  // what ended before is no news
  expect(places().queryByRole('img')).toBeNull();
  expect(screen.queryByText(/failed/)).toBeNull();
  await again(() => (lists[P] = [conv({ asking: true })]));
  expect(await places().findByRole('img', { name: 'Needs your answer' })).toBeTruthy();
  await again(() => (lists[P] = [conv({ last: { id: 't1', how: 'limit' } })]));
  expect(await places().findByRole('img', { name: 'Something new' })).toBeTruthy();
  await act(async () => void (await router.navigate(`/atelier/${P}`)));
  // none on the place one is in; its conversation says it did not finish
  expect(places().queryByRole('img')).toBeNull();
  expect(await screen.findByRole('img', { name: 'Did not finish' })).toBeTruthy();
  await act(async () => void (await router.navigate(`/atelier/${P}/${C}`)));
  await waitFor(() => expect(seen()[`${P}:${C}`]).toBe('t1'));
  expect(screen.queryByRole('img', { name: 'Did not finish' })).toBeNull();
});

it('forgets what is gone, never what it could not read, and takes nothing old for new', async () => {
  projects.push(project(Q, 'Beta'));
  localStorage.setItem('fk-seen', JSON.stringify({ [`${P}:c0000000000f`]: 'x', [`${Q}:${C}`]: 't1', 'cccc:c1': 'y' }));
  const { again } = await open('/chat');
  await waitFor(() => expect(Object.keys(seen()).sort()).toEqual([`${P}:${C}`, `${Q}:${C}`]));
  // a project whose folder comes back, with conversations never met here
  await again(
    () => (lists[Q] = [conv({ last: { id: 't1', how: 'done' } }), conv({ id: 'c2', last: { id: 't9', how: 'done' } })]),
  );
  await waitFor(() => expect(seen()[`${Q}:c2`]).toBe('t9'));
  expect(places().queryByRole('img')).toBeNull();
});
