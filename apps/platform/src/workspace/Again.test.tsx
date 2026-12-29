/* Start again from a message (D190): where it leads, and what is asked first when its files are gone. */
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { A, B, box, fakeServer, openSinopis, P } from '@/test/sinopis';

vi.mock('shiki', () => ({ createHighlighter: () => new Promise(() => {}) }));
vi.mock('thinking-orbs', () => ({ ThinkingOrb: () => <span /> }));
vi.mock('@craeftware/ui/rare/matrix-orb', () => ({ default: () => <span /> }));
MotionGlobalConfig.skipAnimations = true;
beforeEach(() => localStorage.setItem('fk-platform-locale', 'en'));
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});
const turn = (over: object = {}) => ({
  ...{ id: 'a1', at: '2026-12-25T10:00:00.000Z', cli: 'claude', prompt: 'Make a page', web: false },
  ...{ said: ['Made.'], actions: [], files: [], outcome: 'pending' },
  ...over,
});
const open = (answer: Parameters<typeof fakeServer>[0]) => {
  const server = fakeServer(answer);
  server.conversations[A].turns = [turn()];
  openSinopis(A);
  return server;
};

it('opens another conversation, with the message in the box when it is to be written differently', async () => {
  const server = open((c) => (c.url.endsWith('/again') ? { id: B } : undefined));
  server.conversations[B].again = { cid: A, title: 'Colours', turn: 'a1', files: 'then' };
  fireEvent.click(await screen.findByRole('button', { name: /Start again before this message/ }));
  const from = await screen.findByRole('link', { name: 'Colours' });
  expect(from.getAttribute('href')).toBe(`/atelier/${P}/${A}#t-a1`);
  expect(server.calls.find((c) => c.url.endsWith('/again'))!.body).toEqual({ turn: 'a1', before: true });
  await waitFor(async () => expect((await box()).value).toBe('Make a page'));
});

it('asks first when it would start from other files, and does nothing on Cancel', async () => {
  const gone = () => new Response(JSON.stringify({ error: 'again_files' }), { status: 409 });
  const server = open((c) => (c.url.endsWith('/again') ? (c.body.now ? { id: B } : gone()) : undefined));
  const asked = () => server.calls.filter((c) => c.url.endsWith('/again')).map((c) => c.body);
  const button = await screen.findByRole('button', { name: 'Start again from here' });
  fireEvent.click(button);
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(asked()).toEqual([{ turn: 'a1' }]);
  fireEvent.click(button);
  fireEvent.click(await screen.findByRole('button', { name: 'Start from the project as it is' }));
  await waitFor(() => expect(asked().at(-1)).toEqual({ turn: 'a1', now: true }));
});
