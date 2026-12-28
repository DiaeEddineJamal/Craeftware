/* Helpers in the conversation and the Tasks panel (D195), on the whole page with a stand-in for the server. */
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { A, fakeServer, FakeSource, openSinopis, type Call } from '@/test/sinopis';
import { helpersIn, spanOf } from './tasks';
import { matchesOf } from './TasksPanel';
import { readActivity } from './Thread';

beforeEach(() => localStorage.setItem('fk-platform-locale', 'en'));
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});
const helper = (p: object) => `helper ${JSON.stringify(p)}`;
const turn = (more: object) => ({
  ...{ id: 'a1', at: '2026-12-26T10:00:00Z', cli: 'claude', prompt: 'Look at it', web: false, said: ['Here.'] },
  ...{ actions: [], files: [], outcome: 'applied', ...more },
});

describe('the lines of helpers', () => {
  const lines = [
    helper({ id: 'h1', name: 'Read', state: 'working', at: 1000 }),
    '@helper h1 Read a.js',
    '@helper h1 doing {"command":"ls"}',
    '@helper h1 tool {"command":"ls","output":"x","exit":0}',
    '@helper h1 Its own\nwords',
    helper({ id: 'h1', state: 'done', ms: 5000 }),
    'The answer.',
  ];
  it('make each helper, and none of the conversation', () => {
    expect(helpersIn(lines)).toMatchObject([{ id: 'h1', name: 'Read', state: 'done', tools: [{ command: 'ls' }] }]);
    expect(helpersIn(lines)[0]!.steps).toEqual(['Read a.js', 'Its own\nwords']);
    expect(readActivity(lines)).toMatchObject({ text: 'The answer.', tools: [] });
    expect(spanOf(helpersIn(lines), 0)).toBe(5);
  });
  it('are searched whatever their case', () => {
    expect(matchesOf('Error, error', 'ERROR')).toEqual([0, 7]);
    expect(matchesOf('abc', '')).toEqual([]);
  });
});

it('shows a card for the helpers of a turn, and each in the panel', async () => {
  const s = fakeServer();
  s.conversations[A].turns = [
    turn({
      helpers: [
        {
          ...{ id: 'h1', name: 'Read the hooks', state: 'done', at: 1000, ms: 4000, task: 'Please read' },
          ...{ steps: ['Read a.js'], tools: [{ command: 'ls', output: 'one', exit: 0 }], result: 'All **fine**.' },
        },
        { id: 'h2', name: 'Check', state: 'working', at: 1000, steps: [], tools: [] },
      ],
    }),
  ];
  openSinopis(A);
  // the turn is over: nothing in it still works
  fireEvent.click(await screen.findByRole('button', { name: /2 helpers.*1 of 2 done · 1 stopped/ }));
  const panel = screen.getByRole('region', { name: 'Background tasks' });
  fireEvent.click(within(panel).getByRole('button', { name: /Read the hooks/ }));
  expect(within(panel).getByText('Please read')).toBeTruthy();
  expect(within(panel).getByText('fine')).toBeTruthy();
  expect(within(panel).queryByRole('button', { name: 'Stop' })).toBeNull();
  fireEvent.click(within(panel).getByRole('button', { name: 'ls' }));
  expect(within(panel).getByLabelText('Command output').textContent).toBe('one');
  fireEvent.click(screen.getByRole('button', { name: 'Close Background tasks' }));
  expect(screen.queryByRole('region', { name: 'Background tasks' })).toBeNull();
});

it('opens a command there with its whole output, and finds words in it', async () => {
  const s = fakeServer((c: Call) =>
    c.url.endsWith('/outputs/a1.1') ? { output: 'first fail\nthen FAIL' } : undefined,
  );
  s.conversations[A].turns = [turn({ tools: [{ command: 'npm test', output: 'FAIL', exit: 1, whole: 'a1.1' }] })];
  openSinopis(A);
  fireEvent.click(await screen.findByRole('button', { name: /Ran npm test/ }));
  const out = screen.getByLabelText('Command output');
  await waitFor(() => expect(out.textContent).toBe('first fail\nthen FAIL'));
  const search = screen.getByRole('textbox', { name: 'Search the output' });
  fireEvent.change(search, { target: { value: 'fail' } });
  expect(screen.getByText('1 of 2')).toBeTruthy();
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(out.querySelector('[data-current]')!.textContent).toBe('FAIL');
});

it('says how many work, and stops one alone', async () => {
  const s = fakeServer((c: Call) => (c.url.endsWith('/stop') ? { stopping: true } : undefined));
  s.conversations[A].turns = [turn({ outcome: 'working', said: [] })];
  s.conversations[A].job = { id: 'j1', turn: 'a1' };
  openSinopis(A);
  await waitFor(() => expect(FakeSource.at('/api/jobs/j1/events')).toBeTruthy());
  const say = (text: string) => FakeSource.at('/api/jobs/j1/events').send({ type: 'line', text });
  say(helper({ id: 'h1', kind: 'agent', name: 'Read the hooks', state: 'working', at: Date.now(), stops: true }));
  fireEvent.click(screen.getByRole('button', { name: '1 task running' }));
  const panel = screen.getByRole('region', { name: 'Background tasks' });
  fireEvent.click(within(panel).getByRole('button', { name: /Read the hooks/ }));
  fireEvent.click(within(panel).getByRole('button', { name: 'Stop' }));
  await waitFor(() => expect(s.calls.some((c) => c.url.endsWith('/helpers/h1/stop'))).toBe(true));
  say(helper({ id: 'h1', state: 'stopped', ms: 1000 }));
  expect(screen.queryByRole('button', { name: '1 task running' })).toBeNull();
  expect(within(panel).getByRole('status').textContent).toContain('Stopped');
});
