/*
 * The review's Run checks (D135): the project's check command run in the conversation's working copy, its
 * pass or failure with the last lines, a stop while it runs, and the hint when the copy lacks its
 * dependencies and the project has no setup command.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newQueryClient, Providers } from '@/App';
import { ChecksBar, type CheckResult } from './Checks';

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

let requests: { method: string; url: string }[];
/** What the job sends: lines while it runs, then its end (none: it keeps running). */
let job: { lines: string[]; end?: CheckResult };
beforeEach(() => {
  localStorage.setItem('fk-platform-locale', 'en');
  requests = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      requests.push({ method: init?.method ?? 'GET', url });
      return json(url.endsWith('/checks') && init?.method !== 'DELETE' ? { job: 'j1' } : { ok: true });
    }),
  );
  vi.stubGlobal(
    'EventSource',
    class {
      onmessage: ((m: { data: string }) => void) | null = null;
      constructor() {
        setTimeout(() => {
          for (const text of job.lines) this.onmessage?.({ data: JSON.stringify({ type: 'line', text }) });
          if (job.end) this.onmessage?.({ data: JSON.stringify({ type: 'done', result: job.end }) });
        });
      }
      close() {}
    },
  );
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const result = (r: Partial<CheckResult>): CheckResult => ({
  command: 'npm test',
  passed: true,
  exit: 0,
  timedOut: false,
  stopped: false,
  lines: [],
  setup: false,
  missing: false,
  ...r,
});
const bar = () =>
  render(
    <Providers client={newQueryClient()}>
      <ChecksBar projectId="p1" cid="c1" command="npm test" />
    </Providers>,
  );

describe('Run checks in the review (D135)', () => {
  it('runs the command in the conversation’s copy and says they passed, with the last lines', async () => {
    job = { lines: ['$ npm test', '3 passed'], end: result({ lines: ['3 passed'] }) };
    bar();
    expect(screen.getByText('npm test')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Run checks' }));
    expect(await screen.findByText('Passed')).toBeTruthy();
    expect(requests).toEqual([{ method: 'POST', url: '/api/projects/p1/conversations/c1/checks' }]);
    expect(screen.getByLabelText('Output of the checks').textContent).toBe('3 passed');
    expect(screen.getByRole('button', { name: 'Run again' })).toBeTruthy();
  });

  it('shows a failure with its exit code, and says when the copy lacks its dependencies', async () => {
    job = {
      lines: [],
      end: result({ passed: false, exit: 1, lines: ["Error: Cannot find module 'vitest'"], missing: true }),
    };
    bar();
    fireEvent.click(screen.getByRole('button', { name: 'Run checks' }));
    expect(await screen.findByText('Failed (exit 1)')).toBeTruthy();
    expect(screen.getByText(/this project has no setup command/)).toBeTruthy();
    expect(screen.getByLabelText('Output of the checks').textContent).toContain('Cannot find module');
  });

  it('can be stopped while it runs', async () => {
    job = { lines: ['$ npm test', 'running 1 of 300'] };
    bar();
    fireEvent.click(screen.getByRole('button', { name: 'Run checks' }));
    expect(await screen.findByText('Running…')).toBeTruthy();
    // the output as it comes, without the command line
    await waitFor(() => expect(screen.getByLabelText('Output of the checks').textContent).toBe('running 1 of 300'));
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await waitFor(() =>
      expect(requests.at(-1)).toEqual({ method: 'DELETE', url: '/api/projects/p1/conversations/c1/checks' }),
    );
  });
});
