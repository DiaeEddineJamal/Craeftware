/* Spaces on the page (D213), and a client's look for a chat (D212). */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newQueryClient, Providers, routes } from '@/App';
import { type Call, fakeServer } from '@/test/sinopis';
import { framed } from './Artifacts';
import { CHATS } from './chats';

const S = 'aaaaaaaaaaa1';
const C = 'c00000000009';
const at = `/api/projects/${CHATS}/conversations`;
let space: Record<string, any>;
let calls: Call[];
beforeEach(() => {
  localStorage.setItem('fk-platform-locale', 'en');
  Element.prototype.scrollIntoView = vi.fn();
  space = {
    ...{ id: S, name: 'Zellige shop', instructions: '', files: [{ upload: 'u1', name: 'prices.txt', size: 3 }] },
    ...{ notes: [{ id: 'n1', topic: 'client', text: 'Closed on Fridays' }], chats: 1 },
    look: { project: 'p1', name: 'Zellige', accent: '#0f766e' },
  };
  const chat = { id: C, title: 'Offer', updatedAt: new Date().toISOString(), turns: [], artifacts: [], run: null };
  ({ calls } = fakeServer(({ method, url, body }) => {
    if (url === '/api/session') return { setup: true, craeftware: '0.13.0' };
    if (url === '/api/projects')
      return [{ id: 'p1', kind: 'template', found: true, name: 'Zellige', stacks: {}, packages: {} }];
    if (url === '/api/chats/spaces') return method === 'POST' ? { ...space, name: body.name } : [space];
    if (url.startsWith(`/api/chats/spaces/${S}`)) {
      if (method === 'PATCH') Object.assign(space, body);
      return space;
    }
    if (url === `/api/chats/${C}/space`) return { ok: true };
    if (url === at && method === 'POST') return { ...chat, ...body };
    if (url === at) return [{ ...chat, space: S, turns: 1, clis: [], folder: null, pinned: false }];
    if (url === `${at}/${C}/turns`) return { job: 'j1', turn: 't1' };
    if (url === `${at}/${C}`) return { ...chat, space: S };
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

it('shows what a space shares, and changes it', async () => {
  const router = open('/chat/spaces');
  fireEvent.click(await screen.findByRole('link', { name: /Zellige shop/ }));
  await waitFor(() => expect(router.state.location.pathname).toBe(`/chat/spaces/${S}`));
  expect(await screen.findByText('Closed on Fridays')).toBeTruthy();
  const inside = screen.getByRole('region', { name: 'Chats' });
  expect(within(inside).getByRole('link', { name: 'Offer' }).getAttribute('href')).toBe(`/chat/${C}`);
  fireEvent.click(screen.getByRole('button', { name: 'Remove prices.txt' }));
  await waitFor(() =>
    expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({
      url: `/api/chats/spaces/${S}`,
      body: { files: [] },
    }),
  );
  await waitFor(() => expect(screen.queryByText('prices.txt')).toBeNull());
});

it('begins a chat in the space, with its client’s look', async () => {
  open(`/chat?space=${S}`);
  const box = await screen.findByRole('textbox', { name: 'What you want' });
  // it says where it is
  expect(await screen.findByRole('link', { name: /Zellige shop/ })).toBeTruthy();
  fireEvent.change(box, { target: { value: 'An offer' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  await waitFor(() =>
    expect(calls.find((c) => c.url === at && c.method === 'POST')?.body).toEqual({
      space: S,
      private: false,
      forgetful: false,
    }),
  );
});

it('draws the client’s logo in a page that names it, and nowhere else', () => {
  const page = '<img src="client-logo.png"> client-logo.png';
  expect(framed(page, 'page', false, 'data:image/png;base64,AA')).toContain(
    '<img src="data:image/png;base64,AA"> client-logo.png',
  );
  expect(framed(page)).toContain('src="client-logo.png"');
});
