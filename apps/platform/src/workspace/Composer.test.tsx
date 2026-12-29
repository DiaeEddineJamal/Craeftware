/* Small things of the message box (D158): the last message again, a secret noticed, a quotation. */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { A, box, FakeSource, fakeServer, openSinopis, P } from '@/test/sinopis';
import { asQuote } from './Quote';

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

  it('keeps a pasted key as a variable of the project, its name in the message instead (D211)', async () => {
    const { calls } = open();
    await screen.findByText('The title is blue now.');
    fireEvent.change(await box(), { target: { value: `use stripe_token=${SECRET} for it` } });
    fireEvent.keyDown(await box(), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('button', { name: 'Keep as a project variable' }));
    const name = await screen.findByLabelText<HTMLInputElement>(/Variable name/);
    expect(name.value).toBe('STRIPE_TOKEN');
    expect(screen.getByRole('dialog').textContent).not.toContain(SECRET);
    fireEvent.change(name, { target: { value: 'stripe_key' } });
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    await waitFor(async () => expect((await box()).value).toBe('use stripe_token=STRIPE_KEY for it'));
    expect(calls.find((c) => c.url.includes('/forge/env/'))).toMatchObject({
      ...{ method: 'PUT', body: { values: { STRIPE_KEY: SECRET } } },
    });
    // the person still sends it
    expect(sent(calls)).toHaveLength(0);
  });

  it('gives a password the AI asks for to the platform alone (D211)', async () => {
    const { calls } = open();
    await screen.findByText('The title is blue now.');
    const source = await waitFor(() => {
      const s = FakeSource.at(`/api/projects/${P}/browser/commands`);
      expect(s).toBeTruthy();
      return s!;
    });
    const ask = { id: 'aaaaaaaaaaaa', action: 'secret', agent: 'Claude', args: { name: 'STRIPE_KEY', why: 'To pay.' } };
    act(() => source.send({ ...ask, conversation: A }));
    const card = await screen.findByRole('form', { name: 'Claude needs a password or a key' });
    const field = within(card).getByLabelText<HTMLInputElement>('STRIPE_KEY');
    expect(field.type).toBe('password');
    fireEvent.change(field, { target: { value: 'very-secret-1' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Keep it' }));
    await waitFor(() =>
      expect(calls.find((c) => c.url.includes('/browser/results/'))?.body).toEqual({
        ...{ ok: true, data: { value: 'very-secret-1' } },
      }),
    );
    await waitFor(() => expect(screen.queryByRole('form', { name: /needs a password/ })).toBeNull());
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
