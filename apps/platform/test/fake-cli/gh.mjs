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
