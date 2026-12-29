/* Trying the AI's version before Apply (D151): what stands in the way is said first, and the browser shows
 * the version, how to sign in to it, and leaves it when it ends. */
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { A, fakeServer, openSinopis } from '@/test/sinopis';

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
const refuse = (error: string) => new Response(JSON.stringify({ error }), { status: 409 });
const stopped = {
  state: 'stopped',
  port: null,
  path: '/admin/',
  scratch: false,
  error: null,
  log: [],
  admin: null,
  mails: [],
};

/** The page with changes to review, and a server whose version follows `post`. */
const open = (post: (body: any) => unknown) => {
  let status: unknown = stopped;
  const server = fakeServer(({ method, url, body }) => {
    if (url === '/api/previews') return { url: `http://localhost:1${body.port}` };
    if (!url.endsWith('/version')) return undefined;
    if (method === 'DELETE') status = stopped;
    if (method === 'POST') {
      const r = post(body);
      if (r instanceof Response) return r;
      status = r;
    }
    return status;
  });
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
      outcome: 'pending',
    },
  ];
  server.conversations[A].review = {
    run: 'r',
    changes: [{ path: 'custom/a.ts', kind: 'changed', allowed: true, diff: '' }],
  };
  openSinopis(A);
  return server;
};
const frame = () => document.querySelector('iframe')?.getAttribute('src') ?? null;

describe('trying the AI’s version', () => {
  it('asks to stop the project first, then shows the version in the browser until it is stopped', async () => {
    const running = {
      ...stopped,
      state: 'running',
      port: 5001,
      admin: { email: 'admin@demo.test', password: 'made-up' },
      mails: [{ at: '', code: '123456' }],
    };
    open((body) => (body.stopRun ? running : refuse('version_db_busy')));
    fireEvent.click(await screen.findByRole('button', { name: 'Try this version' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Stop it and try' }));
    await waitFor(() => expect(frame()).toBe('http://localhost:15001/admin/'));
    expect(screen.getByText(/It runs on a copy of the database/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('123456')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(frame()).toBeNull());
    expect(screen.queryByText(/It runs on a copy/)).toBeNull();
  });

  it('can be stopped where it was started, at once (D205)', async () => {
    const { calls } = open(() => ({ ...stopped, state: 'starting', step: 'database' }));
    const start = await screen.findAllByRole('button', { name: 'Try this version' });
    fireEvent.click(start[0]!);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Stop this version' }))[0]!);
    expect((await screen.findAllByRole('button', { name: 'Try this version' })).length).toBeGreaterThan(0);
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url.endsWith('/version'))).toBe(true));
  });

  it('only explains when the database is online', async () => {
    const server = open(() => refuse('version_hosted'));
    fireEvent.click(await screen.findByRole('button', { name: 'Try this version' }));
    expect(await screen.findByText('This version cannot be tried here')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(server.calls.filter((c) => c.method === 'POST' && c.url.endsWith('/version'))).toHaveLength(1);
  });

  it('warns before a project’s own command runs, and does nothing on Cancel', async () => {
    const server = open((body) =>
      body.confirm ? { ...stopped, scratch: true, state: 'starting', step: 'start' } : refuse('version_confirm'),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Try this version' }));
    expect(await screen.findByText('Trying this can touch real data')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(server.calls.some((c) => c.body?.confirm)).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Try this version' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Run the command' }));
    // the version's own line, not the empty ones kept for screen readers
    await waitFor(() => expect(screen.getAllByRole('status').filter((x) => x.textContent)).toHaveLength(1));
    expect(server.calls.some((c) => c.body?.confirm)).toBe(true);
  });

  it('shows what the command said when it failed', async () => {
    open(() => ({ ...stopped, state: 'failed', error: 'version_build', log: ['a type error'] }));
    fireEvent.click(await screen.findByRole('button', { name: 'Try this version' }));
    expect(await screen.findByText('a type error')).toBeTruthy();
    expect(screen.getByText(/It does not build/)).toBeTruthy();
  });
});
