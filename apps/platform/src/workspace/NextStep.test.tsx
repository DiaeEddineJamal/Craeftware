/* What comes next (D180): the AI's question and two answers at the end, sent with a click to that AI; gone once the
 * conversation goes on. And the import of earlier conversations from the settings (D181). */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newQueryClient, Providers } from '@/App';
import { A, box, fakeServer, openSinopis, P } from '@/test/sinopis';
import { HistoryGroup } from './ForgeExtras';
import { shownLive } from './Thread';

beforeEach(() => localStorage.setItem('fk-platform-locale', 'en'));
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});
const turn = (over: object = {}) => ({
  ...{ id: 't1', at: '2026-12-24T10:00:00.000Z', cli: 'codex', prompt: 'Make a page', web: false, said: ['Made.'] },
  ...{ actions: [], files: [], outcome: 'pending' },
  next: { ask: 'Which page now?', answers: ['The contact page', 'The menu'] },
  ...over,
});

describe('what comes next', () => {
  it('asks the AI’s question; a click answers that AI, which is told what it had asked', async () => {
    const { calls, conversations } = fakeServer((c) => (c.url.endsWith('/turns') ? { job: 'j1' } : undefined));
    conversations[A].turns = [turn()];
    openSinopis(A);
    const card = await screen.findByRole('region', { name: 'What comes next, from Codex CLI' });
    expect(
      within(card)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['The contact page', 'The menu']);
    fireEvent.click(within(card).getByRole('button', { name: 'The menu' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/turns'))).toBe(true));
    const { body } = calls.find((c) => c.url.endsWith('/turns'))!;
    expect(body).toMatchObject({ cli: 'codex', prompt: 'The menu' });
    expect(body.note).toContain('Which page now?');
    expect(screen.queryByRole('region', { name: /What comes next/ })).toBeNull();
  });

  it('is not there after a stop, nor from an earlier turn', async () => {
    const { conversations } = fakeServer();
    conversations[A].turns = [turn(), turn({ id: 't2', prompt: 'More', outcome: 'stopped' })];
    openSinopis(A);
    await box();
    await screen.findByRole('group', { name: 'More' });
    expect(screen.queryByRole('region', { name: /What comes next/ })).toBeNull();
  });

  it('is never seen being written', () => {
    expect(shownLive('Done.\nNEXT: Which')).toBe('Done.');
    expect(shownLive('Done.\nNE')).toBe('Done.');
    expect(shownLive('Done.\n**NEXT:** a | b')).toBe('Done.');
    expect(shownLive('Done.\nNEXT to it')).toBe('Done.\nNEXT to it');
  });
});

describe('the history in the settings', () => {
  it('lists the folders of the computer; one that is no project yet is added on the way', async () => {
    const folders = [
      { path: 'C:/demo', name: 'demo', claude: 3, codex: 0, desktop: 2, at: '2026-12-20T10:00:00.000Z', project: P },
      { path: 'C:/shop', name: 'shop', claude: 0, codex: 1, desktop: 0, at: '2026-12-01T10:00:00.000Z', project: null },
    ];
    const scan = { sessions: [], instructions: [], room: 0, skills: { claude: [], codex: [] }, other: {} };
    const { calls } = fakeServer((c) =>
      c.url === '/api/history/folders'
        ? folders
        : c.url.endsWith('/atelier/import')
          ? scan
          : c.url === '/api/projects' && c.method === 'POST'
            ? { id: 'bbbbbbbbbbbb' }
            : undefined,
    );
    render(
      <Providers client={newQueryClient()}>
        <HistoryGroup projectId={null} />
      </Providers>,
    );
    expect(await screen.findByText(/3 with Claude · 2 of them in the desktop app/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add and import…' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/projects/bbbbbbbbbbbb/atelier/import')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ path: 'C:/shop' });
  });
});
