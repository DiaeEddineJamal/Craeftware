/* The AIs' questions on the page (D139): each shows in its own conversation only, comes back after a reload,
 * stays until its answer arrived, and marks its conversation in the sidebar; a conversation at work that is
 * opened again follows its job. */
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { A, B, FakeSource, fakeServer, openSinopis, P } from '@/test/sinopis';

vi.mock('shiki', () => ({ createHighlighter: () => new Promise(() => {}) }));
vi.mock('thinking-orbs', () => ({ ThinkingOrb: () => <span data-testid="orb" /> }));
vi.mock('@craeftware/ui/rare/matrix-orb', () => ({ default: () => <span /> }));
MotionGlobalConfig.skipAnimations = true;

beforeEach(() => localStorage.setItem('fk-platform-locale', 'en'));
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const ask = (id: string, conversation: string, question: string) => ({
  id,
  action: 'ask',
  args: { question, options: ['Yes', 'No'] },
  agent: 'Claude',
  conversation,
});
const stream = `/api/projects/${P}/browser/commands`;

describe('a question', () => {
  it('shows in the conversation whose AI asked it, and in no other', async () => {
    fakeServer();
    const page = openSinopis(A);
    await screen.findByRole('textbox', { name: 'What you want' });
    FakeSource.at(stream).send(ask('q1', B, 'Which font?'));
    FakeSource.at(stream).send(ask('q2', A, 'Which colour?'));
    expect(await screen.findAllByText('Which colour?')).not.toHaveLength(0);
    expect(screen.queryByText('Which font?')).toBeNull();
    await page.go(B);
    expect(await screen.findAllByText('Which font?')).not.toHaveLength(0);
    expect(screen.queryByText('Which colour?')).toBeNull();
  });

  it('wraps a long question, so its answers stay on the screen', async () => {
    const question = 'Which of these do you mean? '.repeat(20).trim();
    fakeServer();
    openSinopis(A);
    await screen.findByRole('textbox', { name: 'What you want' });
    FakeSource.at(stream).send(ask('q1', A, question));
    const title = await screen.findByRole('heading', { name: question });
    for (let e: Element | null = title; e; e = e.parentElement) expect(e.className).not.toMatch(/nowrap|truncate/);
    expect(title.querySelector('[class*=nowrap], [class*=truncate]')).toBeNull();
  });

  it('is not said to wait once it is answered', async () => {
    const { conversations } = fakeServer();
    const turn = { id: 't1', at: '2026-12-26T10:00:00.000Z', cli: 'claude', prompt: 'Build it', web: false };
    conversations[A].turns = [{ ...turn, said: [], actions: [], files: [], outcome: 'working' }];
    conversations[A].job = { id: 'j1', turn: 't1' };
    openSinopis(A);
    await waitFor(() => expect(FakeSource.at('/api/jobs/j1/events')).toBeTruthy());
    FakeSource.at(stream).send(ask('q1', A, 'Which font?'));
    FakeSource.at('/api/jobs/j1/events').send({ type: 'line', text: 'MCP atelier-browser ask_person' });
    expect(await screen.findByText('Waiting for your answer')).toBeTruthy();
    FakeSource.at(stream).send({ type: 'settled', id: 'q1' });
    await waitFor(() => expect(screen.queryByText('Waiting for your answer')).toBeNull());
  });

  it('is there again after a reload, and goes when it was answered elsewhere', async () => {
    fakeServer();
    openSinopis(A);
    await screen.findByRole('textbox', { name: 'What you want' });
    FakeSource.at(stream).send({ type: 'asks', asks: [ask('q2', A, 'Which colour?')] });
    expect(await screen.findAllByText('Which colour?')).not.toHaveLength(0);
    FakeSource.at(stream).send({ type: 'settled', id: 'q2' });
    await waitFor(() => expect(screen.queryByText('Which colour?')).toBeNull());
  });

  it('stays when its answer could not be sent, and goes once it is', async () => {
    let down = true;
    const { calls } = fakeServer((c) =>
      c.url.includes('/browser/results/') && down
        ? new Response('{"error":"server_error"}', { status: 500 })
        : undefined,
    );
    openSinopis(A);
    await screen.findByRole('textbox', { name: 'What you want' });
    FakeSource.at(stream).send({
      ...ask('q3', A, ''),
      action: 'approve',
      args: { tool_name: 'Bash', input: { command: 'npm test' } },
    });
    const allow = () => fireEvent.click(screen.getByRole('button', { name: /^(Approve|Allow)/ }));
    expect(await screen.findByText('Claude asks for permission')).toBeTruthy();
    allow();
    const sent = () => calls.filter((c) => c.url.endsWith('/browser/results/q3'));
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(screen.getByText('Claude asks for permission')).toBeTruthy();
    down = false;
    await waitFor(allow);
    await waitFor(() => expect(sent()).toHaveLength(2));
    await waitFor(() => expect(screen.queryByText('Claude asks for permission')).toBeNull());
  });

  it('says that running the project is allowed for good, not once', async () => {
    fakeServer();
    openSinopis(A);
    await screen.findByRole('textbox', { name: 'What you want' });
    const run = { tool_name: 'Bash', input: { command: 'npm run dev' }, run: true };
    FakeSource.at(stream).send({ ...ask('q4', A, ''), action: 'approve', args: run });
    expect(await screen.findByText('Claude wants to run your project')).toBeTruthy();
    expect(screen.getByText(/Next time it starts without asking you/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Allow' })).toBeTruthy();
  });

  it('marks its conversation in the sidebar, and says so with a way to it', async () => {
    const { conversations } = fakeServer();
    conversations[B].asking = true;
    conversations[B].running = true;
    const page = openSinopis(A);
    const tree = await screen.findByRole('navigation', { name: /^conversations$/i });
    expect(await within(tree).findByRole('img', { name: 'Needs your answer' })).toBeTruthy();
    expect(await screen.findByText('“Fonts” needs your answer.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    await waitFor(() => expect(page.router.state.location.pathname).toBe(`/atelier/${P}/${B}`));
  });
});

describe('a conversation at work, opened again', () => {
  it('follows its job, so its words, Stop and steering are there', async () => {
    const { calls, conversations } = fakeServer((c) => (c.url.endsWith('/steer') ? { mode: 'live' } : undefined));
    conversations[A].turns = [
      {
        id: 't1',
        at: '',
        cli: 'claude',
        prompt: 'Paint it',
        web: true,
        said: [],
        actions: [],
        files: [],
        outcome: 'working',
      },
    ];
    conversations[A].job = { id: 'j9', turn: 't1' };
    openSinopis(A);
    await waitFor(() => expect(FakeSource.at('/api/jobs/j9/events')).toBeTruthy());
    const job = FakeSource.at('/api/jobs/j9/events');
    job.send({ type: 'line', text: 'run r9' });
    job.send({ type: 'line', text: 'Mixing the **red**.' });
    expect(screen.getAllByRole('group', { name: 'Paint it' })).toHaveLength(1);
    expect(screen.getByText('red').tagName).toBe('STRONG');
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(calls.some((c) => c.url === `/api/projects/${P}/conversations/${A}/stop`)).toBe(true));
  });
});
