/* The pull request window (D179): where it goes and as whom before anything is sent, words to edit, what is left
 * out, a refusal with what was typed kept, and adding to the one that is open. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newQueryClient, Providers } from '@/App';
import { FakeSource } from '@/test/sinopis';
import { PullButton, PullCard, type Pull } from './PullRequest';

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

it('the card leads to it', () => {
  localStorage.setItem('fk-platform-locale', 'en');
  render(
    <Providers client={newQueryClient()}>
      <PullCard pull={pull} />
    </Providers>,
  );
  expect(screen.getByRole('link', { name: 'View on GitHub' }).getAttribute('href')).toBe(pull.url);
});
