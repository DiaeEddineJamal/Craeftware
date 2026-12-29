/* Notes on the lines of the AI's proposal (D150): picked with the pointer or the keyboard, gathered with the
 * draft, and sent as one request whose bubble has no code in it (a mention in the code would call an AI). */
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { A, fakeServer, openSinopis, P } from '@/test/sinopis';
import { notesRequest, placeOf, type DiffNote } from './DiffNotes';
import { parseDiff } from './DiffView';
import { readDraft } from './drafts';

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

const DIFF = [
  '--- a/custom/a.ts',
  '+++ b/custom/a.ts',
  '@@ -1,3 +1,3 @@',
  ' one',
  '-two',
  '+@codex two',
  ' three',
  '@@ -10,1 +10,2 @@',
  ' ten',
  '+eleven',
].join('\n');

const review = async (answer?: Parameters<typeof fakeServer>[0]) => {
  const server = fakeServer(answer);
  server.conversations[A].turns = [
    {
      id: 't',
      at: '',
      cli: 'claude',
      prompt: 'Go',
      web: true,
      said: ['Done'],
      actions: [],
      files: [],
      outcome: 'done',
    },
  ];
  server.conversations[A].review = {
    run: 'r',
    changes: [{ path: 'custom/a.ts', kind: 'changed', allowed: true, diff: DIFF }],
  };
  openSinopis(A);
  fireEvent.click(await screen.findByRole('button', { name: 'Review the changes' }));
  return server;
};
const row = (text: string) => screen.getByText(text).closest<HTMLElement>('[data-row]')!;
const write = (text: string) => {
  const box = screen.getByLabelText('Note on these lines');
  fireEvent.change(box, { target: { value: text } });
  fireEvent.keyDown(box, { key: 'Enter' });
};

describe('notes on the lines of a proposal', () => {
  it('gathers notes on a line and on several, and sends them as one request with their code', async () => {
    const server = await review(({ url }) => (url.endsWith('/turns') ? { job: 'j1' } : undefined));
    fireEvent.click(row('three'));
    write('Rename this');
    fireEvent.click(row('one'));
    fireEvent.click(row('@codex two'), { shiftKey: true });
    write('Shorter');
    expect(screen.getByText('Notes: 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Send the notes' }));
    await waitFor(() => expect(server.calls.some((c) => c.url.endsWith('/turns'))).toBe(true));
    const { prompt, note } = server.calls.find((c) => c.url.endsWith('/turns'))!.body;
    expect(prompt).toBe('My notes on your changes:\n\ncustom/a.ts:3\nRename this\n\ncustom/a.ts:1–2\nShorter');
    expect(note).toContain('custom/a.ts:3\n three');
    expect(note).toContain('custom/a.ts:1–2\n one\n-two\n+@codex two');
    await waitFor(() => expect(readDraft(`${P}:${A}`).notes ?? []).toEqual([]));
  });

  it('asks before sending what looks like a secret, and stores it nowhere', async () => {
    const server = await review(({ url }) => (url.endsWith('/turns') ? { job: 'j1' } : undefined));
    fireEvent.click(row('three'));
    write('Use postgres://admin:hunter22@db.example.com/x here');
    expect(JSON.stringify({ ...localStorage })).not.toContain('hunter22');
    const send = () => fireEvent.click(screen.getByRole('button', { name: 'Send the notes' }));
    const sent = () => server.calls.some((c) => c.url.endsWith('/turns'));
    send();
    fireEvent.click(await screen.findByRole('button', { name: 'Back to the text' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(sent()).toBe(false);
    expect(screen.getByText('Notes: 1')).toBeTruthy();
    send();
    fireEvent.click(await screen.findByRole('button', { name: 'Send anyway' }));
    await waitFor(() => expect(sent()).toBe(true));
  });

  it('works with the keyboard alone, and past a hunk’s header', async () => {
    await review();
    const one = row('one');
    expect(one.tabIndex).toBe(0);
    one.focus();
    fireEvent.keyDown(one, { key: 'ArrowDown' });
    await waitFor(() => expect(document.activeElement).toBe(row('two')));
    fireEvent.keyDown(row('two'), { key: 'ArrowDown' });
    fireEvent.keyDown(row('@codex two'), { key: 'ArrowDown' });
    fireEvent.keyDown(row('three'), { key: 'ArrowDown', shiftKey: true });
    await waitFor(() => expect(document.activeElement).toBe(row('ten')));
    fireEvent.keyDown(row('ten'), { key: 'Enter' });
    write('Both');
    expect(readDraft(`${P}:${A}`).notes).toMatchObject([
      { from: '3', to: '10', code: [' three', ' ten'], text: 'Both' },
    ]);
    await waitFor(() => expect(document.activeElement).toBe(row('ten')));
    // Escape leaves without a note
    fireEvent.keyDown(row('ten'), { key: 'Enter' });
    fireEvent.keyDown(screen.getByLabelText('Note on these lines'), { key: 'Escape' });
    expect(screen.queryByLabelText('Note on these lines')).toBeNull();
  });

  it('keeps the notes when the request is refused, and lets one be edited or removed', async () => {
    await review(({ url }) =>
      url.endsWith('/turns') ? new Response(JSON.stringify({ error: 'ai_busy' }), { status: 409 }) : undefined,
    );
    fireEvent.click(row('three'));
    write('Rename');
    fireEvent.click(screen.getByRole('button', { name: 'Edit the note' }));
    write('Rename it');
    fireEvent.click(screen.getByRole('button', { name: 'Send the notes' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Send the notes' })).toHaveProperty('disabled', false),
    );
    expect(await screen.findByText('Rename it')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove the note' }));
    expect(screen.queryByText('Notes: 1')).toBeNull();
  });

  it('knows when the lines changed since, and names a removed line by its old number', () => {
    const rows = parseDiff(DIFF)[0]!.rows;
    const note: DiffNote = { id: 'n', file: 'custom/a.ts', from: '-2', to: '-2', code: ['-two'], text: 'Keep it' };
    expect(placeOf(note, rows)).toEqual([2, 2]);
    expect(placeOf({ ...note, code: ['-other'] }, rows)).toBeNull();
    expect(notesRequest([note], 'Hi').text).toBe('Hi\n\ncustom/a.ts:-2\nKeep it');
  });
});
