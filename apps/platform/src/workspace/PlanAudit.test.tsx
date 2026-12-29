/* A plan and its approval, and the changes read by another AI, at their lines (D189). */
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { A, box, FakeSource, fakeServer, openSinopis, P } from '@/test/sinopis';
import { draftKey, readDraft, updateDraft } from './drafts';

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
const turn = (over: object = {}) => ({
  ...{ id: 't1', at: '2026-12-25T10:00:00.000Z', cli: 'claude', prompt: 'Make a page', web: false },
  ...{ said: ['1. Write a page.'], actions: [], files: [], outcome: 'pending' },
  ...over,
});
const turns = ({ url }: { url: string }) => (url.endsWith('/turns') ? { job: 'j1' } : undefined);
type Server = ReturnType<typeof fakeServer>;
const sent = async (server: Server, n = 1) => {
  await waitFor(() => expect(server.calls.filter((c) => c.url.endsWith('/turns'))).toHaveLength(n));
  return server.calls.filter((c) => c.url.endsWith('/turns')).at(-1)!.body;
};
const write = async (text: string) => {
  const area = await box();
  fireEvent.change(area, { target: { value: text } });
  fireEvent.keyDown(area, { key: 'Enter' });
};

describe('a plan', () => {
  it('is asked for from the message box, for one request', async () => {
    const server = fakeServer(turns);
    openSinopis(A);
    await box();
    fireEvent.click(await screen.findByRole('button', { name: 'Add' }));
    fireEvent.click(await screen.findByRole('switch', { name: 'Plan first' }));
    expect(await screen.findByRole('button', { name: /Stop asking for a plan/ })).toBeTruthy();
    await write('A shop');
    expect(await sent(server)).toMatchObject({ prompt: 'A shop', plan: true });
    await waitFor(() => expect(screen.queryByRole('button', { name: /Stop asking for a plan/ })).toBeNull());
  });

  it('or to work until the checks pass, where the project has some, for as long as it is on (D209)', async () => {
    const effective = { checkCommand: 'npm test', commands: true, permission: 'edit' };
    const server = fakeServer((c) => turns(c) ?? (c.url.startsWith('/api/forge/settings') ? { effective } : undefined));
    server.conversations[A].turns = [
      turn({ checks: { passed: false } }),
      turn({ id: 't2', prompt: 'x', retry: 1, checks: { passed: false, why: 'same' } }),
    ];
    openSinopis(A);
    await box();
    // what was sent back is the platform's, in the person's language, and how it went is said
    expect(await screen.findByText('Correct what the checks found (try 1 of 3)')).toBeTruthy();
    expect(screen.getByText(/the AI changed nothing more/)).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Add' }));
    fireEvent.click(await screen.findByRole('switch', { name: 'Work until the checks pass' }));
    await write('A shop');
    expect(await sent(server)).toMatchObject({ prompt: 'A shop', until: true });
    expect(await screen.findByRole('button', { name: /Switch it off/ })).toBeTruthy();
  });

  it('is still asked for when the request could not leave', async () => {
    const refused = () => new Response(JSON.stringify({ error: 'ai_busy' }), { status: 409 });
    const server = fakeServer(({ url }) => (url.endsWith('/turns') ? refused() : undefined));
    updateDraft(draftKey(P, A), () => ({ plan: true }));
    openSinopis(A);
    await write('A shop');
    await sent(server);
    await waitFor(async () => expect((await box()).value).toBe('A shop'));
    expect(readDraft(draftKey(P, A)).plan).toBe(true);
  });

  it('waits for its approval, which starts the work with the AI chosen, even where it only reads', async () => {
    const server = fakeServer(
      (c) => turns(c) ?? (c.url.startsWith('/api/forge/settings') ? { effective: { permission: 'read' } } : undefined),
    );
    server.conversations[A].turns = [turn({ plan: {} })];
    openSinopis(A);
    const bar = await screen.findByRole('region', { name: /This plan waits/ });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await screen.findByText('Read only');
    fireEvent.click(within(bar).getByRole('button', { name: 'Build with Codex CLI' }));
    const body = await sent(server);
    expect(body).toMatchObject({ cli: 'codex', approve: true, alone: true, prompt: 'The plan is good: go ahead.' });
    expect(body.permission).toBe('edit');
    expect(body.plan).toBeUndefined();
    expect(screen.queryByRole('region', { name: /This plan waits/ })).toBeNull();
  });

  it('is changed by writing: the answer is a plan again, unless the person says not', async () => {
    const server = fakeServer(turns);
    server.conversations[A].turns = [turn({ plan: {} })];
    openSinopis(A);
    await screen.findByRole('region', { name: /This plan waits/ });
    expect((await box()).placeholder).toBe('What should change in this plan?');
    await write('Without the page');
    expect(await sent(server)).toMatchObject({ prompt: 'Without the page', plan: true });
  });

  it('is only said once it is approved', async () => {
    const server = fakeServer();
    server.conversations[A].turns = [turn({ plan: { approved: 'codex' } }), turn({ id: 't2', prompt: 'Go' })];
    openSinopis(A);
    expect(await screen.findByText('Plan approved · Codex CLI')).toBeTruthy();
    expect(screen.queryByRole('region', { name: /This plan waits/ })).toBeNull();
  });
});

const DIFF = ['--- a/custom/a.ts', '+++ b/custom/a.ts', '@@ -1,2 +1,2 @@', ' one', '-two', '+deux'].join('\n');
const finding = (over: object) => ({ ...{ file: 'custom/a.ts', severity: 'high', why: 'It breaks.' }, ...over });
const FOUND = [
  finding({ id: 'f1', line: 2, title: 'Not a number' }),
  finding({ id: 'f2', line: 40, title: 'Far away', severity: 'low' }),
];
const review = async (audit?: object, answer: Parameters<typeof fakeServer>[0] = turns) => {
  const server = fakeServer(answer);
  const c = server.conversations[A];
  c.turns = [turn({ files: [{ path: 'custom/a.ts', kind: 'changed' }] })];
  c.review = { run: 'r', changes: [{ path: 'custom/a.ts', kind: 'changed', allowed: true, diff: DIFF }] };
  if (audit) c.audit = { cli: 'codex', at: '2026-12-25T10:05:00.000Z', old: false, findings: FOUND, ...audit };
  openSinopis(A);
  fireEvent.click(await screen.findByRole('button', { name: 'Review the changes' }));
  return server;
};
const patches = (server: Server) => server.calls.filter((c) => c.method === 'PATCH').map((c) => c.body);

describe('changes read by another AI', () => {
  it('are discarded only once the person says so again (D202)', async () => {
    const server = await review(undefined, ({ url }) => (url.endsWith('/discard') ? { ok: true } : undefined));
    const discarded = () => server.calls.filter((c) => c.url.endsWith('/discard')).length;
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    const ask = await screen.findByRole('alertdialog');
    expect(ask.textContent).toMatch(/Discard th(is|ese)/);
    fireEvent.click(within(ask).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(discarded()).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(discarded()).toBe(1));
  });

  it('starts on a click, the AI that did not make them first, and can be stopped', async () => {
    const server = await review(undefined, ({ url, method }) =>
      url.endsWith('/audit') ? (method === 'POST' ? { job: 'a1' } : { ok: true }) : undefined,
    );
    expect(server.calls.some((c) => c.url.endsWith('/audit'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    const items = await screen.findAllByRole('menuitem');
    expect(items.map((x) => x.textContent)).toEqual(['By Codex CLI', 'By Claude Code, which made them']);
    fireEvent.click(items[0]!);
    expect(await screen.findByText('Reading the changes')).toBeTruthy();
    expect(server.calls.find((c) => c.url.endsWith('/audit'))!.body).toMatchObject({ cli: 'codex' });
    fireEvent.click(screen.getByRole('button', { name: 'Stop the review' }));
    expect(server.calls.at(-1)).toMatchObject({ method: 'DELETE' });
    // stopped by the person: nothing to say
    FakeSource.at('/api/jobs/a1/events').send({ type: 'failed', error: 'ai_stopped' });
    await waitFor(() => expect(screen.queryByText('Reading the changes')).toBeNull());
    expect(screen.queryByText(/didn’t change/)).toBeNull();
  });

  it('shows each finding at its line, or over the file when its line is not shown', async () => {
    await review({});
    const line = await screen.findByRole('group', { name: 'Not a number' });
    const before = screen.getByText('deux').closest('[data-row]')!;
    expect(before.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const away = screen.getByRole('group', { name: 'Far away' });
    expect(away.textContent).toContain('custom/a.ts:40');
    expect(away.compareDocumentPosition(before) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText(/Codex CLI found 2 problems/)).toBeTruthy();
  });

  it('hands what it found to the AI that made the changes, with what only the AI needs kept apart', async () => {
    const server = await review({}, (c) => turns(c) ?? (c.method === 'PATCH' ? { ok: true } : undefined));
    fireEvent.click(await screen.findByRole('button', { name: 'Fix all (2)' }));
    const body = await sent(server);
    expect(body).toMatchObject({ cli: 'claude', alone: true });
    expect(body.prompt).toBe(
      'Fix these 2 problems found in the review:\n\ncustom/a.ts:2\nNot a number\n\ncustom/a.ts:40\nFar away',
    );
    expect(body.note).toContain('It breaks.');
    await waitFor(() => expect(patches(server)).toEqual([{ ids: ['f1', 'f2'], state: 'sent' }]));
  });

  it('puts one aside, and leaves it there for the next click', async () => {
    const server = await review({ findings: [FOUND[0], { ...FOUND[1], state: 'dismissed' }] });
    const group = await screen.findByRole('group', { name: 'Not a number' });
    expect(screen.queryByRole('button', { name: /Fix all/ })).toBeNull();
    fireEvent.click(within(group).getByRole('button', { name: 'Dismiss' }));
    await waitFor(() => expect(patches(server)).toEqual([{ ids: ['f1'], state: 'dismissed' }]));
    fireEvent.click(screen.getByRole('button', { name: 'Bring back' }));
    await waitFor(() => expect(patches(server).at(-1)).toEqual({ ids: ['f2'], state: null }));
  });

  it('says when nothing was found, and when the changes are others by now', async () => {
    await review({ findings: [] });
    expect(await screen.findByText(/Codex CLI found no problem/)).toBeTruthy();
    cleanup();
    await review({ old: true });
    expect(await screen.findByText(/before other changes: review again/)).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Not a number' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Fix/ })).toBeNull();
  });
});
