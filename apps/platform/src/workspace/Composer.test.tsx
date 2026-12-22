/* Small things of the message box (D158): the last message again, a secret noticed, a quotation. */
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { A, box, fakeServer, openSinopis } from '@/test/sinopis';
import { asQuote } from './Quote';

vi.mock('shiki', () => ({ createHighlighter: () => new Promise(() => {}) }));
vi.mock('thinking-orbs', () => ({ ThinkingOrb: () => <span /> }));
vi.mock('@frescokit/ui/rare/matrix-orb', () => ({ default: () => <span /> }));
MotionGlobalConfig.skipAnimations = true;
beforeEach(() => localStorage.setItem('fk-platform-locale', 'en'));
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});
const turn = {
  id: 'abc123',
  cli: 'claude',
  prompt: 'Make the title blue',
  outcome: 'none',
  said: ['The title is blue now.'],
  actions: [],
  files: [],
  web: false,
  at: '2026-12-21T10:00:00.000Z',
  changed: { files: 1, added: 2, removed: 1 },
};
const open = () => {
  const server = fakeServer(({ url }) =>
    url.endsWith('/changes')
      ? { diff: 'diff --git a/x.css b/x.css\n--- a/x.css\n+++ b/x.css\n@@ -1 +1 @@\n-red\n+blue\n' }
      : undefined,
  );
  server.conversations[A].turns = [turn];
  openSinopis(A);
  return server;
};
const SECRET = `ghp_${'a1B2'.repeat(9)}`;
const sent = (calls: { method: string; url: string }[]) =>
  calls.filter((c) => c.method === 'POST' && c.url.endsWith('/turns'));

describe('the message box', () => {
  it('recalls the last message with Up, only when empty', async () => {
    open();
    await screen.findByText('The title is blue now.');
    fireEvent.keyDown(await box(), { key: 'ArrowUp' });
    await waitFor(async () => expect((await box()).value).toBe('Make the title blue'));
    fireEvent.change(await box(), { target: { value: 'mine' } });
    fireEvent.keyDown(await box(), { key: 'ArrowUp' });
    expect((await box()).value).toBe('mine');
  });

  it('asks before sending what looks like a secret, and stores it nowhere', async () => {
    const { calls } = open();
    await screen.findByText('The title is blue now.');
    fireEvent.change(await box(), { target: { value: `use ${SECRET}` } });
    fireEvent.keyDown(await box(), { key: 'Enter' });
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain('an access key');
    expect(dialog.textContent).not.toContain(SECRET);
    expect(sent(calls)).toHaveLength(0);
    expect(JSON.stringify({ ...localStorage })).not.toContain(SECRET);
    fireEvent.click(screen.getByRole('button', { name: 'Back to the text' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect((await box()).value).toBe(`use ${SECRET}`);
    fireEvent.keyDown(await box(), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('button', { name: 'Send anyway' }));
    await waitFor(() => expect(sent(calls)).toHaveLength(1));
  });

  it('quotes the words selected in a reply', async () => {
    open();
    const words = await screen.findByText('The title is blue now.');
    Range.prototype.getBoundingClientRect = () => ({ left: 10, width: 10, top: 100 }) as DOMRect;
    act(() => {
      getSelection()!.selectAllChildren(words);
      document.dispatchEvent(new Event('selectionchange'));
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Quote' }));
    await waitFor(async () => expect((await box()).value).toBe('> The title is blue now.\n\n'));
    expect(asQuote('a\n\nb')).toBe('> a\n> b\n\n');
  });

  it('shows what a turn changed', async () => {
    open();
    fireEvent.click(await screen.findByRole('button', { name: /1 file changed here/ }));
    expect((await screen.findByRole('dialog')).textContent).toContain('What this reply changed');
    expect(await screen.findByText('blue')).toBeTruthy();
  });
});
