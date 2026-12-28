/* What is about to stand in the way (D207): one line, the nearest first, and only what the AI's program says. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newQueryClient, Providers } from '@/App';
import { type Seen, Warnings } from './Warnings';

const HOUR = 3_600_000;
beforeEach(() => localStorage.setItem('fk-platform-locale', 'en'));
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});
const calls: string[] = [];
const show = async (used: number, cli: Partial<Seen> = {}, permission?: string, resets = HOUR) => {
  cleanup();
  const windows = [{ name: 'five_hour', used, resetsAt: Date.now() + resets }];
  vi.stubGlobal('fetch', async (url: string) => {
    calls.push(url);
    return new Response(
      JSON.stringify(url.endsWith('/limits') ? { claude: { at: Date.now(), windows } } : { job: 'j' }),
    );
  });
  render(
    <Providers client={newQueryClient()}>
      <Warnings cli={{ name: 'claude', label: 'Claude Code', ...cli }} permission={permission} signIn={<b>again</b>} />
    </Providers>,
  );
  await waitFor(() => expect(calls.at(-1)).toContain('/limits'));
  await new Promise((r) => setTimeout(r, 30));
  return screen.queryByRole('status')?.textContent ?? '';
};
const inHours = (n: number) => new Date(Date.now() + n * HOUR).toISOString();

it('warns of a limit from 90%, until it resets', async () => {
  expect(await show(0.89)).toBe('');
  expect(await show(0.9)).toMatch(/^Claude Code: 90% of the limit used\. Resets /);
  expect(await show(0.95, {}, undefined, -HOUR)).toBe('');
});
it('warns of a sign-in that ends within three days, before anything else', async () => {
  expect(await show(0.95, { expiresAt: inHours(20) })).toMatch(/^Claude Code’s sign-in ends .*again$/);
  expect(await show(0.1, { expiresAt: inHours(90) })).toBe('');
  expect(await show(0.1)).toBe('');
});
it('says that Auto will need a newer Claude Code, only to who picked Auto, and updates it', async () => {
  vi.stubGlobal(
    'EventSource',
    class {
      close() {}
    },
  );
  expect(await show(0.1, { oldForAuto: true }, 'edit')).toBe('');
  expect(await show(0.1, { oldForAuto: true }, 'auto')).toContain(
    'From 16 February 2027, Auto needs a newer Claude Code.',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Update it' }));
  await waitFor(() => expect(calls).toContain('/api/ai/claude/update'));
});
