/* The pull request window (D179): where it goes and as whom before anything is sent, words to edit, what is left
 * out, a refusal with what was typed kept, and adding to the one that is open. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newQueryClient, Providers } from '@/App';
import { FakeSource } from '@/test/sinopis';
import { PullCard, type HandOff } from './PullFollow';
import { PullButton, type Pull } from './PullRequest';

MotionGlobalConfig.skipAnimations = true;
const plan = {
  ...{ repo: 'Acme/site', private: false, account: 'home', base: 'main', bases: ['main', 'next'], ahead: 2 },
  ...{ branch: 'sinopis/red-button', update: null as null | { number: number; url: string } },
  files: [{ path: 'src/a.ts', kind: 'changed' }],
  left: [{ path: 'src/b.ts', reason: 'mixed' }],
  ...{ title: 'Add a red button', body: '- a red button', print: 'mark' },
};
let answer: () => Response;
let sent: { url: string; body: any }[];
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
beforeEach(() => {
  localStorage.setItem('fk-platform-locale', 'en');
  FakeSource.all = [];
  sent = [];
  answer = () => json(plan);
  vi.stubGlobal('EventSource', FakeSource);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init?.body ?? '{}')) });
      return url.endsWith('/plan') ? answer() : json({ job: 'j1' });
    }),
  );
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});
const pull: Pull = {
  ...{ number: 7, url: 'https://github.com/Acme/site/pull/7', state: 'open' as const },
  ...{ fullName: 'Acme/site', branch: 'sinopis/red-button', base: 'main' },
};
async function open(p?: Pull) {
  const onDone = vi.fn();
  render(
    <Providers client={newQueryClient()}>
      <PullButton projectId="p" cid="c" files={['src/a.ts', 'src/b.ts']} pull={p} onDone={onDone} />
    </Providers>,
  );
  fireEvent.click(screen.getByRole('button', { name: p ? 'Update pull request' : 'Create pull request' }));
  return { onDone, dialog: within(await screen.findByRole('dialog')) };
}
const requests = () => sent.filter((s) => !s.url.endsWith('/plan'));

describe('the pull request window', () => {
  it('says where it goes and as whom, sends nothing before the click, then exactly what was shown', async () => {
    const { onDone, dialog } = await open();
    expect(await dialog.findByText(/To Acme\/site, a public repository, as home: anyone/)).toBeTruthy();
    expect(dialog.getByText(/^Does not fit GitHub’s version/)).toBeTruthy();
    expect(dialog.getByText(/Your branch has 2 commit/)).toBeTruthy();
    expect(requests()).toEqual([]);
    fireEvent.change(dialog.getByLabelText('Title'), { target: { value: 'My title' } });
    fireEvent.click(dialog.getByRole('checkbox', { name: 'Draft' }));
    fireEvent.submit(document.querySelector('form')!);
    await waitFor(() => expect(requests()).toHaveLength(1));
    expect(requests()[0]!.body).toEqual({
      ...{ title: 'My title', body: '- a red button', draft: true, files: ['src/a.ts', 'src/b.ts'] },
      shown: { base: 'main', print: 'mark' },
    });
    await waitFor(() => expect(FakeSource.at('/api/jobs/j1/events')).toBeTruthy());
    FakeSource.at('/api/jobs/j1/events').send({ type: 'line', text: 'step push sinopis/red-button' });
    expect(await dialog.findByText(/Pushing to GitHub….*You can close this window/)).toBeTruthy();
    FakeSource.at('/api/jobs/j1/events').send({ type: 'done', result: { number: 7, url: pull.url } });
    expect(await screen.findByText('Pull request 7 opened')).toBeTruthy();
    expect(onDone).toHaveBeenCalled();
  });

  it('keeps the words and shows what git said when it is refused', async () => {
    const { onDone, dialog } = await open();
    fireEvent.change(await dialog.findByLabelText('Title'), { target: { value: 'Kept' } });
    fireEvent.submit(document.querySelector('form')!);
    await waitFor(() => expect(FakeSource.at('/api/jobs/j1/events')).toBeTruthy());
    const job = FakeSource.at('/api/jobs/j1/events');
    job.send({ type: 'line', text: 'step push x' });
    job.send({ type: 'line', text: 'tests failed' });
    job.send({ type: 'failed', error: 'pr_push_failed' });
    expect((await dialog.findByRole('alert')).textContent).toContain('The push was refused:');
    expect(dialog.getByLabelText('What git answered').textContent).toBe('tests failed');
    expect((dialog.getByLabelText('Title') as HTMLInputElement).value).toBe('Kept');
    expect(onDone).not.toHaveBeenCalled();
  });

  it('adds to the one that is open, with a message only', async () => {
    answer = () => json({ ...plan, update: { number: 7, url: pull.url }, bases: ['main'] });
    const { dialog } = await open(pull);
    expect(await dialog.findByText('Add to pull request 7')).toBeTruthy();
    expect(dialog.getByLabelText('Message')).toBeTruthy();
    expect(dialog.queryByLabelText('Description')).toBeNull();
    expect(dialog.queryByRole('checkbox')).toBeNull();
  });

  it('leads to one whose answer was lost, once found again, with nothing more to send', async () => {
    answer = () => json({ ...plan, update: { number: 7, url: pull.url }, files: [], left: [] });
    const { dialog, onDone } = await open();
    expect((await dialog.findByRole('link', { name: 'View on GitHub' })).getAttribute('href')).toBe(pull.url);
    expect(onDone).toHaveBeenCalled();
  });

  it('says what to do when there can be none', async () => {
    answer = () => json({ error: 'pr_signed_out' }, 409);
    const { dialog } = await open();
    expect(await dialog.findByText(/You are not signed in to GitHub/)).toBeTruthy();
    expect(dialog.queryByRole('button', { name: 'Create pull request' })).toBeNull();
  });
});

describe('a push under way', () => {
  const start = async () => {
    const o = await open();
    await o.dialog.findByLabelText('Title');
    fireEvent.submit(document.querySelector('form')!);
    await waitFor(() => expect(FakeSource.at('/api/jobs/j1/events')).toBeTruthy());
    return { ...o, job: FakeSource.at('/api/jobs/j1/events') };
  };
  it('goes on when the window closes, is there when it opens again, and says when it failed', async () => {
    const { dialog, job, onDone } = await start();
    job.send({ type: 'line', text: 'step push x' });
    expect(dialog.queryByRole('button', { name: 'Cancel' })).toBeNull();
    // the cross and the button
    fireEvent.click(dialog.getAllByRole('button', { name: 'Close' }).at(-1)!);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Create pull request' }));
    expect(await within(await screen.findByRole('dialog')).findByText(/Pushing to GitHub…/)).toBeTruthy();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    job.send({ type: 'failed', error: 'pr_moved' });
    expect(await screen.findByText('The branch changed on GitHub in the meantime. Try again.')).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
  });
});

it('a destination with nothing to take leaves the way back, and the words typed', async () => {
  const { dialog } = await open();
  fireEvent.change(await dialog.findByLabelText('Title'), { target: { value: 'Kept' } });
  answer = () => json({ ...plan, base: 'next', files: [] });
  fireEvent.click(dialog.getByRole('button', { name: 'Destination branch' }));
  fireEvent.click(await screen.findByRole('option', { name: 'next' }));
  expect(await dialog.findByText('There is nothing new to send.')).toBeTruthy();
  answer = () => json(plan);
  fireEvent.click(dialog.getByRole('button', { name: 'Destination branch' }));
  fireEvent.click(await screen.findByRole('option', { name: 'main' }));
  expect(((await dialog.findByLabelText('Title')) as HTMLInputElement).value).toBe('Kept');
});

describe('the card', () => {
  const remark = (key: string, more: object = {}) => ({
    ...{ key, path: 'src/a.ts', line: 4, outdated: false, url: 'https://github.com/x', known: true, given: false },
    said: [{ author: key, text: `${key} says` }],
    ...more,
  });
  const follow = (over: object = {}) => ({
    ...{
      pull: { state: 'open', draft: false, base: 'main' },
      merge: 'clean',
      behind: false,
      review: null,
      checks: [],
      partial: false,
      remarks: [],
    },
    ...over,
  });
  const card = async (f: object, p: Pull = pull, moved = false) => {
    const asked: { url: string; body: any }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST') asked.push({ url, body: JSON.parse(String(init.body ?? '{}')) });
        if (url.endsWith('/follow')) return json(f);
        if (url.endsWith('/hand')) return json({ note: 'from GitHub', files: [{ name: 'x.txt', text: 'log' }] });
        if (url.endsWith('/merge') && moved)
          return new Response(JSON.stringify({ error: 'pr_merge_moved' }), { status: 409 });
        if (url.endsWith('/merge') && init?.method !== 'POST')
          return json({
            files: [{ path: 'a.txt', diff: '--- a/a.txt\n+++ b/a.txt\n@@ -1 +1,2 @@\n ours\n+theirs\n' }],
            print: 'mark',
          });
        if (url.endsWith('/land') && init?.method !== 'POST')
          return json({
            ...{ number: 7, repo: 'Acme/site', account: 'home', base: 'main', branch: 'sinopis/red', sha: 'abc' },
            ...{ ways: ['merge'], stop: null, failed: 0, running: 0, review: null, branchGoes: 'ask', mine: true },
          });
        return json({ job: 'j2' });
      }),
    );
    // as the page does: what is handed over is read once the request may leave
    const ask = vi.fn(async (_text: string, more: (() => Promise<HandOff>) | 'merge') => {
      if (more !== 'merge') expect((await more()).note).toBe('from GitHub');
    });
    const on = { ask, changed: vi.fn() };
    const client = newQueryClient();
    const drawn = (now: Pull) => (
      <Providers client={client}>
        <PullCard projectId="p" cid="c" pull={now} onAsk={on.ask} onChanged={on.changed} />
      </Providers>
    );
    const { rerender } = render(drawn(p));
    return { ...on, asked, becomes: (now: Pull) => rerender(drawn(now)) };
  };

  it('keeps the merge window until its cleaning is done, though it is merged by then (D187)', async () => {
    const { becomes } = await card(follow());
    fireEvent.click(await screen.findByRole('button', { name: 'Merge' }));
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.click(await dialog.findByRole('button', { name: 'Merge' }));
    await waitFor(() => expect(FakeSource.at('/api/jobs/j2/events')).toBeTruthy());
    becomes({ ...pull, state: 'merged' });
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.queryByText('Clean up')).toBeNull();
  });

  it('offers nothing to hand over when no comment is ticked (D187)', async () => {
    await card(follow({ remarks: [remark('bot', { known: false })] }));
    expect(await screen.findByText('1 comment')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Address/ })).toBeNull();
  });

  it('leads to it, and says when GitHub closed it', async () => {
    const { changed } = await card(follow({ pull: { state: 'merged', draft: false } }));
    expect(screen.getByRole('link', { name: 'View on GitHub' }).getAttribute('href')).toBe(pull.url);
    await waitFor(() => expect(changed).toHaveBeenCalled());
  });

  it('hands the failing checks to the AI, with what GitHub said of them', async () => {
    const check = (name: string, state: string) => ({ id: name, name, state, url: null });
    const { ask, asked } = await card(
      follow({ checks: [check('test', 'failed'), check('build', 'passed'), check('e2e', 'running')] }),
    );
    expect(await screen.findByText('1 check failed · 1 running · 1 passed')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Fix it' }));
    await waitFor(() =>
      expect(ask).toHaveBeenCalledWith('Fix the failing checks of pull request 7', expect.any(Function)),
    );
    await waitFor(() => expect(asked[0]?.body).toEqual({ what: 'checks', ids: ['test'] }));
  });

  it('ticks the comments of the repository’s people that are new, and hands over those ticked', async () => {
    const list = [remark('ana'), remark('eve', { known: false }), remark('leo', { given: true })];
    const { ask, asked } = await card(follow({ remarks: list }));
    const box = async (n: string) => screen.findByRole('checkbox', { name: `Hand ${n}’s comment to the AI` });
    expect((await box('ana')).getAttribute('aria-checked')).toBe('true');
    expect((await box('eve')).getAttribute('aria-checked')).toBe('false');
    expect((await box('leo')).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText(/not a member of the repository/)).toBeTruthy();
    fireEvent.click(await box('leo'));
    fireEvent.click(screen.getByRole('button', { name: 'Address 2 comments' }));
    await waitFor(() => expect(ask).toHaveBeenCalled());
    await waitFor(() =>
      expect(asked.map((a) => a.body)).toEqual([{ what: 'remarks', ids: ['ana', 'leo'] }, { ids: ['ana', 'leo'] }]),
    );
  });

  it('asks the AI to solve a clash, then shows its answer before anything is sent', async () => {
    const { ask } = await card(follow({ merge: 'conflict' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Solve it' }));
    await waitFor(() => expect(ask).toHaveBeenCalledWith('Solve the clashes of pull request 7 with main', 'merge'));
    cleanup();
    const { asked, changed } = await card(follow({ merge: 'conflict' }), {
      ...pull,
      solved: { done: true, files: ['a.txt'] },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'See the result' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(await dialog.findByText('theirs')).toBeTruthy();
    expect(asked).toEqual([]);
    fireEvent.click(dialog.getByRole('button', { name: 'Send to the pull request' }));
    await waitFor(() => expect(asked[0]?.body).toEqual({ print: 'mark' }));
    await waitFor(() => expect(FakeSource.at('/api/jobs/j2/events')).toBeTruthy());
    FakeSource.at('/api/jobs/j2/events').send({ type: 'done', result: {} });
    expect(await screen.findByText('main is in pull request 7')).toBeTruthy();
    expect(changed).toHaveBeenCalled();
  });

  it('offers to solve it again when a branch moved since, or nothing once it is settled elsewhere', async () => {
    const solved = { ...pull, base: 'v-#42', solved: { done: true, files: ['a.txt'] } };
    const { ask } = await card(follow({ merge: 'conflict' }), solved, true);
    expect(await screen.findByText('The clash with v-#42 is settled in 1 file.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'See the result' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Solve it again' }));
    await waitFor(() => expect(ask).toHaveBeenCalledWith(expect.any(String), 'merge'));
    cleanup();
    await card(follow({ remarks: [remark('ana')] }), solved);
    await screen.findByText('1 comment');
    expect(screen.queryByText(/The clash with/)).toBeNull();
  });

  it('does not say all is well when there are checks it did not read, and lets a long comment be read whole', async () => {
    const check = { id: 'a', name: 'a', state: 'passed', url: null };
    const long = { said: [{ author: 'ana', text: 'word '.repeat(100) }] };
    await card(follow({ checks: [check], partial: true, remarks: [remark('ana', long)] }));
    expect(await screen.findByText('1 passed · more on GitHub')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Read it all' }));
    expect(screen.queryByRole('button', { name: 'Read it all' })).toBeNull();
  });

  it('can be read again when it was closed: someone may have opened it anew', async () => {
    const { changed } = await card(follow(), { ...pull, state: 'closed' });
    expect(screen.getByRole('button', { name: 'Read GitHub again' })).toBeTruthy();
    await waitFor(() => expect(changed).toHaveBeenCalled());
  });
});
