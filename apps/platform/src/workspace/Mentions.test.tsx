/* @ in the message box (D116, D156): the AIs and the project's files. */
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { A, box, fakeServer, openSinopis } from '@/test/sinopis';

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

it('completes a file with the keyboard, beside the AIs', async () => {
  fakeServer(({ url }) => (url.includes('/atelier/paths') ? ['src/claude-notes.md', 'docs/my claude.md'] : undefined));
  openSinopis(A);
  const input = await box();
  fireEvent.change(input, { target: { value: 'Read @clau' } });
  await waitFor(() =>
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      expect.stringContaining('@Claude'),
      '@src/claude-notes.md',
      '@docs/my claude.md',
    ]),
  );
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(input.value).toBe('Read @src/claude-notes.md ');
  fireEvent.change(input, { target: { value: 'Read @my' } });
  fireEvent.click(await screen.findByRole('option', { name: /my claude/ }));
});
