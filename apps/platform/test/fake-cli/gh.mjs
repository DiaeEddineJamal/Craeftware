/*
 * A pretend `gh` for tests (DECISIONS.md D179): two accounts, one repository, its pull requests kept in a file.
 * GitHub's git side is a bare repository on this computer (`hub`). The first argument is the file that says who
 * may push, and holds what was opened and every call made.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const file = process.argv[2];
const args = process.argv.slice(3);
/** Sinopis asks several things at once (D187): each reads and writes the file whole, a moment later when it is held. */
const held = (act) => {
  for (let n = 0; ; n++)
    try {
      return act();
    } catch (e) {
      if (n === 100) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
};
const state = held(() => JSON.parse(fs.readFileSync(file, 'utf8')));
// a test that needs it to be at work: it says it was asked, and answers once let go
if (fs.existsSync(`${file}.hold`)) fs.writeFileSync(`${file}.asked`, '');
while (fs.existsSync(`${file}.hold`)) await new Promise((r) => setTimeout(r, 50));
const save = () => {
  const part = `${file}.${process.pid}`;
  fs.writeFileSync(part, JSON.stringify(state));
  held(() => fs.renameSync(part, file));
};
const after = (name) => args[args.indexOf(name) + 1];
/** A pull request as GitHub tells it: its last commit is its branch's, now. */
const shown = (p) => {
  const r = spawnSync('git', ['rev-parse', '--verify', '--quiet', `refs/heads/${p.head.ref}`], { cwd: state.hub });
  return { ...p, node_id: `node${p.number}`, head: { ...p.head, sha: p.head.sha ?? String(r.stdout).trim() } };
};
const BOT = {
  ...{
    GIT_AUTHOR_NAME: 'GitHub',
    GIT_AUTHOR_EMAIL: 'gh@test',
    GIT_COMMITTER_NAME: 'GitHub',
    GIT_COMMITTER_EMAIL: 'gh@test',
  },
};
const refuse = (status, message, errors) => {
  process.stdout.write(JSON.stringify({ message, errors, status: String(status) }));
  process.stderr.write(`gh: ${message} (HTTP ${status})\n`);
  process.exit(1);
};

if (args[0] === 'auth' && args[1] === 'status') {
  const list = Object.entries(state.accounts).map(([login, a]) => ({
    state: state.offline ? 'error' : 'success',
    active: !!a.active,
    login,
  }));
  process.stdout.write(JSON.stringify({ hosts: list.length ? { 'github.com': list } : {} }));
} else if (args[0] === 'auth' && args[1] === 'token') process.stdout.write(`token-of-${after('--user')}\n`);
else if (args[0] === 'api') {
  const method = after('--method');
  const path = args[args.indexOf('--method') + 2];
  const login = (process.env.GH_TOKEN ?? '').replace('token-of-', '');
  const body = args.includes('--input') ? JSON.parse(fs.readFileSync(0, 'utf8')) : undefined;
  (state.calls ??= []).push({ login, method, path, body });
  save();
  const who = state.accounts[login];
  if (state.offline) {
    process.stderr.write('error connecting to api.github.com\n');
    process.exit(1);
  }
  // the open issues and pull requests, one of them, and a draft made ready (D185)
  const asked = who?.sees && !who.out && path === 'graphql' ? body.query : '';
  // merged by GitHub itself once its rules are met (D191): only while something holds it back
  if (/PullRequestAutoMerge/.test(asked)) {
    const p = state.pulls.find((x) => `node${x.number}` === body.variables.id);
    const on = asked.includes('enablePull');
    const no = on && (state.follow?.status !== 'BLOCKED' || body.variables.sha !== shown(p).head.sha);
    if (!no) p.auto_merge = on ? { merge_method: body.variables.way } : null;
    save();
    process.stdout.write(
      JSON.stringify(no ? { data: null, errors: [{ message: 'Pull request is in clean status' }] } : { data: {} }),
    );
    process.exit(no ? 1 : 0);
  }
  if (/\blist: |\bitem: |markPullRequestReady/.test(asked)) {
    const v = body.variables;
    const said = (x) => ({ nodes: x ?? [] });
    const known = [
      ...(state.issues ?? []).map((i) => ({ __typename: 'Issue', state: 'OPEN', authorAssociation: 'OWNER', ...i })),
      ...state.pulls.map((p) => ({
        ...{ __typename: 'PullRequest', number: p.number, title: p.title, body: p.body, url: p.html_url },
        ...{ state: p.merged_at ? 'MERGED' : p.state.toUpperCase(), isDraft: !!p.draft, isCrossRepository: !!p.fork },
      })),
    ].map((x) => ({ ...x, comments: { totalCount: x.said?.length ?? 0 }, labels: said(x.labels), said: said(x.said) }));
    const open = known.filter((x) => x.state === 'OPEN');
    const answer = (data) => {
      process.stdout.write(JSON.stringify({ data }));
      process.exit(0);
    };
    if (asked.includes('markPullRequestReady')) {
      state.pulls.find((p) => `node${p.number}` === v.id).draft = false;
      save();
      answer({ markPullRequestReadyForReview: { pullRequest: { isDraft: false } } });
    }
    if (asked.includes('item: ')) answer({ repository: { item: known.find((x) => x.number === v.number) ?? null } });
    if (v.words) {
      const type = v.words.includes('is:pr ') ? 'PullRequest' : 'Issue';
      const words = [...v.words.matchAll(/"([^"]+)"/g)].map((m) => m[1].toLowerCase());
      answer({
        list: said(open.filter((x) => x.__typename === type && words.every((w) => x.title.toLowerCase().includes(w)))),
      });
    }
    const type = asked.includes('list: pullRequests') ? 'PullRequest' : 'Issue';
    answer({ repository: { list: said(open.filter((x) => x.__typename === type)) } });
  }
  if (who?.sees && !who.out && path === 'graphql') {
    // what GitHub says of a pull request (D183): the test's own checks and reviews, the rest as it is
    const pull = state.pulls.find((p) => p.number === body.variables.number);
    const p = pull && shown(pull);
    const list = (x) => ({ nodes: x ?? [] });
    // some checks are of one commit alone
    const f = { ...state.follow, ...(p && state.follow?.of?.[p.head.sha]) };
    const git = (...a) => spawnSync('git', a, { cwd: state.hub });
    // a hundred at a time, as GitHub does
    const page = (from) => ({
      ...list((f.checks ?? []).slice(from, from + 100)),
      pageInfo: { hasNextPage: (f.checks ?? []).length > from + 100, endCursor: String(from + 100) },
    });
    if (body.variables.after) {
      const more = { object: { statusCheckRollup: { contexts: page(Number(body.variables.after)) } } };
      process.stdout.write(JSON.stringify({ data: { repository: more } }));
      process.exit(0);
    }
    const clash = p && git('merge-tree', '--write-tree', p.base.ref, p.head.ref).status === 1;
    const known = p && {
      ...{ number: p.number, url: p.html_url, isDraft: !!p.draft, headRefName: p.head.ref, baseRefName: p.base.ref },
      state: p.merged_at ? 'MERGED' : p.state.toUpperCase(),
      ...{
        headRefOid: p.head.sha,
        mergeable: clash ? 'CONFLICTING' : 'MERGEABLE',
        mergeStateStatus: f.status ?? (p.draft ? 'DRAFT' : 'CLEAN'),
      },
      reviewDecision: f.review ?? null,
      autoMergeRequest: p.auto_merge ? { enabledAt: 'now' } : null,
      commits: list([{ commit: { checkSuites: list(f.suites), statusCheckRollup: { contexts: page(0) } } }]),
      ...{ reviewThreads: list(f.threads), reviews: list(f.reviews), comments: list(f.comments) },
    };
    process.stdout.write(JSON.stringify({ data: { repository: { pullRequest: known ?? null } } }));
    process.exit(0);
  }
  const log = /actions\/jobs\/(\d+)\/logs$/.exec(args.at(-1))?.[1];
  if (log && who?.sees) {
    // the real one keeps colours to itself unless told
    if (!args.includes('--allow-escape-sequences')) {
      process.stderr.write('the response contains terminal escape sequences\n');
      process.exit(1);
    }
    process.stdout.write(state.logs?.[log] ?? '');
    process.exit(state.logs?.[log] ? 0 : 1);
  }
  const [, owner, name, rest = ''] = /^repos\/([^/]+)\/([^/?]+)\/?(.*)$/.exec(path) ?? [];
  if (who?.out) refuse(401, 'Bad credentials');
  if (
    !who ||
    (`${owner}/${name}`.toLowerCase() !== state.repo.toLowerCase() && `${owner}/${name}` !== state.renamed) ||
    !who.sees
  )
    refuse(404, 'Not Found');
  const show = (p) => process.stdout.write(JSON.stringify(p));
  if (!rest)
    show({
      id: state.id ?? 1,
      full_name: state.renamed ?? state.repo,
      private: true,
      default_branch: 'main',
      permissions: { push: !!who.push },
      ...state.settings,
    });
  else if (rest.startsWith('rules/branches/')) show(state.rules ?? []);
  else if (method === 'PUT' && /^pulls\/\d+\/merge$/.test(rest)) {
    // GitHub's own merge, on its side of the repository
    const pull = state.pulls.find((p) => p.number === Number(rest.split('/')[1]));
    const git = (...a) =>
      String(spawnSync('git', a, { cwd: state.hub, env: { ...process.env, ...BOT } }).stdout).trim();
    const [head, base] = [shown(pull).head.sha, git('rev-parse', `refs/heads/${pull.base.ref}`)];
    if (state.refuse) refuse(405, state.refuse);
    if (body.sha !== head) refuse(409, 'Head branch was modified. Review and try the merge again.');
    const tree = git('merge-tree', '--write-tree', base, head);
    const parents = ['-p', base, ...(body.merge_method === 'merge' ? ['-p', head] : [])];
    const made = git('commit-tree', tree, ...parents, '-m', `${pull.title} (#${pull.number})`);
    git('update-ref', `refs/heads/${pull.base.ref}`, made);
    Object.assign(pull, {
      state: 'closed',
      merged_at: 'now',
      merge_commit_sha: made,
      head: { ...pull.head, sha: head },
    });
    save();
    if (state.lost) {
      process.stderr.write('unexpected EOF\n');
      process.exit(1);
    }
    show({ merged: true, sha: made });
  } else if (method === 'POST') {
    if (state.first) {
      // someone opened it just before
      state.pulls.push({ ...state.first, head: { ref: body.head }, base: { ref: body.base } });
      save();
      refuse(422, 'Validation Failed', [{ message: 'A pull request already exists' }]);
    }
    if (state.refuse) refuse(422, 'Validation Failed', [{ message: state.refuse }]);
    const pull = {
      number: state.pulls.length + 7,
      html_url: `https://github.com/${state.repo}/pull/${state.pulls.length + 7}`,
      ...{ state: 'open', draft: body.draft, title: body.title, body: body.body, by: login },
      ...{ head: { ref: body.head }, base: { ref: body.base } },
    };
    state.pulls.push(pull);
    save();
    // the answer is lost on its way back
    if (state.lost) {
      if (state.lost === 'long') {
        state.offline = true;
        save();
      }
      process.stderr.write('unexpected EOF\n');
      process.exit(1);
    }
    show(shown(pull));
  } else if (rest.startsWith('pulls?')) {
    const base = /[?&]base=([^&]+)/.exec(rest)?.[1];
    if (base) {
      show(state.pulls.filter((p) => p.state === 'open' && p.base.ref === decodeURIComponent(base)).map(shown));
      process.exit(0);
    }
    const head = decodeURIComponent(/head=([^&]+)/.exec(rest)[1]).split(':')[1];
    // a fork's branch is its owner's
    show(state.pulls.filter((p) => p.head.ref === head && !p.fork).map(shown));
  } else {
    const pull = state.pulls.find((p) => p.number === Number(rest.split('/')[1]));
    if (pull) show(shown(pull));
    else refuse(404, 'Not Found');
  }
}
