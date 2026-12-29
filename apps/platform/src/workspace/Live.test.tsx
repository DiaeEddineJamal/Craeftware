/* The reply as it is written (D149): in the reply's place, as Markdown, and the finished text takes over
 * without a second copy. */
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type * as ReplyModule from '@craeftware/ui/agents/reply-markdown';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { A, B, box, FakeSource, fakeServer, openSinopis } from '@/test/sinopis';
import { asksPicture, shownLive } from './Thread';

const drawn = new Map<string, number>();
vi.mock('@craeftware/ui/agents/reply-markdown', async (real) => {
  const m = await real<typeof ReplyModule>();
  return {
    ...m,
    ReplyMarkdown: (p: Parameters<typeof m.ReplyMarkdown>[0]) => {
      drawn.set(p.text, (drawn.get(p.text) ?? 0) + 1);
      return <m.ReplyMarkdown {...p} />;
    },
  };
});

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

describe('a turn at work (D205)', () => {
  const turn = (more: object) => ({
    ...{ id: 't1', at: '', cli: 'claude', prompt: 'Paint', web: true },
    ...{ said: [], actions: [], files: [], outcome: 'working' },
    ...more,
  });
  const atWork = async (turns: object[]) => {
    const server = fakeServer();
    server.conversations[A].turns = turns;
    server.conversations[A].job = { id: 'j9', turn: 't1' };
    const page = openSinopis(A);
    await waitFor(() => expect(FakeSource.at('/api/jobs/j9/events')).toBeTruthy());
    return { ...server, page, job: () => FakeSource.at('/api/jobs/j9/events') };
  };
  const streams = () => FakeSource.all.filter((s) => s.url.includes('/jobs/j9/') && !s.closed);

  it('is followed by one connection, however often it is opened again', async () => {
    const { page, job } = await atWork([turn({})]);
    for (let i = 0; i < 3; i++) {
      await page.go(B);
      expect(streams()).toHaveLength(0);
      await page.go(A);
      await waitFor(() => expect(streams()).toHaveLength(1));
    }
    job().send({ type: 'line', text: 'Still here.' });
    expect(await screen.findByText('Still here.')).toBeTruthy();
  });

  it('says each thing once after a cut, and ends when the platform no longer knows it', async () => {
    const { job, conversations } = await atWork([turn({})]);
    job().send({ type: 'line', text: 'Once.' });
    act(() => job().onopen!());
    job().send({ type: 'line', text: 'Once.' });
    expect(screen.getAllByText('Once.')).toHaveLength(1);
    const source = job();
    act(() => source.onerror!());
    expect(source.closed).toBe(false);
    conversations[A].turns = [turn({ outcome: 'stopped' })];
    delete conversations[A].job;
    source.readyState = 2;
    act(() => source.onerror!());
    expect(await screen.findByText(/The connection was lost: Cræftware started again/)).toBeTruthy();
    expect(source.closed).toBe(true);
  });

  it('counts from when it was asked, not from when it is opened', async () => {
    await atWork([turn({ at: new Date(Date.now() - 125_000).toISOString() })]);
    expect(await screen.findByText(/2m \d+s/)).toBeTruthy();
  });

  it('does not draw the answers above again at each word, nor while typing', async () => {
    const done = (id: string) => turn({ id, prompt: id, said: [`Answer ${id}`], outcome: 'pending' });
    const { job } = await atWork([done('a1'), done('a2'), turn({})]);
    await act(async () => {});
    const counts = () => [drawn.get('Answer a1'), drawn.get('Answer a2')];
    const before = counts();
    expect(before[0]).toBeGreaterThan(0);
    for (let i = 0; i < 10; i++) job().send({ type: 'live', text: `w${i} `, at: i * 3 });
    fireEvent.change(await box(), { target: { value: 'typing', selectionStart: 6 } });
    expect(counts()).toEqual(before);
    expect(drawn.get('w0 w1 w2 w3 w4 w5 w6 w7 w8 w9')).toBeGreaterThan(0);
  });

  it('says that its service does not answer, until its next word (D207)', async () => {
    const { job } = await atWork([turn({})]);
    job().send({ type: 'line', text: 'retry {"n":2,"of":10,"busy":true}' });
    expect(await screen.findByText('The AI’s servers are busy. Try 2 of 10')).toBeTruthy();
    // its first thought, which has no words yet
    job().send({ type: 'line', text: 'retry {}' });
    await waitFor(() => expect(screen.queryByText(/servers are busy/)).toBeNull());
  });

  it('marks a sentence’s source by its page’s title, and lists what was refused (D207)', async () => {
    const said = [
      'It breathes. [see](https://www.a.org/lime) As [this shows](https://a.org/lime), and [that](https://d.org/x). Get it here: [the guide](https://a.org/lime)\n\nIt rained. [The office](https://a.org/lime) says so.',
    ];
    await atWork([
      turn({
        ...{ id: 'a1', prompt: 'a1', said, outcome: 'pending' },
        sources: [{ url: 'https://a.org/lime/?utm_source=x', title: 'Lime, explained' }],
        denied: [{ tool: 'Edit', what: 'x.txt', why: 'Not yours.' }],
      }),
      turn({}),
    ]);
    const links = await screen.findAllByRole('link', { name: /Lime, explained|this shows|that|the guide|The office/ });
    // after the full stop, a mark; in a sentence, or to a page nobody opened, a link as it was written
    expect(links.map((x) => [x.textContent, x.title])).toEqual(
      expect.arrayContaining([
        ['Lime, explained', 'a.org'],
        ['this shows', ''],
        ['that', ''],
        // where to go, or who says it: words of the sentence
        ['the guide', ''],
        ['The office', ''],
      ]),
    );
    expect(screen.getByText('Refused actions (1)')).toBeTruthy();
    expect(screen.getByText('Not yours.')).toBeTruthy();
  });

  it('says in the person’s language that the other AI takes over', async () => {
    localStorage.setItem('fk-platform-locale', 'fr');
    const { job } = await atWork([turn({})]);
    job().send({ type: 'line', text: 'handover codex' });
    expect(await screen.findByText('Au tour de Codex CLI.')).toBeTruthy();
    expect(screen.queryByText(/handover/)).toBeNull();
  });
});

it('shows a picture being made only when one is asked for (D205)', () => {
  const yes = [
    ...['Generate an image of a desert', 'Please draw me a small logo', 'Create a new banner for the home page'],
    ...['Dessine un logo pour Acme', 'Crée trois icônes', 'Fais-moi une affiche', 'ارسم صورة لقطة', 'صمم لي شعارا'],
  ];
  const no = [
    ...['Make the logo bigger', 'the logos are blurry', 'Fix the svg', 'A logo is missing in the footer'],
    ...['Make the header a bit smaller than the logo', 'Create a page with an image', 'Crée une page avec un logo'],
    ...['Aligne les icônes du menu', 'أصلح الشعار'],
  ];
  expect(yes.filter((x) => !asksPicture(x, 'codex'))).toEqual([]);
  expect(no.filter((x) => asksPicture(x, 'codex'))).toEqual([]);
  // Claude makes none by itself
  expect(asksPicture(yes[0]!, 'claude')).toBe(false);
  expect(asksPicture(`@Codex ${yes[0]}`, 'claude')).toBe(true);
});
