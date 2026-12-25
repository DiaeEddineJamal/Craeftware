/* The end of a pull request (D185): merged as shown and as chosen, stopped with the reason, cleaned up after; and a
 * conversation started from what is open on GitHub. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newQueryClient, Providers } from '@/App';
import { FakeSource } from '@/test/sinopis';
import { readDraft } from './drafts';
import { FromGitHub } from './FromGitHub';
import { CleanButton, LandButton } from './PullLand';

MotionGlobalConfig.skipAnimations = true;
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
let answers: Record<string, () => Response>;
let sent: { url: string; body: any }[];
beforeEach(() => {
  localStorage.setItem('fk-platform-locale', 'en');
  FakeSource.all = [];
  sent = [];
  answers = {};
  vi.stubGlobal('EventSource', FakeSource);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        sent.push({ url, body: JSON.parse(String(init.body ?? '{}')) });
        return answers.post?.() ?? json({ job: 'j' });
      }
      const key = Object.keys(answers).find((k) => k !== 'post' && url.includes(k));
      return key ? answers[key]!() : json({});
    }),
  );
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});
const show = (ui: React.ReactNode) =>
  render(
    <Providers client={newQueryClient()}>
      <MemoryRouter initialEntries={['/atelier/p']}>{ui}</MemoryRouter>
    </Providers>,
  );
const end = async (result: object) => {
  await waitFor(() => expect(FakeSource.at('/api/jobs/j/events')).toBeTruthy());
  FakeSource.at('/api/jobs/j/events').send({ type: 'done', result });
};
const plan = {
  ...{ number: 7, repo: 'Acme/site', private: true, account: 'home', base: 'main', branch: 'sinopis/red', sha: 'abc' },
  ...{ ways: ['merge', 'squash'], stop: null, failed: 1, running: 0, review: 'changes', branchGoes: 'ask', unsent: 2 },
  mine: true,
};

describe('merging', () => {
  const open = async () => {
    const onDone = vi.fn();
    show(<LandButton url="/pull" pull={{ number: 7, base: 'main' }} onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Merge' }));
    return { onDone, dialog: within(await screen.findByRole('dialog')) };
  };
  it('says what is still open about it, then merges what was shown', async () => {
    answers['/land'] = () => json(plan);
    const { onDone, dialog } = await open();
    expect(await dialog.findByText('2 files changed here are not in it yet')).toBeTruthy();
    expect(dialog.getByText('1 check fails')).toBeTruthy();
    expect(dialog.getByText('A reviewer asked for changes')).toBeTruthy();
    expect(dialog.getByText('On GitHub, in Acme/site, as home.')).toBeTruthy();
    expect(sent).toEqual([]);
    fireEvent.click(dialog.getByRole('button', { name: 'Merge' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      url: '/pull/land',
      body: {
        ...{ way: 'merge', sha: 'abc', base: 'main', repo: 'Acme/site', account: 'home' },
        ...{ branch: true, project: true },
      },
    });
    const project = { state: 'changed', ahead: 0, behind: 1, files: ['a.ts'] };
    const asked = { branch: true, project: true };
    await end({ base: 'main', cleaned: { left: 'there', branch: 'sinopis/red', base: 'main', project, asked } });
    expect(await screen.findByText('Pull request 7 is merged into main')).toBeTruthy();
    expect(screen.getByText(/you changed files that main changes too \(a\.ts\)/)).toBeTruthy();
    // both, not the first alone
    expect(screen.getByText(/GitHub refused to delete the branch sinopis\/red/)).toBeTruthy();
    expect(onDone).toHaveBeenCalled();
  });
  it.each([
    ['blocked', /The rules for main ask for more first/],
    ['draft', /mark it ready for review first/],
  ])('offers no merge of one that is %s', async (stop, words) => {
    answers['/land'] = () => json({ ...plan, stop });
    const { dialog } = await open();
    expect(await dialog.findByText(words)).toBeTruthy();
    expect(dialog.queryByRole('button', { name: 'Merge' })).toBeNull();
  });
  it('keeps the window with the reason when GitHub refuses', async () => {
    answers['/land'] = () => json({ ...plan, branchGoes: 'itself', mine: false });
    const { dialog } = await open();
    expect(await dialog.findByText('GitHub deletes its branch by itself.')).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: 'Merge' }));
    await waitFor(() => expect(sent[0]?.body).toMatchObject({ branch: false }));
    await waitFor(() => expect(FakeSource.at('/api/jobs/j/events')).toBeTruthy());
    FakeSource.at('/api/jobs/j/events').send({ type: 'line', text: 'Merge queue required' });
    FakeSource.at('/api/jobs/j/events').send({ type: 'failed', error: 'land_refused' });
    expect(await dialog.findByText('GitHub refused. This is what it said.')).toBeTruthy();
    expect(dialog.getByText('Merge queue required')).toBeTruthy();
    // read again, not taken from a moment ago
    const read = () =>
      vi.mocked(fetch).mock.calls.filter(([u, i]) => String(u).endsWith('/land') && i?.method !== 'POST').length;
    await waitFor(() => expect(read()).toBe(2));
  });
});

describe('cleaning up', () => {
  it('offers what can be done, someone else’s branch not ticked, and says why the rest stays', async () => {
    answers['/clean'] = () =>
      json({
        ...{ repo: 'Acme/site', branch: 'theirs', base: 'main', left: 'there', mine: false },
        project: { state: 'moved', ahead: 1, behind: 3 },
      });
    show(<CleanButton url="/pull" onDone={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Clean up' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(await dialog.findByText(/1 commit of your project, whose content GitHub already has/)).toBeTruthy();
    const branch = dialog.getByRole('checkbox', { name: 'Delete the branch theirs on GitHub' });
    expect(branch.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(dialog.getByRole('button', { name: 'Clean up' }));
    await waitFor(() => expect(sent[0]?.body).toEqual({ branch: false, project: true }));
  });
});

describe('starting from GitHub', () => {
  const Where = () => <output data-testid="at">{useLocation().pathname}</output>;
  const item = {
    ...{ kind: 'issue', number: 12, title: 'The menu is cut', url: 'https://github.com/A/b/issues/12', author: 'zed' },
    ...{ updatedAt: '2026-12-24T10:00:00Z', labels: ['bug'], comments: 0, draft: false, fork: false, cid: null },
  };
  it('is offered only for a project on GitHub', async () => {
    answers['/github'] = () => json({ repo: null });
    show(<FromGitHub projectId="p" />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: /Start from/ })).toBeNull();
  });
  it('opens a conversation with the issue attached and a message to edit, sent by nobody yet', async () => {
    answers['/github/open'] = () => json({ items: [item, { ...item, number: 13, title: 'From afar', fork: true }] });
    answers['/github'] = () => json({ repo: 'A/b' });
    answers.post = () => json({ id: 'abc', file: { upload: 'u-1', name: 'issue-12.txt', size: 9 } });
    show(
      <>
        <FromGitHub projectId="p" />
        <Where />
      </>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Start from an issue or a pull request' }));
    const dialog = within(await screen.findByRole('dialog'));
    const row = await dialog.findByRole('button', { name: /The menu is cut/ });
    expect(dialog.getByRole<HTMLButtonElement>('button', { name: /From afar/ }).disabled).toBe(true);
    fireEvent.click(row);
    await waitFor(() => expect(screen.getByTestId('at').textContent).toBe('/atelier/p/abc'));
    expect(sent).toEqual([{ url: '/api/projects/p/github/start', body: { kind: 'issue', number: 12 } }]);
    expect(readDraft('p:abc')).toMatchObject({
      text: 'Solve issue 12, attached to this message.',
      items: [{ name: 'issue-12.txt', upload: 'u-1' }],
    });
  });
});
