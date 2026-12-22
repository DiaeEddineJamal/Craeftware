/* The Commit button after Apply (D148): the suggested message, the files, a refusal with git's answer kept
 * on screen beside what was typed, and an Undo that says the commit stays. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newQueryClient, Providers } from '@/App';
import { AppliedCard, type Undo } from './Commit';

MotionGlobalConfig.skipAnimations = true;
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
const plan = {
  problem: null as string | null,
  branch: 'main',
  files: [{ path: 'src/a.ts', kind: 'changed', edited: true }],
  left: [{ path: 'src/b.ts', reason: 'mixed' }],
  message: 'Add a red button',
};
let answers: { get: unknown; post: () => Response };
let sent: any[];
beforeEach(() => {
  localStorage.setItem('fk-platform-locale', 'en');
  sent = [];
  answers = { get: plan, post: () => json({ hash: 'abcdef1234', branch: 'main', files: ['src/a.ts'] }) };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== 'POST') return json(answers.get);
      sent.push(JSON.parse(String(init.body)));
      return answers.post();
    }),
  );
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});
const undo: Undo = { id: 'u', at: '', files: ['src/a.ts', 'src/b.ts'], turns: ['t'] };
const card = (over: Partial<Undo> = {}) => {
  const on = { undo: vi.fn(), committed: vi.fn() };
  render(
    <Providers client={newQueryClient()}>
      <AppliedCard projectId="p" cid="c" undo={{ ...undo, ...over }} onUndo={on.undo} onCommitted={on.committed} />
    </Providers>,
  );
  return on;
};
const open = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Commit' }));
  return (await screen.findByLabelText('Message')) as HTMLTextAreaElement;
};
const submit = () => fireEvent.submit(document.querySelector('form')!);

describe('Commit after Apply', () => {
  it('suggests a message to edit, and commits the files shown', async () => {
    const on = card();
    const box = await open();
    expect(box.value).toBe('Add a red button');
    expect(screen.getByText('Only these files, on the branch main. Nothing is pushed.')).toBeTruthy();
    expect(screen.getByText('Your changes made since stay uncommitted.')).toBeTruthy();
    expect(screen.getByText(/Also holds changes of your own/)).toBeTruthy();
    fireEvent.change(box, { target: { value: 'My words' } });
    submit();
    await waitFor(() => expect(on.committed).toHaveBeenCalled());
    expect(sent).toEqual([{ message: 'My words', files: ['src/a.ts'] }]);
    // the card says so at once: nothing left to commit twice
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Commit' })).toBeNull());
    expect(screen.getByRole('button', { name: 'Undo apply' })).toBeTruthy();
  });

  it('keeps what was typed and shows what a hook said', async () => {
    const on = card();
    answers.post = () => json({ error: 'commit_failed', output: 'lint: a.ts is wrong' }, 409);
    const box = await open();
    fireEvent.change(box, { target: { value: 'My words' } });
    submit();
    expect(await screen.findByText('lint: a.ts is wrong')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Git refused the commit.');
    expect((screen.getByLabelText('Message') as HTMLTextAreaElement).value).toBe('My words');
    expect(on.committed).not.toHaveBeenCalled();
  });

  it('says what to do when the project cannot take a commit', async () => {
    answers.get = { ...plan, problem: 'commit_no_git', branch: null, files: [], left: [] };
    card();
    fireEvent.click(screen.getByRole('button', { name: 'Commit' }));
    expect(await screen.findByText(/Run “git init” in its folder/)).toBeTruthy();
    expect(screen.queryByLabelText('Message')).toBeNull();
  });

  it('asks before undoing what is committed, saying the commit stays', async () => {
    const on = card({ commit: { hash: 'abcdef1234', branch: 'main', files: [] } });
    expect(screen.queryByRole('button', { name: 'Commit' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Undo apply' }));
    expect((await screen.findByRole('alertdialog')).textContent).toContain('The commit abcdef1 stays in the history');
    expect(on.undo).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole('button', { name: 'Undo apply' }).at(-1)!);
    expect(on.undo).toHaveBeenCalled();
  });
});
