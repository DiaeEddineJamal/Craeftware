/* The reply as it is written (D149): in the reply's place, as Markdown, and the finished text takes over
 * without a second copy. */
import { cleanup, screen, waitFor } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { A, FakeSource, fakeServer, openSinopis } from '@/test/sinopis';
import { shownLive } from './Thread';

vi.mock('shiki', () => ({ createHighlighter: () => new Promise(() => {}) }));
vi.mock('thinking-orbs', () => ({ ThinkingOrb: () => <span data-testid="orb" /> }));
vi.mock('@frescokit/ui/rare/matrix-orb', () => ({ default: () => <span /> }));
MotionGlobalConfig.skipAnimations = true;
beforeEach(() => localStorage.setItem('fk-platform-locale', 'en'));
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('the reply as it is written', () => {
  it('shows the words as they come, then the finished text once', async () => {
    const server = fakeServer();
    server.conversations[A].turns = [
      {
        id: 't1',
        at: '',
        cli: 'claude',
        prompt: 'Paint',
        web: true,
        said: [],
        actions: [],
        files: [],
        outcome: 'working',
      },
    ];
    server.conversations[A].job = { id: 'j9', turn: 't1' };
    openSinopis(A);
    await waitFor(() => expect(FakeSource.at('/api/jobs/j9/events')).toBeTruthy());
    const job = FakeSource.at('/api/jobs/j9/events');
    const reply = () => document.querySelector('[data-slot="message-content"] [aria-live]')?.textContent ?? '';
    job.send({ type: 'live', text: 'The **pla', at: 0 });
    expect(reply()).toContain('The pla');
    expect(screen.getByText('pla').tagName).toBe('STRONG');
    job.send({ type: 'live', text: 'ster** is wet', at: 9 });
    expect(reply()).toContain('The plaster is wet');
    job.send({ type: 'line', text: 'context 12' });
    expect(reply()).toContain('The plaster is wet');
    job.send({ type: 'line', text: 'The **plaster** is wet.', said: true });
    expect(reply().match(/plaster/g)).toHaveLength(1);
    job.send({ type: 'live', text: 'Next', at: 0 });
    expect(reply()).toMatch(/is wet\..*Next/s);
  });

  it('never shows a note for the memory, even half written', () => {
    expect(shownLive('Done.\nMEM')).toBe('Done.');
    expect(shownLive('Done.\nMEMORY: dark')).toBe('Done.');
    expect(shownLive('Done.\nMEMORY: dark\nMore')).toBe('Done.\nMore');
    expect(shownLive('My words')).toBe('My words');
  });
});
