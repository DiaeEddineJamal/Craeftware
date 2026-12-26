/* The memory of every project and the instructions for everyone (D197), in their window and in a conversation. */
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { A, B, fakeServer, openSinopis, P, type Call } from '@/test/sinopis';

beforeEach(() => localStorage.setItem('fk-platform-locale', 'en'));
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});
const note = (id: string, text: string) => ({ id, text, at: '2026-12-26T10:00:00Z', by: 'ai' });
const proposal = (id: string, text: string, conversation: string) => ({
  ...{ id, text, at: '2026-12-26T10:00:00Z', project: P, conversation },
});
const state = () => ({
  instructions: '',
  memory: [note('n1', 'Likes blue')],
  shared: [note('s1', 'Short answers')],
  proposals: [proposal('p1', 'Writes in French', A)],
  everyone: { text: 'Run npm test.', version: 'v1', claude: false },
  claude: [{ name: 'MEMORY.md', text: 'Its index' }],
});
const serve = (data: ReturnType<typeof state>, more: (c: Call) => unknown = () => undefined) =>
  fakeServer(
    (c) => more(c) ?? (c.url.endsWith('/atelier/context') ? data : c.method === 'GET' ? undefined : { ok: 1 }),
  );
const openWindow = async (row: RegExp) => {
  fireEvent.click(await screen.findByRole('button', { name: row }));
  return within(await screen.findByRole('dialog'));
};

it('asks in the conversation that proposed a note, and nowhere else', async () => {
  const data = state();
  const { calls } = serve(data);
  const view = openSinopis(A);
  expect(await screen.findByText('Writes in French')).toBeTruthy();
  data.proposals = [];
  fireEvent.click(screen.getByRole('button', { name: 'Only its project' }));
  await waitFor(() => expect(screen.queryByText('Writes in French')).toBeNull());
  expect(calls.find((c) => c.url === '/api/atelier/proposals/p1')?.body).toEqual({ keep: 'project' });
  data.proposals = [proposal('p2', 'Another', A)];
  await view.go(B);
  await screen.findByRole('textbox', { name: 'What you want' });
  expect(screen.queryByText('Another')).toBeNull();
});

it('shows both memories, what waits first, and moves a note between them', async () => {
  const { calls } = serve(state());
  openSinopis();
  const w = await openWindow(/Memory.*2 notes.*1 to confirm/);
  expect(w.getByText('Writes in French')).toBeTruthy();
  fireEvent.click(w.getByRole('button', { name: /Short answers/ }));
  fireEvent.click(w.getByRole('button', { name: 'Move to this project' }));
  await waitFor(() => expect(calls.some((c) => c.url.endsWith('/atelier/memory/s1/move?of=all'))).toBe(true));
  fireEvent.click(w.getByRole('button', { name: /This project/ }));
  fireEvent.click(await w.findByRole('button', { name: /Likes blue/ }));
  fireEvent.click(w.getByRole('button', { name: 'Move to all projects' }));
  await waitFor(() => expect(calls.some((c) => c.url.endsWith('/atelier/memory/n1/move'))).toBe(true));
  // Claude Code's own: read, with nothing to change them
  fireEvent.click(w.getByRole('button', { name: /Claude Code’s own/ }));
  expect(w.getByText('MEMORY.md')).toBeTruthy();
  expect(w.queryByRole('button', { name: 'Edit' })).toBeNull();
});

it('saves the instructions for everyone over the version that was opened', async () => {
  const data = state();
  const { calls } = serve(data);
  openSinopis();
  const w = await openWindow(/Instructions.*Run npm test\./);
  fireEvent.click(w.getByRole('button', { name: 'Edit' }));
  fireEvent.change(w.getByRole('textbox'), { target: { value: 'Run npm run check.' } });
  // the file changes meanwhile: what is typed stays, and says which version it was typed over
  data.everyone = { text: 'Pulled', version: 'v2', claude: true };
  fireEvent.click(w.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(calls.find((c) => c.url.endsWith('/atelier/everyone'))?.body).toEqual({
      ...{ text: 'Run npm run check.', version: 'v1' },
    }),
  );
});
