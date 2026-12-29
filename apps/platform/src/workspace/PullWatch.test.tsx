/* The switches of a pull request (D191): what turning one on asks and sends, and what was done by itself. */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { A, B, fakeServer, openSinopis } from '@/test/sinopis';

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
const follow = {
  pull: { state: 'open', draft: false, base: 'main' },
  ...{ merge: 'clean', behind: false, blocked: true, review: null, checks: [], partial: false, remarks: [] },
};
const plan = {
  ...{ number: 7, repo: 'Acme/site', private: true, account: 'home', base: 'main', branch: 'sinopis/red', sha: 'abc' },
  ...{ ways: ['squash'], stop: 'blocked', failed: 0, running: 1, review: null, branchGoes: 'ask', unsent: 0 },
  ...{ mine: true, byItself: false },
};
const open = (watch?: object, answer: Parameters<typeof fakeServer>[0] = () => undefined) => {
  const server = fakeServer(
    (c) =>
      answer(c) ??
      (c.url.endsWith('/pull/follow')
        ? follow
        : c.url.endsWith('/pull/land')
          ? plan
          : c.method === 'PUT'
            ? {}
            : undefined),
  );
  const pull = {
    number: 7,
    url: 'https://github.com/x',
    state: 'open',
    fullName: 'Acme/site',
    branch: 'b',
    base: 'main',
  };
  Object.assign(server.conversations[A], { pull: { ...pull, ...(watch ? { watch } : {}) } });
  openSinopis(A);
  const puts = () => server.calls.filter((c) => c.url.endsWith('/pull/watch')).map((c) => c.body);
  return { ...server, puts };
};
const fix = () => screen.findByRole('switch', { name: 'Auto-fix' });
const land = () => screen.findByRole('switch', { name: 'Merge when ready' });

it('turns auto-fix on with the requests in the person’s language, and off again', async () => {
  const { puts, conversations } = open();
  fireEvent.click(await fix());
  await waitFor(() => expect(puts()).toHaveLength(1));
  expect(puts()[0].fix).toEqual({
    checks: 'Fix the failing checks of pull request 7',
    remarks: 'Address the review comments on pull request 7',
  });
  cleanup();
  conversations[A].pull.watch = { fix: true, land: null, log: [] };
  const again = open({ fix: true, land: null, log: [] });
  expect((await fix()).getAttribute('aria-checked')).toBe('true');
  fireEvent.click(await fix());
  await waitFor(() => expect(again.puts()).toEqual([{ fix: false }]));
});

it('merges later only once the window was seen, which says what it can lead to', async () => {
  const { puts } = open();
  fireEvent.click(await land());
  const dialog = await screen.findByRole('dialog');
  expect(await within(dialog).findByText(/this puts it online/)).toBeTruthy();
  // held back by GitHub's rules now: that is what it waits for
  expect(within(dialog).getByText(/Sinopis does it while it is open/)).toBeTruthy();
  expect(puts()).toEqual([]);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Merge when ready' }));
  await waitFor(() =>
    expect(puts()).toEqual([
      {
        land: {
          ...{ way: 'squash', sha: 'abc', base: 'main', repo: 'Acme/site', account: 'home' },
          ...{ branch: true, project: true },
        },
      },
    ]),
  );
});

it('says what is done while the page is open, and nothing of before', async () => {
  const { conversations } = open();
  const news = (at: string) =>
    Object.assign(conversations[B], { pull: { number: 9, state: 'merged' }, watched: { at, did: 'merged' } });
  news('2026-12-25T10:00:00.000Z');
  await fix();
  // the list is read again each time the page is looked at
  const look = () => act(async () => void window.dispatchEvent(new Event('focus')));
  await look();
  expect(screen.queryByText(/Pull request 9/)).toBeNull();
  news(new Date(Date.now() + 1000).toISOString());
  await waitFor(async () => (await look(), expect(screen.getByText(/Pull request 9/)).toBeTruthy()), {
    timeout: 15_000,
  });
}, 20_000);

it('stays while a switch has the AI at work, to be turned off', async () => {
  const { conversations, puts } = open({ fix: true, land: null, log: [] });
  const turn = {
    id: 't1',
    at: '2026-12-25T10:00:00.000Z',
    cli: 'claude',
    prompt: 'Fix the failing checks',
    web: false,
  };
  Object.assign(conversations[A], {
    turns: [{ ...turn, said: [], actions: [], files: [], outcome: 'working' }],
    job: { id: 'j9', turn: 't1' },
  });
  expect(await screen.findByRole('button', { name: 'Stop' })).toBeTruthy();
  fireEvent.click(await fix());
  await waitFor(() => expect(puts()).toEqual([{ fix: false }]));
});

it('lists what was done by itself, and why it stopped', async () => {
  const at = (n: number) => `2026-12-25T10:0${n}:00.000Z`;
  open({
    ...{ fix: false, land: { by: 'github', way: 'squash' } },
    log: [
      { at: at(1), did: 'checks', n: 2 },
      { at: at(2), did: 'sent' },
      { at: at(3), did: 'off', what: 'fix', why: 'tries' },
    ],
  });
  const log = await screen.findByRole('list', { name: 'Done by itself' });
  const said = within(log).getAllByRole('listitem');
  expect(said.map((x) => x.querySelector('span')!.textContent)).toEqual([
    'Auto-fix stopped: several tries were not enough. Please have a look.',
    'The fix was sent to the pull request',
    '2 failing checks were handed to the AI',
  ]);
  expect(screen.getByText(/even with this computer off/)).toBeTruthy();
});
