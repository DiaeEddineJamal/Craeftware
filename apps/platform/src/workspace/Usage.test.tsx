/* The AIs' limits as last reported (D116): an old figure is not shown as today's (D187). */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { newQueryClient, Providers } from '@/App';
import { ContextMeter, LimitRows } from './Usage';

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

it('names the context gauge, and lets Compact be stopped (D205)', async () => {
  const calls: string[] = [];
  let stop = () => {};
  vi.stubGlobal('fetch', (url: string) => {
    calls.push(url);
    if (url.endsWith('/compact'))
      return new Promise((r) => (stop = () => r(new Response('{"error":"ai_stopped"}', { status: 409 }))));
    if (url.endsWith('/stop')) stop();
    return Promise.resolve(new Response('{}'));
  });
  const meter = (last?: object) => (
    <Providers client={newQueryClient()}>
      <ContextMeter projectId="p" cid="c" cli="claude" last={last as never} models={[]} />
    </Providers>
  );
  const { unmount } = render(meter());
  expect(screen.getByRole('button', { name: /^Context ?—$/ })).toBeTruthy();
  unmount();
  render(meter({ input: 0, output: 0, context: 84_000, window: 200_000 }));
  fireEvent.click(screen.getByRole('button', { name: /^Context ?42%$/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Compact' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Stop' }));
  await waitFor(() => expect(calls.some((u) => u.endsWith('/stop'))).toBe(true));
  expect(await screen.findByText('Compact stopped. The conversation has not changed.')).toBeTruthy();
});
