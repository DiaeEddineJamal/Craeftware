// @vitest-environment happy-dom
/* The desktop app asks before it closes on an AI at work (D202). */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newQueryClient, Providers } from '@/App';
import type * as Desktop from '@/desktop';
import { AskBeforeClosing } from './Closing';

let close: () => Promise<boolean>;
let tray: () => object | null;
let hides = false;
vi.mock('@/desktop', async (real) => ({
  ...(await real<typeof Desktop>()),
  inDesktop: () => true,
  windowIs: () => () => {},
  windowDo: () => {},
  beforeClose: async (may: () => Promise<boolean>, words: () => object | null) => {
    close = may;
    tray = words;
    return () => {};
  },
}));
let ais: number | null;
beforeEach(async () => {
  localStorage.setItem('fk-platform-locale', 'en');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith('/api/forge/settings')) return new Response(JSON.stringify({ effective: { tray: hides } }));
      if (ais === null) throw new TypeError('Failed to fetch');
      return new Response(JSON.stringify({ ais }));
    }),
  );
  render(
    <Providers client={newQueryClient()}>
      <AskBeforeClosing />
    </Providers>,
  );
  await waitFor(() => expect(close).toBeDefined());
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

it('closes at once with nothing at work, or no server left', async () => {
  ais = 0;
  expect(await close()).toBe(true);
  ais = null;
  expect(await close()).toBe(true);
});

it.each([
  ['Keep it open', false],
  ['Close', true],
])('asks while AIs work: %s', async (button, closes) => {
  ais = 2;
  let answer!: Promise<boolean>;
  act(() => void (answer = close()));
  expect((await screen.findByRole('alertdialog')).textContent).toContain('2 AIs are still at work');
  fireEvent.click(screen.getByRole('button', { name: button }));
  expect(await answer).toBe(closes);
});

it('closes for good unless the person chose to keep it beside the clock (D210)', async () => {
  expect(tray()).toBeNull();
  cleanup();
  hides = true;
  render(
    <Providers client={newQueryClient()}>
      <AskBeforeClosing />
    </Providers>,
  );
  await waitFor(() => expect(tray()).toEqual({ open: 'Open Cræftware', quit: 'Quit' }));

  // in Arabic each line says its own direction: Windows' menu has none (D215)
  cleanup();
  localStorage.setItem('fk-platform-locale', 'ar');
  render(
    <Providers client={newQueryClient()}>
      <AskBeforeClosing />
    </Providers>,
  );
  await waitFor(() => expect(tray()).toEqual({ open: '\u202Bفتح Cræftware\u202C', quit: '\u202Bإنهاء\u202C' }));
  hides = false;
});
