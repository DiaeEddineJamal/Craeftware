/* Nothing typed is lost (D140): a draft per conversation, text and attachments together, through a change
 * of conversation and a reload; files attached while the AI works go with the message that steers it; a
 * message that never reached the AI is back in the box. */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from '@craeftware/ui/toast';
import { draftUploads } from './drafts';
import { A, B, box, FakeSource, fakeServer, openSinopis, P, type Call } from '@/test/sinopis';

vi.mock('shiki', () => ({ createHighlighter: () => new Promise(() => {}) }));
vi.mock('thinking-orbs', () => ({ ThinkingOrb: () => <span data-testid="orb" /> }));
vi.mock('@craeftware/ui/rare/matrix-orb', () => ({ default: () => <span /> }));
MotionGlobalConfig.skipAnimations = true;

beforeEach(() => localStorage.setItem('fk-platform-locale', 'en'));
afterEach(() => {
  toast.dismiss();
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

  it('takes every file given, and names the one that failed without losing the others (D205)', async () => {
    const { calls } = fakeServer((c) => {
      if (c.url.includes('bad.pdf')) return new Response('{"error":"upload_big"}', { status: 413 });
      return c.url.endsWith('/turns') ? { job: 'j1' } : uploads(c);
    });
    openSinopis(A);
    const files = Array.from({ length: 15 }, (_, i) => new File(['x'], i === 4 ? 'bad.pdf' : `f${i}.pdf`));
    fireEvent.paste(await box(), { clipboardData: { files } });
    expect(await screen.findByText('Not attached: bad.pdf', {}, { timeout: 10_000 })).toBeTruthy();
    await card('f14.pdf');
    await card('f0.pdf');
    await type('read them');
    fireEvent.keyDown(await box(), { key: 'Enter' });
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/turns'))?.body.files).toHaveLength(14));
  }, 20_000);

  it('says how many files a message could not take (D205)', async () => {
    fakeServer(uploads);
    const item = (i: number) => ({ id: `i${i}`, kind: 'file', name: `f${i}.pdf`, upload: `u-f${i}.pdf`, size: 9 });
    const items = Array.from({ length: 98 }, (_, i) => item(i));
    localStorage.setItem(`fk-draft:${P}:${A}`, JSON.stringify({ text: '', items }));
    openSinopis(A);
    const files = [98, 99, 100].map((i) => new File(['x'], `f${i}.pdf`));
    fireEvent.paste(await box(), { clipboardData: { files } });
    expect(await screen.findByText('1 file was not attached: 100 at most in a message.')).toBeTruthy();
    await card('f99.pdf');
    expect(within((await box()).closest('form')!).queryByText('f100.pdf')).toBeNull();
  });

  describe('sent while its files are on their way up (D205)', () => {
    const slowly = async (up: (c: Call) => unknown = uploads) => {
      let release = () => {};
      const slow = new Promise<void>((r) => (release = r));
      const { calls } = fakeServer(async (c) => {
        if (c.url.endsWith('/turns')) return { job: 'j1' };
        const r = up(c);
        if (r) await slow;
        return r;
      });
      const page = openSinopis(A);
      await attach('late.pdf');
      await type('read it ');
      fireEvent.keyDown(await box(), { key: 'Enter' });
      return {
        page,
        release: () => act(async () => release()),
        sent: () => calls.filter((c) => c.url.endsWith('/turns')),
      };
    };
    it('waits for them, then leaves by itself, once', async () => {
      const { release, sent } = await slowly();
      expect(await screen.findByText('Your message will leave as soon as the files are added.')).toBeTruthy();
      expect(sent()).toHaveLength(0);
      expect((await box()).value).toBe('read it ');
      await release();
      await waitFor(() => expect(sent()).toHaveLength(1));
      expect(sent()[0]!.body.attachments).toMatchObject([{ name: 'late.pdf' }]);
      expect((await box()).value).toBe('');
    });
    it('stays when the person writes again', async () => {
      const { release, sent } = await slowly();
      await type('no, wait');
      await release();
      await card('late.pdf');
      expect(sent()).toHaveLength(0);
      expect((await box()).value).toBe('no, wait');
    });
    it('stays when the file fails', async () => {
      const { release, sent } = await slowly((c) =>
        c.url.includes('/uploads?') ? new Response('{"error":"upload_big"}', { status: 413 }) : undefined,
      );
      await release();
      expect(await screen.findByText('Not attached: late.pdf')).toBeTruthy();
      expect(sent()).toHaveLength(0);
      expect((await box()).value).toBe('read it ');
    });
    it('is not sent behind the person’s back once they left the conversation', async () => {
      const { page, release, sent } = await slowly();
      await page.go(B);
      await release();
      await page.go(A);
      await card('late.pdf');
      expect(sent()).toHaveLength(0);
      expect((await box()).value).toBe('read it ');
    });
  });

  it('tells the platform which files it holds (D205)', async () => {
    fakeServer(uploads);
    const page = openSinopis(A);
    await attach('walls.pdf');
    await card('walls.pdf');
    await page.go(B);
    await attach('fonts.pdf');
    await card('fonts.pdf');
    expect(
      draftUploads()
        .map((x) => x.replace(/^\d+-/, ''))
        .sort(),
    ).toEqual(['fonts.pdf', 'walls.pdf']);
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

  /** A platform that keeps what waits, as the real one does (D208). */
  const waits = async (steer: 'live' | 'queued' = 'live') => {
    const all: any = {};
    let n = 0;
    const w = await atWork((c) => {
      if (!all.conversations) return undefined;
      const list = (all.conversations[A].queue ??= []);
      if (c.url.endsWith('/queue') || (c.url.endsWith('/steer') && steer === 'queued')) {
        list.push({ id: `q${++n}`, text: c.body.text, attached: c.body.attachments, items: c.body.items });
        return c.url.endsWith('/steer') ? { mode: 'queued', turn: 't1' } : { id: `q${n}` };
      }
      const id = /\/queue\/(\w+)/.exec(c.url)?.[1];
      if (!id) return c.url.endsWith('/steer') ? { mode: 'live' } : undefined;
      const at = list.findIndex((q: any) => q.id === id);
      if (at < 0) return new Response('{"error":"ai_queue_gone"}', { status: 409 });
      const [q] = list.splice(at, 1);
      return c.url.endsWith('/send') ? { ok: true } : { text: q.text, items: q.items ?? [] };
    });
    all.conversations = w.conversations;
    return { ...w, list: () => w.conversations[A].queue as any[] };
  };
  const stopped = (conversations: any) => {
    conversations[A].turns = [{ ...conversations[A].turns[0], outcome: 'stopped' }];
    delete conversations[A].job;
  };
  const later = async (text: string) => {
    await type(text);
    fireEvent.keyDown(await box(), { key: 'Enter', ctrlKey: true });
  };

  it('waits for the end when asked to: sent now, changed or taken away (D208)', async () => {
    const { calls } = await waits();
    await attach('shade.pdf');
    await card('shade.pdf');
    await later('this shade');
    const list = await screen.findByRole('region', { name: 'Waiting messages' });
    expect(within(list).getByText('this shade')).toBeTruthy();
    expect((await box()).value).toBe('');
    // the button does the same
    await type('and that one');
    fireEvent.click(screen.getByRole('button', { name: 'Send when it is done' }));
    await within(list).findByText('and that one');
    // changed: back in the box, with its file
    const row = (text: string) => within(within(list).getByText(text).closest('li')!);
    fireEvent.click(row('this shade').getByRole('button', { name: 'Change' }));
    await waitFor(async () => expect((await box()).value).toBe('this shade'));
    expect(await card('shade.pdf')).toBeTruthy();
    // now: under the request, as any message sent while it works
    fireEvent.click(row('and that one').getByRole('button', { name: 'Send now' }));
    const live = screen.getByRole('group', { name: 'Paint it' });
    expect(await within(live).findByText('and that one')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Waiting messages' })).toBeNull());
    expect(calls.filter((c) => c.url.endsWith('/steer'))).toHaveLength(0);
    // taken away, and back
    await later('third');
    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Back in the box' }));
    await waitFor(async () => expect((await box()).value).toContain('third'));
  });

  it('goes with what is picked for it, and is followed as the next request (D208)', async () => {
    const { calls, conversations, job, list } = await waits();
    await later('next, the door');
    await screen.findByRole('region', { name: 'Waiting messages' });
    expect(calls.find((c) => c.url.endsWith('/queue'))!.body.request).toMatchObject({
      ...{ cli: 'codex', prompt: 'next, the door', permission: 'edit' },
    });
    // done: the platform starts it by itself, and says so until its job is known
    const [first] = conversations[A].turns;
    conversations[A].turns = [{ ...first, outcome: 'pending' }];
    delete conversations[A].job;
    conversations[A].launching = true;
    job.send({ type: 'done', result: {} });
    await new Promise((r) => setTimeout(r, 300));
    expect((await box()).value).toBe('');
    list().length = 0;
    delete conversations[A].launching;
    conversations[A].turns.push({ ...first, id: 't2', prompt: 'next, the door', outcome: 'working' });
    conversations[A].job = { id: 'j10', turn: 't2' };
    await waitFor(() => expect(FakeSource.at('/api/jobs/j10/events')).toBeTruthy(), { timeout: 3000 });
    expect(await screen.findByRole('group', { name: 'next, the door' })).toBeTruthy();
    expect((await box()).value).toBe('');
  });

  it('is back in the box when the request it waited for was stopped, wherever the person was', async () => {
    const { conversations, job, page } = await waits('queued');
    await attach('shade.pdf');
    await card('shade.pdf');
    await type('this shade');
    fireEvent.keyDown(await box(), { key: 'Enter' });
    expect(await screen.findByText('The AI cannot read it while it works: it waits until it is done.')).toBeTruthy();
    await screen.findByRole('region', { name: 'Waiting messages' });
    expect((await box()).value).toBe('');
    // there and back while it works: it still waits
    await page.go(B);
    await page.go(A);
    await screen.findByRole('region', { name: 'Waiting messages' });
    expect((await box()).value).toBe('');
    stopped(conversations);
    (FakeSource.at('/api/jobs/j9/events') ?? job).send({ type: 'failed', error: 'ai_stopped' });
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
