/* Searching what was said (D155): from the sidebar, to the message. */
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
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
const turn = (id: string, prompt: string) => ({
  ...{ id, at: '2026-12-21T10:00:00.000Z', cli: 'claude', prompt, web: false },
  ...{ said: ['Fine.'], actions: [], files: [], outcome: 'discarded' },
});

it('lists the messages with the words, and opens the conversation at the one picked', async () => {
  const hit = {
    project: P,
    conversation: B,
    title: 'Fonts',
    turn: 'bb2',
    at: '2026-12-21T10:00:00.000Z',
    from: 'person',
  };
  const { calls, conversations } = fakeServer(({ url }) =>
    url.startsWith('/api/conversations/search')
      ? [{ ...hit, before: 'Use ', match: 'Geist', after: ' there' }]
      : undefined,
  );
  conversations[B].turns = [turn('bb1', 'Hello'), turn('bb2', 'Use Geist there'), turn('bb3', 'Thanks')];
  const { router } = openSinopis(A);
  // once the message box has taken the focus, as it does when the page opens
  await waitFor(async () => expect(document.activeElement).toBe(await box()), { timeout: 10_000 });
  fireEvent.click(await screen.findByRole('button', { name: 'Search' }));
  fireEvent.change(await screen.findByRole('textbox', { name: 'Search' }), {
    target: { value: 'geist' },
  });
  const found = await screen.findByRole('link', { name: /Use Geist there/ });
  expect(calls.some((c) => c.url === '/api/conversations/search?q=geist')).toBe(true);
  await act(async () => void fireEvent.click(found));
  expect(router.state.location.pathname).toBe(`/atelier/${P}/${B}`);
  await waitFor(() => expect(document.activeElement?.id).toBe('t-bb2'));
});
