/* The AIs' limits as last reported (D116): an old figure is not shown as today's (D187). */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { newQueryClient, Providers } from '@/App';
import { LimitRows } from './Usage';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const HOUR = 60 * 60_000;
const shown = async (at: number, resets: number) => {
  const windows = [{ name: 'five_hour', used: 0.08, resetsAt: Date.now() + resets }];
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ claude: { at: Date.now() - at, windows } })));
  render(
    <Providers client={newQueryClient()}>
      <LimitRows cli="claude" />
    </Providers>,
  );
  return (await screen.findByText(/Session/)).closest('[data-limit]')!.parentElement!.textContent!;
};

it('gives a fresh figure as it is', async () => {
  const text = await shown(60_000, HOUR);
  expect(text).toContain('8%');
  expect(text).toContain('Resets');
  expect(text).not.toContain('As of');
});
it('says when an old one was read', async () => {
  const text = await shown(3 * HOUR, HOUR);
  expect(text).toContain('8%');
  expect(text).toContain('As of');
});
it('gives none once its window started again', async () => {
  const text = await shown(24 * HOUR, -HOUR);
  expect(text).not.toContain('8%');
  expect(text).toContain('known at the next request');
});
