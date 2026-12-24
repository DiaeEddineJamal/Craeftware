/* Nothing typed is lost (D140): a draft per conversation, text and attachments together, through a change
 * of conversation and a reload; files attached while the AI works go with the message that steers it; a
 * message that never reached the AI is back in the box. */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { A, B, box, FakeSource, fakeServer, openSinopis, P, type Call } from '@/test/sinopis';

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

const type = async (text: string) =>
  fireEvent.change(await box(), { target: { value: text, selectionStart: text.length } });
const attach = async (name: string) =>
  fireEvent.paste(await box(), { clipboardData: { files: [new File(['x'], name, { type: 'application/pdf' })] } });
const card = async (name: string) => within((await box()).closest('form')!).findByText(name);
let n = 0;
const uploads = (c: Call) => {
  if (!c.url.includes('/atelier/uploads?name=')) return undefined;
  const name = c.url.split('name=')[1]!;
  return { upload: `0000000${++n}-${name}`, name, size: 9 };
};
/** Conversation A with a turn at work, its job followed. */
const atWork = async (answer: (c: Call) => unknown) => {
  const server = fakeServer((c) => answer(c) ?? uploads(c));
  server.conversations[A].turns = [
    {
      id: 't1',
      at: '',
      cli: 'codex',
      prompt: 'Paint it',
      web: true,
      said: [],
      actions: [],
      files: [],
      outcome: 'working',
    },
  ];
  server.conversations[A].job = { id: 'j9', turn: 't1' };
  const page = openSinopis(A);
  await waitFor(() => expect(FakeSource.at('/api/jobs/j9/events')).toBeTruthy());
  FakeSource.at('/api/jobs/j9/events').send({ type: 'line', text: 'run r9' });
  return { ...server, page, job: FakeSource.at('/api/jobs/j9/events') };
};

describe('a draft', () => {
  it('stays with its conversation, its text and its files, through a change and a reload', async () => {
    fakeServer(uploads);
    const page = openSinopis(A);
    await type('make the walls red');
    await attach('walls.pdf');
    await card('walls.pdf');
    await page.go(B);
    expect((await box()).value).toBe('');
    expect(screen.queryByText('walls.pdf')).toBeNull();
    await type('another font');
    await page.go(A);
    expect((await box()).value).toBe('make the walls red');
    expect(await card('walls.pdf')).toBeTruthy();
    cleanup();
    openSinopis(A);
    expect((await box()).value).toBe('make the walls red');
    expect(await card('walls.pdf')).toBeTruthy();
    cleanup();
    openSinopis(B);
    expect((await box()).value).toBe('another font');
  });

  it('takes the files whose upload ends after the conversation was left', async () => {
    let release = () => {};
    const slow = new Promise<void>((r) => (release = r));
    fakeServer(async (c) => {
      const up = uploads(c);
      if (up) await slow;
      return up;
    });
    const page = openSinopis(A);
    await attach('late.pdf');
    await page.go(B);
    await act(async () => release());
    expect(screen.queryByText('late.pdf')).toBeNull();
    await page.go(A);
    expect(await card('late.pdf')).toBeTruthy();
  });

  it('for a new conversation goes along what was typed while its first request left', async () => {
    let release = () => {};
    const slow = new Promise<void>((r) => (release = r));
    fakeServer(async (c) => {
      if (!c.url.endsWith('/turns')) return undefined;
      await slow;
      return { job: 'j1' };
    });
    const page = openSinopis();
    await type('Start');
    fireEvent.keyDown(await box(), { key: 'Enter' });
    await type('and then this');
    await act(async () => release());
    await waitFor(() => expect(page.router.state.location.pathname).toBe(`/atelier/${P}/c00000000003`));
    expect((await box()).value).toBe('and then this');
  });

  it('gets a refused request back, above what was typed since, its files still there', async () => {
    let release = () => {};
    const slow = new Promise<void>((r) => (release = r));
    fakeServer(async (c) => {
      if (!c.url.endsWith('/turns')) return uploads(c);
      await slow;
      return new Response('{"error":"upload_missing"}', { status: 400 });
    });
    openSinopis(A);
    await attach('plan.pdf');
    await card('plan.pdf');
    await type('follow the plan');
    fireEvent.keyDown(await box(), { key: 'Enter' });
    await type('quickly');
    await act(async () => release());
    await waitFor(async () => expect((await box()).value).toBe('follow the plan\nquickly'));
    expect(await card('plan.pdf')).toBeTruthy();
    expect(await screen.findByText(/An attached file is no longer on the platform/)).toBeTruthy();
  });
});

describe('a message sent while the AI works', () => {
  it('takes the files attached with it', async () => {
    const { calls } = await atWork((c) => (c.url.endsWith('/steer') ? { mode: 'live' } : undefined));
    await attach('shade.pdf');
    await card('shade.pdf');
    await type('this shade');
    fireEvent.keyDown(await box(), { key: 'Enter' });
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/steer'))).toBe(true));
    const { body } = calls.find((c) => c.url.endsWith('/steer'))!;
    expect(body.text).toBe('this shade');
    expect(body.files).toHaveLength(1);
    expect(body.attachments).toMatchObject([{ upload: body.files[0], name: 'shade.pdf' }]);
    // out of the composer, under the request
    const live = screen.getByRole('group', { name: 'Paint it' });
    expect(await within(live).findByText('shade.pdf')).toBeTruthy();
    expect(within((await box()).closest('form')!).queryByText('shade.pdf')).toBeNull();
  });

  it('is back in the box when the step it waited for was stopped', async () => {
    const { conversations, job } = await atWork((c) => (c.url.endsWith('/steer') ? { mode: 'queued' } : undefined));
    await attach('shade.pdf');
    await card('shade.pdf');
    await type('this shade');
    fireEvent.keyDown(await box(), { key: 'Enter' });
    expect(await screen.findByText('Codex will read it right after its current step.')).toBeTruthy();
    expect((await box()).value).toBe('');
    conversations[A].turns = [{ ...conversations[A].turns[0], outcome: 'stopped' }];
    delete conversations[A].job;
    job.send({ type: 'failed', error: 'ai_stopped' });
    await waitFor(async () => expect((await box()).value).toBe('this shade'));
    expect(await card('shade.pdf')).toBeTruthy();
  });

  it('stays in the box when the pull request’s card asks the AI for something, and Stop ends that in time', async () => {
    const failing = { id: 'r1', name: 'test', state: 'failed', url: null };
    const follow = {
      pull: { state: 'open', base: 'main' },
      merge: 'clean',
      checks: [failing],
      partial: false,
      remarks: [],
    };
    let read = () => {};
    const { calls, conversations } = fakeServer((c) => {
      if (c.url.endsWith('/pull/follow')) return follow;
      if (c.url.endsWith('/pull/hand'))
        return new Promise(
          (r) => (read = () => r({ note: 'from GitHub', files: [{ name: 'check-1.txt', text: 'x' }] })),
        );
      return c.url.endsWith('/turns') ? { job: 'j1' } : uploads(c);
    });
    const names = { fullName: 'a/b', branch: 'x', base: 'main' };
    conversations[A].pull = { number: 7, url: 'https://github.com/a/b/pull/7', state: 'open', ...names };
    openSinopis(A);
    await type('use this logo');
    await attach('logo.pdf');
    await card('logo.pdf');
    const sent = () => calls.filter((c) => c.url.endsWith('/turns'));
    const asked = () => calls.filter((c) => c.url.endsWith('/pull/hand'));
    fireEvent.click(await screen.findByRole('button', { name: 'Fix it' }));
    await waitFor(() => expect(asked()).toHaveLength(1));
    // Stop before it left
    await type('');
    fireEvent.click(await screen.findByRole('button', { name: 'Stop' }));
    await act(async () => read());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Fix it' })).toHaveProperty('disabled', false));
    expect(sent()).toHaveLength(0);
    await type('use this logo');
    fireEvent.click(screen.getByRole('button', { name: 'Fix it' }));
    await waitFor(() => expect(asked()).toHaveLength(2));
    await act(async () => read());
    await waitFor(() => expect(sent()).toHaveLength(1));
    const { body } = sent()[0]!;
    expect(body).toMatchObject({ prompt: 'Fix the failing checks of pull request 7', alone: true });
    expect(body.note).toContain('from GitHub');
    expect(body.attachments.map((x: any) => x.name)).toEqual(['check-1.txt']);
    expect((await box()).value).toBe('use this logo');
    await card('logo.pdf');
  });
});
