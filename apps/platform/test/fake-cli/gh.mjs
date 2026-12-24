/*
 * A pretend `gh` for tests (DECISIONS.md D179): two accounts, one repository, its pull requests kept in a file.
 * GitHub's git side is a bare repository on this computer (`hub`). The first argument is the file that says who
 * may push, and holds what was opened and every call made.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const file = process.argv[2];
const args = process.argv.slice(3);
const state = JSON.parse(fs.readFileSync(file, 'utf8'));
// a test that needs it to be at work: it says it was asked, and answers once let go
if (fs.existsSync(`${file}.hold`)) fs.writeFileSync(`${file}.asked`, '');
while (fs.existsSync(`${file}.hold`)) await new Promise((r) => setTimeout(r, 50));
const save = () => fs.writeFileSync(file, JSON.stringify(state));
const after = (name) => args[args.indexOf(name) + 1];
/** A pull request as GitHub tells it: its last commit is its branch's, now. */
const shown = (p) => {
  const r = spawnSync('git', ['rev-parse', '--verify', '--quiet', `refs/heads/${p.head.ref}`], { cwd: state.hub });
  return { ...p, head: { ...p.head, sha: p.head.sha ?? String(r.stdout).trim() } };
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
  if (who?.sees && !who.out && path === 'graphql') {
    // what GitHub says of a pull request (D183): the test's own checks and reviews, the rest as it is
    const pull = state.pulls.find((p) => p.number === body.variables.number);
    const p = pull && shown(pull);
    const list = (x) => ({ nodes: x ?? [] });
    const f = state.follow ?? {};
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
        mergeStateStatus: f.status ?? 'CLEAN',
      },
      reviewDecision: f.review ?? null,
      commits: list([{ commit: { statusCheckRollup: { contexts: page(0) } } }]),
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
    });
  else if (method === 'POST') {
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
    const head = decodeURIComponent(/head=([^&]+)/.exec(rest)[1]).split(':')[1];
    show(state.pulls.filter((p) => p.head.ref === head).map(shown));
  } else {
    const pull = state.pulls.find((p) => p.number === Number(rest.split('/')[1]));
    if (pull) show(shown(pull));
    else refuse(404, 'Not Found');
  }
}
