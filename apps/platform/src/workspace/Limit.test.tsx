/* A usage limit reached (D154), on the page: which one, when it resets, and the ways on. */
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { A, FakeSource, fakeServer, openSinopis } from '@/test/sinopis';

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
  ...{ id: 't1', at: '2026-12-21T10:00:00.000Z', cli: 'claude', prompt: 'Paint the wall', web: false },
  ...{ said: [], actions: [], files: [], outcome: 'failed', limit: true },
};
const open = (limited: object) => {
  const server = fakeServer(({ method, url, body }) => {
    if (!url.endsWith('/continue')) return undefined;
    if (method === 'DELETE') server.conversations[A].limited.at = null;
    else if (body.wait) server.conversations[A].limited.at = server.conversations[A].limited.resetsAt;
    else return { job: 'j1', turn: 't2' };
    return server.conversations[A];
  });
  server.conversations[A].turns = [turn];
  server.conversations[A].limited = { turn: 't1', cli: 'claude', name: 'five_hour', at: null, ...limited };
  openSinopis(A);
  return server;
};

it('names the limit, waits only when asked, and the wait can be called off', async () => {
  const { calls } = open({ resetsAt: Date.now() + 3600_000 });
  expect(await screen.findByText('Claude Code reached its session limit (5 h).')).toBeTruthy();
  expect(screen.getByText('Stopped by the usage limit')).toBeTruthy();
  expect(calls.some((c) => c.url.endsWith('/continue'))).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: /^Continue at / }));
  expect(await screen.findByText(/^The request goes on by itself: /)).toBeTruthy();
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel the wait' }));
  expect(await screen.findByRole('button', { name: /^Continue at / })).toBeTruthy();
});

it('goes on with the other AI, followed like any request', async () => {
  const { calls } = open({ resetsAt: Date.now() + 3600_000 });
  fireEvent.click(await screen.findByRole('button', { name: 'Continue with Codex CLI' }));
  await waitFor(() => expect(calls.find((c) => c.url.endsWith('/continue'))?.body).toEqual({ cli: 'codex' }));
  await waitFor(() => expect(FakeSource.at('/api/jobs/j1/events')).toBeTruthy());
  await act(async () => {});
  expect(screen.queryByText(/reached its session limit/)).toBeNull();
});

it('asks again when the time passed while Sinopis was closed', async () => {
  const past = Date.now() - 3600_000;
  open({ resetsAt: past, at: past });
  expect(await screen.findByText('The request is kept, and the limit has reset.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Continue with Claude Code' })).toBeTruthy();
});

describe('a request that failed (D205)', () => {
  const failed = (why: object, more: object = {}) => {
    const server = fakeServer(({ url }) => (url.endsWith('/continue') ? { job: 'j1', turn: 't2' } : undefined));
    server.conversations[A].turns = [{ ...turn, limit: undefined, why, ...more }];
    server.conversations[A].failed = { turn: 't1', cli: 'claude' };
    openSinopis(A);
    return server;
  };
  it('says why once, and Try again sends it again', async () => {
    const { calls } = failed({ code: 'ai_offline', said: 'ECONNRESET' });
    expect(await screen.findAllByText(/The AI could not reach its service/)).toHaveLength(1);
    // a known cause needs no other words
    expect(screen.queryByText('ECONNRESET')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/continue'))?.body).toEqual({ cli: 'claude' }));
    await waitFor(() => expect(FakeSource.at('/api/jobs/j1/events')).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });
  it('goes on after Cræftware closed in the middle (D207)', async () => {
    const { calls } = failed({ code: 'ai_cut' }, { outcome: 'stopped' });
    expect(await screen.findByText('Cræftware closed during this work. What was done is kept.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/continue'))?.body).toEqual({ cli: 'claude' }));
  });
  it('shows the tool’s own words when we have none, offers the other AI, and the way back in', async () => {
    failed({ code: 'ai_failed', said: 'Something odd' });
    expect(await screen.findByText('Something odd')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Continue with Codex CLI' })).toBeTruthy();
    cleanup();
    failed({ code: 'ai_signed_out' });
    expect(await screen.findByRole('button', { name: 'Sign in again' })).toBeTruthy();
  });
});
