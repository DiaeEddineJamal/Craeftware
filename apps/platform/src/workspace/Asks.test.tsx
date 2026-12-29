/* A permission Claude asks for (D116, D204): once, for good in the project, or no; for good only when it is offered. */
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { A, FakeSource, fakeServer, openSinopis, P } from '@/test/sinopis';

vi.mock('thinking-orbs', () => ({ ThinkingOrb: () => <span /> }));
vi.mock('@craeftware/ui/rare/matrix-orb', () => ({ default: () => <span /> }));
delete (Element.prototype as { animate?: unknown }).animate;

beforeEach(() => {
  localStorage.setItem('fk-platform-locale', 'en');
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const asked = async (args: object, kept?: string[]) => {
  const { calls } = fakeServer((c) => (c.url.includes('/browser/results/') ? { ok: true, kept } : undefined));
  openSinopis(A);
  await waitFor(() => expect(FakeSource.at(`/api/projects/${P}/browser/commands`)).toBeTruthy());
  FakeSource.at(`/api/projects/${P}/browser/commands`).send({
    ...{ id: 'q1', action: 'approve', agent: 'Claude', conversation: A },
    args: { tool_name: 'Bash', ...args },
  });
  await screen.findByRole('button', { name: 'Allow once' });
  return () => calls.find((c) => c.url.endsWith('/browser/results/q1'))?.body;
};

it('offers to allow a command for good, by its start, and says so to the platform', async () => {
  const answer = await asked({ input: { command: 'npm install lodash' }, always: ['npm install'] }, ['npm install']);
  const always = screen.getByRole('button', { name: 'Always allow in this project: npm install' });
  await act(async () => void fireEvent.click(always));
  expect(answer()).toEqual({ ok: true, data: { allow: true, always: true } });
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Allow once' })).toBeNull());
});

it('offers only once or no for a command to be looked at each time', async () => {
  const answer = await asked({ input: { command: 'curl https://x.test' }, always: [] });
  expect(screen.queryByRole('button', { name: /^Always allow/ })).toBeNull();
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Allow once' })));
  expect(answer()).toEqual({ ok: true, data: { allow: true } });
});

it('says when the list could not keep it', async () => {
  await asked({ input: { command: 'npm test' }, always: ['npm test'] });
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: /^Always allow/ })));
  expect(await screen.findByText(/Allowed this time/)).toBeTruthy();
});
