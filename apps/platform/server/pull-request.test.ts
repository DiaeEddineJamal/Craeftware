/*
 * A conversation's pull request (DECISIONS.md D179), against a pretend GitHub: a bare repository on this
 * computer behind GitHub's address (git's insteadOf), and test/fake-cli/gh.mjs for its API.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGithub, parseRemote, without } from './github.js';
import {
  branchName,
  pullPlan,
  pullRequest,
  type PrPlan,
  type PrRequest,
  type SavedPull,
  type Step,
} from './pull-request.js';

vi.setConfig({ testTimeout: 60_000 });
const FAKE = fileURLToPath(new URL('../test/fake-cli/gh.mjs', import.meta.url));

let dir: string;
let root: string;
let hub: string;
let state: string;
const at = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).replace(/\n$/, '');
const git = (...args: string[]) => at(root, ...args);
const onHub = (...args: string[]) => at(hub, ...args);
const file = (name: string, text: string) => fs.writeFileSync(path.join(root, name), text);
const text = (over: Record<number, string> = {}) =>
  ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'].map((l, i) => over[i] ?? l).join('\n') +
  '\n';
const github = () => createGithub([process.execPath, FAKE, state]);
const world = (change: object = {}) => {
  const now = { ...(fs.existsSync(state) ? JSON.parse(fs.readFileSync(state, 'utf8')) : {}), ...change };
  fs.writeFileSync(state, JSON.stringify(now));
  return now;
};
/** Everything of the person's that a pull request must leave alone. */
const theirs = () => [
  git('rev-parse', 'HEAD'),
  git('symbolic-ref', 'HEAD'),
  git('status', '--porcelain'),
  git('diff'),
  git('diff', '--cached'),
  git('for-each-ref', 'refs/heads'),
];

const change = (p: string, ...steps: [string | null, string][]) => ({
  path: p,
  steps: steps.map(([b, a]): Step => ({ before: b === null ? null : Buffer.from(b), after: Buffer.from(a) })),
});
const request = (
  files: ReturnType<typeof change>[],
  more: Partial<PrRequest> & { run?: string | null } = {},
): PrRequest => ({
  cid: 'c00000000001',
  title: 'Add a contact page',
  saved: null,
  work: { files, skipped: [], run: more.run ?? 'r1', changed: files.map((f) => f.path) },
  ...(more.saved ? { saved: more.saved } : {}),
});
const agreed = (p: PrPlan) => ({
  ...{ repo: p.repo, account: p.account, base: p.base, update: p.update },
  files: p.files.map((f) => f.path),
});
async function open(req: PrRequest, more: { base?: string; draft?: boolean } = {}): Promise<SavedPull> {
  const plan = await pullPlan(github(), root, req, more.base);
  const words = { title: 'My title', body: 'My words', draft: more.draft ?? false };
  return pullRequest(github(), root, req, { ...words, shown: agreed(plan) }, () => {});
}
const code = (p: Promise<unknown>) =>
  p.then(
    () => 'done',
    (e) => e.code as string,
  );

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frescokit-pr-test-'));
  root = path.join(dir, 'site');
  hub = path.join(dir, 'hub', 'Acme', 'site.git');
  state = path.join(dir, 'gh.json');
  fs.mkdirSync(root);
  fs.mkdirSync(hub, { recursive: true });
  onHub('init', '--quiet', '--bare', '-b', 'main');
  git('init', '--quiet', '-b', 'main');
  for (const [k, v] of [
    ['user.name', 'Test'],
    ['user.email', 'test@example.test'],
    ['core.autocrlf', 'false'],
    ['commit.gpgsign', 'false'],
    [`url.${path.join(dir, 'hub').replace(/\\/g, '/')}/.insteadOf`, 'https://github.com/'],
  ])
    git('config', k!, v!);
  file('a.txt', text());
  file('b.txt', text());
  git('add', '-A');
  git('commit', '-qm', 'start');
  git('remote', 'add', 'origin', 'git@github.com:Acme/site.git');
  at(root, 'push', '-q', 'https://github.com/Acme/site.git', 'main');
  world({
    repo: 'Acme/site',
    pulls: [],
    accounts: { work: { active: true, sees: false }, home: { sees: true, push: true } },
  });
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

describe('opening a pull request', () => {
  it('puts the change on GitHub’s version in a branch of its own, and touches nothing of the person’s', async () => {
    // local work GitHub does not have: a commit, staged and unstaged changes, a file of theirs
    file('b.txt', text({ 0: 'MINE' }));
    git('commit', '-qam', 'local only');
    file('b.txt', text({ 0: 'MINE', 8: 'STAGED' }));
    git('add', 'b.txt');
    file('mine.txt', 'x\n');
    const before = theirs();
    const req = request([change('a.txt', [text(), text({ 4: 'FIVE' })]), change('new/page.txt', [null, 'hello\n'])]);
    const plan = await pullPlan(github(), root, req);
    expect(plan).toMatchObject({
      ...{ repo: 'Acme/site', private: true, account: 'home', base: 'main', bases: ['main'], update: null, ahead: 1 },
      ...{ branch: 'sinopis/add-a-contact-page', left: [] },
      files: [
        { path: 'a.txt', kind: 'changed' },
        { path: 'new/page.txt', kind: 'added' },
      ],
    });
    // the plan sent nothing
    expect(onHub('for-each-ref', '--format=%(refname:short)')).toBe('main');
    const pull = await open(req);
    expect(pull).toMatchObject({ number: 7, state: 'open', branch: 'sinopis/add-a-contact-page', base: 'main' });
    expect(theirs()).toEqual(before);
    expect(onHub('log', '--format=%s', `main..${pull.branch}`)).toBe('My title');
    expect(onHub('log', '-1', '--format=%an %b', pull.branch)).toBe('Test My words\n');
    expect(onHub('diff', '--name-status', 'main', pull.branch)).toBe('M\ta.txt\nA\tnew/page.txt');
    expect(onHub('show', `${pull.branch}:a.txt`)).toBe(text({ 4: 'FIVE' }).trimEnd());
    expect(world().pulls[0]).toMatchObject({ title: 'My title', body: 'My words', draft: false, by: 'home' });
    // no token in the repository's settings, and none in what is kept
    expect(git('config', '--list')).not.toContain('token-of');
    expect(JSON.stringify(pull)).not.toContain('token-of');
  });

  it('brings the change onto what others put on GitHub since, and leaves out by name what clashes', async () => {
    const other = path.join(dir, 'other');
    at(dir, 'clone', '-q', hub, other);
    fs.writeFileSync(path.join(other, 'a.txt'), text({ 8: 'THEIRS' }));
    fs.writeFileSync(path.join(other, 'b.txt'), text({ 1: 'THEIRS' }));
    at(other, '-c', 'user.name=O', '-c', 'user.email=o@o.test', 'commit', '-qam', 'theirs');
    at(other, 'push', '-q');
    const req = request([
      change('a.txt', [text(), text({ 0: 'AI' })]),
      change('b.txt', [text(), text({ 1: 'AI' })]),
      change('gone.txt', ['was\n', 'is\n']),
    ]);
    req.work.skipped = ['old.txt'];
    const plan = await pullPlan(github(), root, req);
    expect(plan.files).toEqual([{ path: 'a.txt', kind: 'changed' }]);
    expect(plan.left).toEqual([
      { path: 'b.txt', reason: 'mixed' },
      { path: 'gone.txt', reason: 'missing' },
      { path: 'old.txt', reason: 'deleted' },
    ]);
    const pull = await open(req);
    expect(onHub('show', `${pull.branch}:a.txt`)).toBe(text({ 0: 'AI', 8: 'THEIRS' }).trimEnd());
  });

  it('takes a branch name of its own, the base picked, and a draft', async () => {
    git('branch', 'next');
    git('push', '-q', 'https://github.com/Acme/site.git', 'next', 'main:refs/heads/sinopis/add-a-contact-page');
    const pull = await open(request([change('n.txt', [null, 'n\n'])]), { base: 'next', draft: true });
    expect(pull).toMatchObject({ branch: 'sinopis/add-a-contact-page-2', base: 'next', draft: true });
    expect(await code(pullPlan(github(), root, request([change('n.txt', [null, 'n\n'])]), 'nope'))).toBe('pr_no_base');
    expect(await code(pullPlan(github(), root, request([change('n.txt', [null, 'n\n'])]), '--upload-pack=x'))).toBe(
      'pr_no_base',
    );
    // on a branch GitHub does not have, the repository's own is the base
    git('switch', '-qc', 'local');
    expect(await pullPlan(github(), root, request([change('n.txt', [null, 'n\n'])]))).toMatchObject({
      ...{ base: 'main', bases: ['main'] },
    });
  });

  it('keeps Windows line endings out, and works from a folder inside the repository', async () => {
    git('config', 'core.autocrlf', 'true');
    fs.mkdirSync(path.join(root, 'app'));
    file('app/c.txt', text());
    git('add', '-A');
    git('commit', '-qm', 'c');
    git('push', '-q', 'https://github.com/Acme/site.git', 'main');
    const crlf = (s: string) => s.replace(/\n/g, '\r\n');
    const req = request([change('c.txt', [crlf(text()), crlf(text({ 2: 'THREE' }))])]);
    const plan = await pullPlan(github(), path.join(root, 'app'), req);
    const words = { title: 'T', body: '', draft: false };
    const pull = await pullRequest(github(), path.join(root, 'app'), req, { ...words, shown: agreed(plan) }, () => {});
    expect(onHub('diff', '--name-only', 'main', pull.branch)).toBe('app/c.txt');
    expect(onHub('show', `${pull.branch}:app/c.txt`)).toBe(text({ 2: 'THREE' }).trimEnd());
  });

  it('is refused when it is no longer what the person agreed to, with nothing sent', async () => {
    const req = request([change('a.txt', [text(), text({ 0: 'AI' })])]);
    const plan = agreed(await pullPlan(github(), root, req));
    const words = { title: 'T', body: '', draft: false };
    const send = (shown: typeof plan, w = words) => code(pullRequest(github(), root, req, { ...w, shown }, () => {}));
    expect(await send({ ...plan, files: ['other.txt'] })).toBe('commit_changed');
    expect(await send({ ...plan, repo: 'Acme/other' })).toBe('commit_changed');
    expect(await send({ ...plan, account: 'work' })).toBe('commit_changed');
    expect(await send(plan, { ...words, title: ' ' })).toBe('pr_text');
    expect(onHub('for-each-ref', '--format=%(refname:short)')).toBe('main');
    expect(world().pulls).toEqual([]);
  });

  it('runs the project’s pre-push hook, and shows what it said when it refuses', async () => {
    const hook = path.join(root, '.git', 'hooks', 'pre-push');
    fs.writeFileSync(hook, '#!/bin/sh\necho "tests failed"\nexit 1\n', { mode: 0o755 });
    const req = request([change('a.txt', [text(), text({ 0: 'AI' })])]);
    const plan = await pullPlan(github(), root, req);
    const said = await pullRequest(
      ...([github(), root, req, { title: 'T', body: '', draft: false, shown: agreed(plan) }, () => {}] as const),
    ).catch((e) => e);
    expect(said.code).toBe('pr_push_failed');
    expect(said.details.output).toContain('tests failed');
    expect(onHub('for-each-ref', '--format=%(refname:short)')).toBe('main');
  });

  it('takes its branch back when GitHub refuses the pull request, and finds one whose answer was lost', async () => {
    world({ refuse: 'Draft pull requests are not supported' });
    const req = request([change('a.txt', [text(), text({ 0: 'AI' })])]);
    const e = await open(req).catch((x) => x);
    expect(e).toMatchObject({
      code: 'pr_refused',
      details: { output: expect.stringContaining('Draft pull requests') },
    });
    expect(onHub('for-each-ref', '--format=%(refname:short)')).toBe('main');
    world({ refuse: '', lost: true });
    expect(await open(req)).toMatchObject({ number: 7, state: 'open' });
    expect(world().pulls).toHaveLength(1);
  });
});

describe('adding to it', () => {
  const first = text({ 0: 'red' });
  it('takes a later change to the same lines, over what others pushed to it', async () => {
    const pull = await open(request([change('a.txt', [text(), first]), change('n.txt', [null, 'n\n'])]));
    const other = path.join(dir, 'other');
    at(dir, 'clone', '-q', '-b', pull.branch, hub, other);
    fs.writeFileSync(path.join(other, 'a.txt'), text({ 0: 'red', 8: 'REVIEW' }));
    at(other, '-c', 'user.name=O', '-c', 'user.email=o@o.test', 'commit', '-qam', 'review');
    at(other, 'push', '-q');
    // the same copy went on: the same first lines, changed again; the new file taken back
    const next = request([change('a.txt', [text(), text({ 0: 'green' })])], { saved: pull });
    const plan = await pullPlan(github(), root, next);
    expect(plan).toMatchObject({
      ...{ update: { number: 7 }, branch: pull.branch, bases: ['main'], left: [] },
      files: [
        { path: 'a.txt', kind: 'changed' },
        { path: 'n.txt', kind: 'reverted' },
      ],
    });
    const again = await open(next);
    expect(again).toMatchObject({ number: 7 });
    expect(world().pulls).toHaveLength(1);
    expect(onHub('log', '--format=%s', `main..${pull.branch}`).split('\n')).toEqual(['My title', 'review', 'My title']);
    expect(onHub('show', `${pull.branch}:a.txt`)).toBe(text({ 0: 'green', 8: 'REVIEW' }).trimEnd());
    expect(onHub('ls-tree', '--name-only', pull.branch)).toBe('a.txt\nb.txt');
    // nothing new: nothing to send
    expect((await pullPlan(github(), root, { ...next, saved: again })).files).toEqual([]);
    expect(await code(open({ ...next, saved: again }))).toBe('pr_nothing');
  });

  it('goes on after an Apply, from another working copy, without taking back what it does not hold', async () => {
    const pull = await open(request([change('a.txt', [text(), first]), change('n.txt', [null, 'n\n'])]));
    const more = request([change('a.txt', [text(), first], [first, text({ 0: 'blue' })])], { saved: pull, run: 'r2' });
    const again = await open(more);
    expect(onHub('show', `${again.branch}:a.txt`)).toBe(text({ 0: 'blue' }).trimEnd());
    expect(onHub('show', `${again.branch}:n.txt`)).toBe('n');
  });

  it('opens a new one once the first is merged, closed, or its branch is gone', async () => {
    const req = request([change('a.txt', [text(), first])]);
    const pull = await open(req);
    const w = world();
    world({ pulls: [{ ...w.pulls[0], state: 'closed', merged_at: '2026-12-24' }] });
    const next = await open(request([change('b.txt', [text(), first])], { saved: pull }));
    expect(next).toMatchObject({ number: 8, branch: 'sinopis/add-a-contact-page-2' });
    onHub('update-ref', '-d', `refs/heads/${next.branch}`);
    expect(
      (await pullPlan(github(), root, request([change('b.txt', [text(), first])], { saved: next }))).update,
    ).toBeNull();
  });
});

describe('when it cannot', () => {
  const req = () => request([change('a.txt', [text(), text({ 0: 'AI' })])]);
  const why = () => code(pullPlan(github(), root, req()));
  it('says what is missing', async () => {
    world({ accounts: { work: { active: true, sees: true } } });
    expect(await why()).toBe('pr_no_push');
    world({ accounts: { work: { active: true } } });
    expect(await why()).toBe('pr_repo_missing');
    world({ accounts: {} });
    expect(await why()).toBe('pr_signed_out');
    world({ accounts: { home: { sees: true, push: true } }, offline: true });
    expect(await why()).toBe('pr_offline');
    expect(await code(pullPlan(createGithub([path.join(dir, 'no-gh')]), root, req()))).toBe('pr_no_gh');
    git('remote', 'set-url', 'origin', 'https://gitlab.example.com/acme/site.git');
    expect(await why()).toBe('pr_not_github');
    git('remote', 'remove', 'origin');
    expect(await why()).toBe('pr_no_remote');
    fs.rmSync(path.join(root, '.git'), { recursive: true, force: true });
    expect(await why()).toBe('pr_no_git');
  });
});

it('reads a remote’s address however it is written, and nothing that is not one', () => {
  const site = { host: 'github.com', owner: 'Acme', name: 'my.site' };
  for (const url of [
    'https://github.com/Acme/my.site.git',
    'https://github.com/Acme/my.site/',
    'https://someone:secret@github.com/Acme/my.site.git',
    'git@github.com:Acme/my.site.git',
    'ssh://git@github.com/Acme/my.site.git',
    'ssh://git@ssh.github.com:443/Acme/my.site.git',
  ])
    expect(parseRemote(url)).toEqual(site);
  expect(parseRemote('github-home:Acme/my.site.git')).toEqual({ ...site, host: 'github-home' });
  for (const url of [
    'C:/work/site.git',
    'C:\\work\\site',
    '../site.git',
    '/srv/a/b',
    '',
    'https://github.com/Acme',
    'https://github.com/Acme/..',
  ])
    expect(parseRemote(url)).toBeNull();
});

it('names a branch from the title, and keeps a token out of what is shown', () => {
  expect(branchName('Ajoute une page « À propos » !', 'c0ffee00aa11')).toBe('sinopis/ajoute-une-page-a-propos');
  expect(branchName('أضف صفحة', 'c0ffee00aa11')).toBe('sinopis/c0ffee00');
  expect(branchName('x'.repeat(47) + ' yy', 'c0ffee00aa11')).toBe(`sinopis/${'x'.repeat(47)}`);
  expect(without('fatal: https://x:tok@github.com tok', 'tok')).toBe('fatal: https://x:***@github.com ***');
});
