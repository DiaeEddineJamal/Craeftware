/*
 * A conversation's pull request (DECISIONS.md D179), against a pretend GitHub: a bare repository on this
 * computer, and test/fake-cli/gh.mjs for its API.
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
  type TriedPull,
  type Work,
  type PrRequest,
  type SavedPull,
  type Step,
} from './pull-request.js';

vi.setConfig({ testTimeout: 300_000 });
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
const github = () => createGithub({ command: [process.execPath, FAKE, state], address: () => hub });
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

/** A file's changes, one after the other: before, after, and the Apply it was in. */
const change = (p: string, ...steps: [string | null, string, string?][]) => ({
  path: p,
  steps: steps.map(([b, a, id]): Step => ({ before: b === null ? null : Buffer.from(b), after: Buffer.from(a), id })),
});
/** Every change of the conversation that stands. */
const request = (files: ReturnType<typeof change>[], more: Partial<PrRequest & Work> = {}): PrRequest => ({
  cid: 'c00000000001',
  title: 'Add a contact page',
  saved: more.saved ?? null,
  ...(more.tried ? { tried: more.tried } : {}),
  work: { files, skipped: [], held: more.held ?? [], commits: more.commits ?? [] },
});
const agreed = ({ base, print }: PrPlan) => ({ base, print });
async function open(req: PrRequest, more: { base?: string; draft?: boolean } = {}): Promise<SavedPull> {
  const plan = await pullPlan(github(), root, req, more.base);
  const words = { title: 'My title', body: 'My words', draft: more.draft ?? false };
  return pullRequest(github(), root, req, { ...words, ...agreed(plan) }, () => {});
}
const code = (p: Promise<unknown>) =>
  p.then(
    () => 'done',
    (e) => e.code as string,
  );

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-pr-test-'));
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
  ])
    git('config', k!, v!);
  file('a.txt', text());
  file('b.txt', text());
  git('add', '-A');
  git('commit', '-qm', 'start');
  git('remote', 'add', 'origin', 'git@github.com:Acme/site.git');
  at(root, 'push', '-q', hub, 'main');
  world({
    hub,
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
    req.work.skipped = [{ path: 'old.txt', reason: 'deleted' }];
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
    git('push', '-q', hub, 'next', 'main:refs/heads/sinopis/add-a-contact-page');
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
    git('push', '-q', hub, 'main');
    const crlf = (s: string) => s.replace(/\n/g, '\r\n');
    const req = request([change('c.txt', [crlf(text()), crlf(text({ 2: 'THREE' }))])]);
    const plan = await pullPlan(github(), path.join(root, 'app'), req);
    const words = { title: 'T', body: '', draft: false };
    const pull = await pullRequest(github(), path.join(root, 'app'), req, { ...words, ...agreed(plan) }, () => {});
    expect(onHub('diff', '--name-only', 'main', pull.branch)).toBe('app/c.txt');
    expect(onHub('show', `${pull.branch}:app/c.txt`)).toBe(text({ 2: 'THREE' }).trimEnd());
  });

  it('counts what GitHub misses against its base as it is now, not as it was at the start (D187)', async () => {
    const pull = await open(request([change('a.txt', [text(), text({ 0: 'AI' })])]));
    file('b.txt', text({ 3: 'LATER' }));
    git('commit', '-qam', 'later, and pushed');
    at(root, 'push', '-q', hub, 'main');
    const more = request([change('a.txt', [text(), text({ 0: 'AI', 1: 'MORE' })])], { saved: pull });
    expect(await pullPlan(github(), root, more)).toMatchObject({ update: { number: 7 }, ahead: 0 });
    git('commit', '-q', '--allow-empty', '-m', 'here only');
    expect(await pullPlan(github(), root, more)).toMatchObject({ ahead: 1 });
  });

  it('is refused when it is no longer what the person agreed to, with nothing sent', async () => {
    const req = request([change('a.txt', [text(), text({ 0: 'AI' })])]);
    const plan = agreed(await pullPlan(github(), root, req));
    const words = { title: 'T', body: '', draft: false };
    const send = (shown = plan, w = words) => code(pullRequest(github(), root, req, { ...w, ...shown }, () => {}));
    expect(await send({ ...plan, print: 'other' })).toBe('commit_changed');
    // the same file, changed again since: not what was seen
    const more = request([change('a.txt', [text(), text({ 0: 'AI', 5: 'UNSEEN' })])]);
    expect(await code(pullRequest(github(), root, more, { ...words, ...plan }, () => {}))).toBe('commit_changed');
    // another account, or the repository made public
    world({ accounts: { other: { active: true, sees: true, push: true } } });
    expect(await send()).toBe('commit_changed');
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
      ...([github(), root, req, { title: 'T', body: '', draft: false, ...agreed(plan) }, () => {}] as const),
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

  it('goes on from another working copy, and leaves alone what is changed there but not chosen', async () => {
    const pull = await open(request([change('a.txt', [text(), first]), change('n.txt', [null, 'n\n'])]));
    const more = [change('a.txt', [text(), first], [first, text({ 0: 'blue' })])];
    const again = await open(request(more, { saved: pull, held: ['n.txt'] }));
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

describe('nothing of anyone’s is lost', () => {
  const hubFile = (branch: string, f: string) => onHub('show', `${branch}:${f}`);
  const review = (branch: string, f: string, content: string) => {
    const other = fs.mkdtempSync(path.join(dir, 'review-'));
    at(dir, 'clone', '-q', '-b', branch, hub, other);
    fs.writeFileSync(path.join(other, f), content);
    at(other, '-c', 'user.name=O', '-c', 'user.email=o@o.test', 'commit', '-qam', 'review');
    at(other, 'push', '-q');
  };

  const file = (f: string, ...steps: Parameters<typeof change>[1][]) => change(f, ...steps);
  it('of an Apply already sent, whatever the next one starts from', async () => {
    const [red, both] = [text({ 0: 'red' }), text({ 0: 'red', 4: 'blue' })];
    // one Apply, and a copy that goes on from it
    let pull = await open(request([file('a.txt', [text(), red, 'r1'], [red, both, 'r2'])]));
    // the copy puts its line back and changes another
    const third = text({ 0: 'red', 8: 'END' });
    pull = await open(request([file('a.txt', [text(), red, 'r1'], [red, third, 'r2'])], { saved: pull }));
    expect(hubFile(pull.branch, 'a.txt')).toBe(third.trimEnd());
    // the same line again, over what the person changed meanwhile and did not push
    const mine = text({ 0: 'red', 6: 'PERSON', 8: 'END' });
    const fourth = text({ 0: 'green', 6: 'PERSON', 8: 'END' });
    const steps = [file('a.txt', [text(), red, 'r1'], [red, third, 'r2'], [mine, fourth, 'r3'])];
    pull = await open(request(steps, { saved: pull }));
    expect(hubFile(pull.branch, 'a.txt')).toBe(text({ 0: 'green', 8: 'END' }).trimEnd());
    // the last two undone, then another change
    const fifth = text({ 0: 'red', 2: 'NEW' });
    pull = await open(request([file('a.txt', [text(), red, 'r1'], [red, fifth, 'r4'])], { saved: pull }));
    expect(hubFile(pull.branch, 'a.txt')).toBe(fifth.trimEnd());
  });

  it('of the reviewers, when a change is taken back or undone', async () => {
    let pull = await open(request([file('a.txt', [text(), text({ 0: 'AI' })]), file('n.txt', [null, 'n\n'])]));
    review(pull.branch, 'a.txt', text({ 0: 'AI', 8: 'REVIEW' }));
    const plan = await pullPlan(github(), root, request([], { saved: pull }));
    expect(plan.files.map((f) => f.kind)).toEqual(['reverted', 'reverted']);
    pull = await open(request([], { saved: pull }));
    expect(hubFile(pull.branch, 'a.txt')).toBe(text({ 8: 'REVIEW' }).trimEnd());
    expect(onHub('ls-tree', '--name-only', pull.branch)).toBe('a.txt\nb.txt');
  });

  it('once it is merged: the next one holds what is new alone', async () => {
    const red = text({ 0: 'red' });
    const steps = (...more: [string | null, string][]) => [
      file('a.txt', [text(), red], ...more),
      file('n.txt', [null, 'n\n']),
    ];
    const pull = await open(request(steps()));
    review(pull.branch, 'n.txt', 'n\nREVIEW\n');
    onHub('update-ref', 'refs/heads/main', onHub('rev-parse', pull.branch));
    world({
      pulls: [{ ...world().pulls[0], state: 'closed', merged_at: 'x', head: { ref: pull.branch, sha: pull.head } }],
    });
    expect((await pullPlan(github(), root, request(steps(), { saved: pull }))).files).toEqual([]);
    const next = await open(request(steps([red, text({ 0: 'green' })]), { saved: pull }));
    expect(next.number).toBe(8);
    expect(onHub('diff', '--name-only', 'main', next.branch)).toBe('a.txt');
    expect(hubFile(next.branch, 'a.txt')).toBe(text({ 0: 'green' }).trimEnd());
    expect(hubFile(next.branch, 'n.txt')).toBe('n\nREVIEW');
  });

  it('in Applies the person committed and pushed before', async () => {
    const red = text({ 0: 'red' });
    fs.writeFileSync(path.join(root, 'a.txt'), red);
    git('commit', '-qam', 'the first Apply');
    const hash = git('rev-parse', 'HEAD');
    // and someone changed the same line since
    fs.writeFileSync(path.join(root, 'a.txt'), text({ 0: 'SINCE' }));
    git('commit', '-qam', 'since');
    git('push', '-q', hub, 'main');
    const both = [text({ 0: 'SINCE' }), text({ 0: 'SINCE', 8: 'AI' })] as [string, string];
    const req = request([file('a.txt', [text(), red, 'r1'], [...both, 'r2'])], {
      commits: [{ id: 'r1', hash, files: ['a.txt'] }],
    });
    const pull = await open(req);
    expect(hubFile(pull.branch, 'a.txt')).toBe(both[1].trimEnd());
    expect((await pullPlan(github(), root, { ...req, saved: pull })).files).toEqual([]);
  });

  it('of a reviewer, in a file the conversation had not touched', async () => {
    let pull = await open(request([change('a.txt', [text(), text({ 0: 'AI' })])]));
    review(pull.branch, 'b.txt', text({ 8: 'REVIEW' }));
    const b = (line: string) => [
      change('a.txt', [text(), text({ 0: 'AI' })]),
      change('b.txt', [text(), text({ 0: line })]),
    ];
    pull = await open(request(b('AI'), { saved: pull }));
    expect(hubFile(pull.branch, 'b.txt')).toBe(text({ 0: 'AI', 8: 'REVIEW' }).trimEnd());
    expect((await pullPlan(github(), root, request(b('AI'), { saved: pull }))).files).toEqual([]);
    pull = await open(request(b('AI2'), { saved: pull }));
    expect(hubFile(pull.branch, 'b.txt')).toBe(text({ 0: 'AI2', 8: 'REVIEW' }).trimEnd());
    // the AI takes its change back: the reviewer's stays
    pull = await open(request([change('a.txt', [text(), text({ 0: 'AI' })])], { saved: pull }));
    expect(hubFile(pull.branch, 'b.txt')).toBe(text({ 8: 'REVIEW' }).trimEnd());
  });

  it('of what GitHub has where a new file’s folder would go', async () => {
    const other = path.join(dir, 'other');
    at(dir, 'clone', '-q', hub, other);
    fs.writeFileSync(path.join(other, 'lib'), 'a file\n');
    at(other, 'add', '-A');
    at(other, '-c', 'user.name=O', '-c', 'user.email=o@o.test', 'commit', '-qm', 'lib');
    at(other, 'push', '-q');
    const plan = await pullPlan(github(), root, request([change('lib/x.txt', [null, 'x\n'])]));
    expect([plan.files, plan.left]).toEqual([[], [{ path: 'lib/x.txt', reason: 'mixed' }]]);
  });

  it('of the person’s: no tag of theirs is sent, and no address rule of theirs is followed', async () => {
    const elsewhere = path.join(dir, 'elsewhere.git');
    fs.cpSync(hub, elsewhere, { recursive: true });
    git('config', 'push.followTags', 'true');
    git('tag', '-a', 'v9', '-m', 'v9');
    git('config', `url.${path.dirname(elsewhere)}${path.sep}elsewhere.git.pushInsteadOf`, hub.slice(0, -1));
    const pull = await open(request([change('a.txt', [text(), text({ 0: 'AI' })])]));
    expect(onHub('tag')).toBe('');
    expect(onHub('rev-parse', pull.branch)).toBe(pull.head);
    expect(at(elsewhere, 'for-each-ref', '--format=%(refname:short)')).toBe('main');
    git('config', `url.${elsewhere}.pushInsteadOf`, hub);
    expect(await code(pullPlan(github(), root, request([change('b.txt', [text(), text({ 0: 'AI' })])])))).toBe(
      'pr_address_rule',
    );
  });
});

describe('a lost answer', () => {
  const req = () => request([change('a.txt', [text(), text({ 0: 'AI' })])]);
  it('is found again by the next try, not opened twice', async () => {
    let tried: TriedPull | null = null;
    world({ lost: 'long' });
    const plan = agreed(await pullPlan(github(), root, req()));
    const words = { title: 'T', body: '', draft: false };
    const first = pullRequest(
      github(),
      root,
      req(),
      { ...words, ...plan },
      () => {},
      (t) => (tried = t),
    );
    expect(await code(first)).toBe('pr_unsure');
    world({ lost: false, offline: false });
    const next = { ...req(), tried };
    expect(await pullPlan(github(), root, next)).toMatchObject({ update: { number: 7 }, files: [] });
    expect(world().pulls).toHaveLength(1);
    // pushed, but GitHub never opened it: the same branch is used again
    world({ pulls: [] });
    expect(await pullPlan(github(), root, next)).toMatchObject({ update: null, branch: 'sinopis/add-a-contact-page' });
    expect(await open(next)).toMatchObject({ number: 7, branch: 'sinopis/add-a-contact-page' });
  });

  /** A first try whose answer is lost; what the conversation keeps of it. */
  const lose = async () => {
    let tried: TriedPull | null = null;
    world({ lost: 'long' });
    const plan = agreed(await pullPlan(github(), root, req()));
    const words = { title: 'T', body: '', draft: false };
    const keep = (t: TriedPull | null) => (tried = t);
    expect(await code(pullRequest(github(), root, req(), { ...words, ...plan }, () => {}, keep))).toBe('pr_unsure');
    world({ lost: false, offline: false });
    return tried as unknown as TriedPull;
  };
  const someone = (branch: string) => {
    const other = fs.mkdtempSync(path.join(dir, 'someone-'));
    at(dir, 'clone', '-q', '-b', branch, hub, other);
    fs.writeFileSync(path.join(other, 'b.txt'), text({ 8: 'REVIEW' }));
    at(other, '-c', 'user.name=O', '-c', 'user.email=o@o.test', 'commit', '-qam', 'review');
    at(other, 'push', '-q');
  };

  it('is found though others pushed to it since, and told to the conversation at once', async () => {
    const tried = await lose();
    someone(tried.branch);
    let known: SavedPull | null = null;
    const plan = await pullPlan(github(), root, { ...req(), tried }, undefined, (p) => (known = p));
    expect(plan).toMatchObject({ update: { number: 7 }, files: [], left: [] });
    expect(known).toMatchObject({ number: 7, branch: tried.branch });
  });

  it('never gives its branch to another when its pull request was closed meanwhile', async () => {
    const tried = await lose();
    const sha = onHub('rev-parse', tried.branch);
    world({ pulls: [{ ...world().pulls[0], state: 'closed', head: { ref: tried.branch, sha } }] });
    const next = await open({ ...req(), tried });
    expect(next).toMatchObject({ number: 8, branch: `${tried.branch}-2` });
    expect(onHub('rev-parse', tried.branch)).toBe(sha);
  });

  it('does not take away the branch of one that was opened just before', async () => {
    world({ first: { number: 9, html_url: 'u', state: 'open' } });
    const pull = await open(req());
    expect(pull.number).toBe(9);
    expect(onHub('rev-parse', pull.branch)).toBe(pull.head);
  });

  it('is not taken for an older pull request of the same branch', async () => {
    const pull = await open(req());
    onHub('update-ref', '-d', `refs/heads/${pull.branch}`);
    world({
      pulls: [{ ...world().pulls[0], state: 'closed', merged_at: 'x', head: { ref: pull.branch, sha: pull.head } }],
      refuse: 'No',
    });
    const more = [change('a.txt', [text(), text({ 0: 'AI' })]), change('b.txt', [text(), text({ 0: 'AI' })])];
    expect(await code(open(request(more, { saved: pull })))).toBe('pr_refused');
    expect(onHub('for-each-ref', '--format=%(refname:short)')).toBe('main');
  });
});

it('follows a repository that was renamed, and not another one of the same name', async () => {
  const req = (saved?: SavedPull) => request([change('a.txt', [text(), text({ 0: 'AI' })])], saved ? { saved } : {});
  const pull = await open(req());
  world({ renamed: 'Acme/website' });
  expect((await pullPlan(github(), root, req(pull))).update).toEqual({ number: 7, url: pull.url });
  world({ renamed: undefined, id: 2 });
  expect((await pullPlan(github(), root, req(pull))).update).toBeNull();
});

it('takes a file GitHub keeps with both line endings, as git would', async () => {
  const mixed = text().replace('two\n', 'two\r\n');
  file('m.txt', mixed);
  git('add', 'm.txt');
  git('commit', '-qm', 'm');
  git('push', '-q', hub, 'main');
  git('config', 'core.autocrlf', 'true');
  const pull = await open(request([change('m.txt', [mixed, mixed.replace('five', 'FIVE')])]));
  expect(onHub('diff', '--numstat', 'main', pull.branch)).toBe('1\t1\tm.txt');
});

it('takes a file GitHub keeps with Windows line endings, and hundreds of files at once', async () => {
  const crlf = (s: string) => s.replace(/\n/g, '\r\n');
  file('w.txt', crlf(text()));
  git('add', 'w.txt');
  git('commit', '-qm', 'w');
  git('push', '-q', hub, 'main');
  git('config', 'core.autocrlf', 'true');
  const many = Array.from({ length: 700 }, (_, i) =>
    change(`some/quite/long/folder/of/generated/things/number-${i}.txt`, [null, 'x\n']),
  );
  const one = await pullPlan(github(), root, request([change('w.txt', [crlf(text()), crlf(text({ 3: 'FOUR' }))])]));
  expect([one.files, one.left]).toEqual([[{ path: 'w.txt', kind: 'changed' }], []]);
  // read only: the names alone went over Windows' limit
  expect((await pullPlan(github(), root, request(many.slice(0, 700)))).files).toHaveLength(700);
}, 120_000);

it('asks GitHub whether a push arrived, whatever git and a hook printed', async () => {
  fs.writeFileSync(path.join(root, '.git', 'hooks', 'pre-push'), '#!/bin/sh\necho "pre-push hook: ok"\n', {
    mode: 0o755,
  });
  // the branch gets there, then the connection ends badly
  const wire = path.join(dir, 'wire.sh').replace(/\\/g, '/');
  const end = 'case "$1" in *receive-pack) exit 1;; esac';
  fs.writeFileSync(wire, `#!/bin/sh\n"$1" "${hub.replace(/\\/g, '/')}"\n${end}\n`, { mode: 0o755 });
  git('config', 'protocol.ext.allow', 'always');
  const cut = () => createGithub({ command: [process.execPath, FAKE, state], address: () => `ext::sh ${wire} %S` });
  const kept: (TriedPull | null)[] = [];
  const lines: string[] = [];
  const req = request([change('a.txt', [text(), text({ 0: 'AI' })])]);
  const plan = agreed(await pullPlan(cut(), root, req));
  const words = { title: 'T', body: '', draft: false };
  const pull = await pullRequest(
    cut(),
    root,
    req,
    { ...words, ...plan },
    (l) => lines.push(l),
    (t) => kept.push(t),
  );
  expect(lines.join('\n')).toMatch(/fatal|error/);
  expect(pull).toMatchObject({ number: 7, head: onHub('rev-parse', pull.branch) });
  expect(kept).toHaveLength(1);
});

it('gives the project’s hook no token, and shows a line it cuts in two without one', async () => {
  const hook = path.join(root, '.git', 'hooks', 'pre-push');
  fs.writeFileSync(hook, '#!/bin/sh\nenv\nprintf "it is token-"\nsleep 1\necho of-home\nexit 1\n', { mode: 0o755 });
  const req = request([change('a.txt', [text(), text({ 0: 'AI' })])]);
  const lines: string[] = [];
  const plan = agreed(await pullPlan(github(), root, req));
  const words = { title: 'T', body: '', draft: false };
  const e = await pullRequest(github(), root, req, { ...words, ...plan }, (l) => lines.push(l)).catch((x) => x);
  expect(e.code).toBe('pr_push_failed');
  expect(`${lines.join('\n')}${e.details.output}`).not.toContain('token-of-home');
  expect(lines).toContain('it is ***');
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
    world({ accounts: { home: { active: true, out: true } } });
    expect(await why()).toBe('pr_signed_out');
    world({ accounts: { home: { sees: true, push: true } }, offline: true });
    expect(await why()).toBe('pr_offline');
    expect(await code(pullPlan(createGithub({ command: [path.join(dir, 'no-gh')] }), root, req()))).toBe('pr_no_gh');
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
  const ssh = { ...site, ssh: true };
  for (const url of [
    'https://github.com/Acme/my.site.git',
    'https://github.com/Acme/my.site/',
    'https://someone:secret@github.com/Acme/my.site.git',
    'git@github.com:Acme/my.site.git',
    'ssh://git@github.com/Acme/my.site.git',
    'ssh://git@ssh.github.com:443/Acme/my.site.git',
  ])
    expect(parseRemote(url)).toEqual(url.startsWith('https:') ? site : ssh);
  expect(parseRemote('github-home:Acme/my.site.git')).toEqual({ ...ssh, host: 'github-home' });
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
