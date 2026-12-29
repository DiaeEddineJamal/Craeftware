/*
 * GitHub, through the `gh` the person is signed in with on this computer (DECISIONS.md D179): which repository
 * a project's remote is, which of the signed-in accounts can push to it, and calls to its API. Craeftware never
 * asks for or keeps a token: `gh` gives it when one is needed, it goes to `gh` and `git` in their environment
 * only, and it is taken out of anything they print before the page sees it.
 */
import { spawn } from 'node:child_process';
import { AiError } from './ai.js';
import { CHECKS_QUERY, FOLLOW_QUERY, readChecks, readFollow, type Follow } from './pull-follow.js';

/** `ssh`: written as an SSH address, whose host can be a name of the person's ~/.ssh/config. */
export type Repo = { host: string; owner: string; name: string; ssh?: boolean };
export type Access = {
  repo: Repo;
  /** GitHub's own number for the repository: the same after a rename or a move to another owner. */
  id: number;
  /** As GitHub writes it: owner/name. */
  fullName: string;
  account: string;
  token: string;
  private: boolean;
  defaultBranch: string;
  /** How the repository lets pull requests be merged, and whether it deletes their branches by itself. */
  ways: MergeWay[];
  dropsBranch: boolean;
  /** Whether it lets a pull request be merged by GitHub once its rules are met (D191). */
  autoMerge: boolean;
};
export type MergeWay = 'merge' | 'squash' | 'rebase';
export type PullState = {
  number: number;
  url: string;
  state: 'open' | 'merged' | 'closed';
  draft: boolean;
  branch: string;
  base: string;
  /** Its last commit. */
  sha: string;
  /** Once merged, the commit that put it on its base. */
  merged?: string;
};

const NAME = /^[\w.-]+$/;
/** The host, owner and name of a remote's address; null for anything else (a folder, another kind of server). */
export function parseRemote(url: string): Repo | null {
  const s = url.trim();
  const m =
    /^https?:\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/i.exec(s) ??
    /^(?:ssh|git\+ssh):\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/i.exec(s) ??
    // git@host:owner/name; never a Windows path (one letter before the colon)
    /^(?:[^@/\s]+@)?([^/:\s]{2,}):(?!\/)([^/]+)\/([^/]+?)(?:\.git)?\/?$/.exec(s);
  if (!m || !NAME.test(m[2]!) || !NAME.test(m[3]!) || /^\.+$/.test(m[3]!)) return null;
  // GitHub's SSH over the HTTPS port
  const host = m[1]!.toLowerCase().replace(/^ssh\.github\.com$/, 'github.com');
  if (!/^[\w.-]+$/.test(host)) return null;
  return { host, owner: m[2]!, name: m[3]!, ...(/^https?:/i.test(s) ? {} : { ssh: true }) };
}

/** The HTTPS address of a repository: pushed to and fetched from as the account, however the remote is written. */
const addressOf = (r: Repo) => `https://${r.host}/${r.owner}/${r.name}.git`;
/** The `gh` program with its first arguments, and where repositories are: tests give a pretend GitHub. */
export type GithubOptions = { command?: string[]; address?(r: Repo): string };

/** How long an account found for a repository is used again to follow a pull request, without asking each time. */
const REMEMBER = 5 * 60_000;

/** Takes a token out of what a program printed. */
export const without = (text: string, token: string) => (token ? text.split(token).join('***') : text);

type Said = { code: number | null; out: string; err: string; missing: boolean };

export function createGithub({ command: gh = ['gh'], address = addressOf }: GithubOptions = {}) {
  function run(args: string[], token = '', host = '', input?: string): Promise<Said> {
    return new Promise((resolve) => {
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        GH_PROMPT_DISABLED: '1',
        NO_COLOR: '1',
        GH_NO_UPDATE_NOTIFIER: '1',
      };
      // either would colour gh's JSON, even into a pipe
      for (const k of ['GH_FORCE_TTY', 'CLICOLOR_FORCE']) delete env[k];
      if (token) {
        // github.com and its data-residency hosts read one variable, GitHub Enterprise Server the other
        const cloud = host === 'github.com' || host.endsWith('.ghe.com');
        env[cloud ? 'GH_TOKEN' : 'GH_ENTERPRISE_TOKEN'] = token;
      }
      const child = spawn(gh[0]!, [...gh.slice(1), ...args], { env, windowsHide: true });
      let out = '';
      let err = '';
      child.stdout.setEncoding('utf8').on('data', (d: string) => (out += d));
      child.stderr.setEncoding('utf8').on('data', (d: string) => (err += d));
      child.stdin.on('error', () => {});
      const timer = setTimeout(() => child.kill(), 60_000);
      const end = (code: number | null, missing = false) => {
        clearTimeout(timer);
        resolve({ code, out, err: without(err, token), missing });
      };
      child.on('error', (e: NodeJS.ErrnoException) => end(null, e.code === 'ENOENT'));
      child.on('close', (code) => end(code));
      child.stdin.end(input);
    });
  }

  /**
   * The accounts of a host, the active one first. Whether each still works is for GitHub to say when it is
   * used: `gh auth status` calls one signed out when the network is down too.
   */
  async function accounts(host: string): Promise<{ login: string; active: boolean }[]> {
    const r = await run(['auth', 'status', '--hostname', host, '--json', 'hosts']);
    if (r.missing) throw new AiError(409, 'pr_no_gh');
    let list: { login?: string; active?: boolean }[] = [];
    try {
      list = JSON.parse(r.out).hosts?.[host] ?? [];
    } catch {
      // an older gh, without --json: its active account, whoever it is
      const me = await run(['api', 'user', '--hostname', host, '--jq', '.login']);
      if (me.code === 0 && me.out.trim()) list = [{ login: me.out.trim(), active: true }];
    }
    return list
      .filter((a) => !!a.login)
      .map((a) => ({ login: a.login!, active: !!a.active }))
      .sort((a, b) => Number(b.active) - Number(a.active));
  }

  async function tokenOf(host: string, login: string, isActive: boolean): Promise<string> {
    const r = await run(['auth', 'token', '--hostname', host, '--user', login]);
    if (r.code === 0 && r.out.trim()) return r.out.trim();
    // an older gh, or a token of the environment: the active account's only, never another's under this name
    if (!isActive) return '';
    const active = await run(['auth', 'token', '--hostname', host]);
    return active.code === 0 ? active.out.trim() : '';
  }

  /** A call to the API as an account; `status` is GitHub's own when it refuses. */
  async function call(a: Pick<Access, 'token'> & { host: string }, method: string, path: string, body?: unknown) {
    const args = ['api', '--hostname', a.host, '--method', method, path, ...(body ? ['--input', '-'] : [])];
    const r = await run(args, a.token, a.host, body ? JSON.stringify(body) : undefined);
    if (r.missing) throw new AiError(409, 'pr_no_gh');
    let data: any = null;
    try {
      data = JSON.parse(r.out);
    } catch {
      // nothing, or not JSON
    }
    // a success that is not JSON is no answer
    if (r.code === 0 && data === null) return { ok: false, status: 0, data, why: without(r.out.trim(), a.token) };
    const status = r.code === 0 ? 200 : Number(/HTTP (\d{3})/.exec(r.err)?.[1] ?? data?.status ?? 0);
    // what GitHub says of a refusal: its message, then each error's
    const why = [
      data?.message,
      ...(Array.isArray(data?.errors) ? data.errors.map((e: any) => e?.message ?? e?.code) : []),
    ]
      .filter((x) => typeof x === 'string')
      .join('\n');
    return { ok: r.code === 0, status, data, why: without(why || r.err.trim(), a.token) };
  }

  /**
   * The account to use on a repository: the first that can push, the active one first (a computer can be
   * signed in to a work and a personal account).
   */
  async function access(repo: Repo): Promise<Access> {
    const list = await accounts(repo.host);
    if (!list.length) throw new AiError(409, repo.host === 'github.com' ? 'pr_signed_out' : 'pr_not_github');
    let seen = false;
    let out = 0;
    let offline = '';
    for (const { login, active } of list) {
      const token = await tokenOf(repo.host, login, active);
      if (!token) {
        out++;
        continue;
      }
      const r = await call({ host: repo.host, token }, 'GET', `repos/${repo.owner}/${repo.name}`);
      if (!r.ok) {
        if (r.status === 401) out++;
        if (!r.status || r.status >= 500) offline = r.why || 'gh';
        continue;
      }
      seen = true;
      if (r.data?.archived) throw new AiError(409, 'pr_archived');
      if (r.data?.permissions?.push !== true) continue;
      return accessOf(repo, login, token, r.data);
    }
    if (offline && !seen) throw new AiError(502, 'pr_offline', { output: offline });
    throw new AiError(409, seen ? 'pr_no_push' : out === list.length ? 'pr_signed_out' : 'pr_repo_missing');
  }
  const accessOf = (repo: Repo, account: string, token: string, d: any): Access => ({
    // a repository that was renamed answers under its new name
    repo: { ...repo, ...ownerAndName(d.full_name, repo) },
    id: Number(d.id) || 0,
    fullName: String(d.full_name ?? `${repo.owner}/${repo.name}`),
    account,
    token,
    private: d.private === true,
    defaultBranch: String(d.default_branch ?? 'main'),
    // told to those who can write to it
    ways: [
      ...(d.allow_merge_commit === false ? [] : ['merge' as const]),
      ...(d.allow_squash_merge === false ? [] : ['squash' as const]),
      ...(d.allow_rebase_merge === false ? [] : ['rebase' as const]),
    ],
    dropsBranch: d.delete_branch_on_merge === true,
    autoMerge: d.allow_auto_merge === true,
  });
  const ownerAndName = (full: unknown, repo: Repo) => {
    const [owner, name] = String(full ?? '').split('/');
    return owner && name && NAME.test(owner) && NAME.test(name)
      ? { owner, name }
      : { owner: repo.owner, name: repo.name };
  };

  const pull = (d: any): PullState => ({
    number: Number(d.number),
    url: String(d.html_url),
    state: d.merged_at || d.merged ? 'merged' : d.state === 'open' ? 'open' : 'closed',
    draft: d.draft === true,
    branch: String(d.head?.ref ?? ''),
    base: String(d.base?.ref ?? ''),
    sha: String(d.head?.sha ?? ''),
    // of an open one, it is a merge GitHub only tried
    ...((d.merged_at || d.merged) && d.merge_commit_sha ? { merged: String(d.merge_commit_sha) } : {}),
  });
  const at = (a: Access) => `repos/${a.repo.owner}/${a.repo.name}`;
  const who = (a: Access) => ({ host: a.repo.host, token: a.token });

  /** The pull requests a branch has or had, open ones first. */
  async function ofBranch(a: Access, branch: string): Promise<PullState[]> {
    const head = encodeURIComponent(`${a.repo.owner}:${branch}`);
    const r = await call(who(a), 'GET', `${at(a)}/pulls?state=all&head=${head}`);
    if (!r.ok || !Array.isArray(r.data)) throw new AiError(502, 'pr_offline', { output: r.why });
    const list = r.data.map(pull).filter((p) => p.branch === branch);
    return list.sort((x, y) => Number(y.state === 'open') - Number(x.state === 'open'));
  }

  /** The first account that sees a repository, whether it can push or not; null when none does. */
  async function reader(repo: Repo): Promise<Access | null> {
    for (const { login, active } of await accounts(repo.host)) {
      const token = await tokenOf(repo.host, login, active);
      const r = token
        ? await call({ host: repo.host, token }, 'GET', `repos/${repo.owner}/${repo.name}`)
        : { ok: false, data: null };
      if (r.ok) return accessOf(repo, login, token, r.data);
    }
    return null;
  }

  const lately = new Map<string, { a: Access; until: number }>();
  /** The account for a repository, as found a moment ago when it was: for what is asked again and again. */
  async function again(repo: Repo): Promise<Access> {
    const key = `${repo.host}/${repo.owner}/${repo.name}`.toLowerCase();
    const had = lately.get(key);
    if (had && had.until > Date.now()) return had.a;
    lately.delete(key);
    const a = await access(repo);
    lately.set(key, { a, until: Date.now() + REMEMBER });
    return a;
  }

  /** An account that sees the repository, as found a moment ago: for lists, which change nothing. */
  async function viewer(repo: Repo): Promise<Access> {
    const key = `see ${repo.host}/${repo.owner}/${repo.name}`.toLowerCase();
    const had = lately.get(key);
    if (had && had.until > Date.now()) return had.a;
    const list = await accounts(repo.host);
    if (!list.length) throw new AiError(409, repo.host === 'github.com' ? 'pr_signed_out' : 'pr_not_github');
    const a = await reader(repo);
    if (!a) throw new AiError(409, 'pr_repo_missing');
    lately.set(key, { a, until: Date.now() + REMEMBER });
    return a;
  }

  return {
    access,
    /** The same as found a moment ago, to show what would be done: `access` is asked before anything is. */
    again,
    reader,
    viewer,
    /** A question to GitHub's GraphQL; what it could answer, though it refused a part. */
    async graph(a: Access, query: string, variables: Record<string, unknown>): Promise<any> {
      const r = await call(who(a), 'POST', 'graphql', { query, variables });
      if (r.data?.data) return r.data.data;
      lately.clear();
      throw new AiError(502, 'pr_offline', { output: r.why });
    },
    /**
     * The ways a pull request can be merged into its branch: the repository's, less those its rules exclude; `queue`:
     * it goes through GitHub's own queue. What cannot be read is not taken for a yes: an administrator's merge would
     * go around it.
     */
    async waysInto(a: Access, branch: string, number: number): Promise<{ ways: MergeWay[]; queue: boolean }> {
      const query = `query($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) {
        pullRequest(number: $number) { isMergeQueueEnabled baseRef { refUpdateRule { requiresLinearHistory } } } } }`;
      const [g, r] = await Promise.all([
        call(who(a), 'POST', 'graphql', { query, variables: { owner: a.repo.owner, name: a.repo.name, number } }),
        call(who(a), 'GET', `${at(a)}/rules/branches/${encodeURIComponent(branch)}`),
      ]);
      const p = g.data?.data?.repository?.pullRequest;
      // an older GitHub Enterprise does not know the question, and has none of it
      const old = g.data?.errors?.every?.((e: any) => /doesn't exist on type/.test(String(e?.message)));
      if (!p && !old) throw new AiError(502, 'pr_offline', { output: g.why });
      // 403: a plan without them; 404: an older GitHub
      const none = r.status === 404 || (r.status === 403 && !/rate limit/i.test(r.why));
      if (!r.ok && !none) throw new AiError(502, 'pr_offline', { output: r.why });
      const rules: any[] = r.ok && Array.isArray(r.data) ? r.data : [];
      const allowed = rules.flatMap((x) =>
        x?.type === 'pull_request' && Array.isArray(x.parameters?.allowed_merge_methods)
          ? [x.parameters.allowed_merge_methods as string[]]
          : x?.type === 'required_linear_history'
            ? [['squash', 'rebase']]
            : [],
      );
      if (p?.baseRef?.refUpdateRule?.requiresLinearHistory) allowed.push(['squash', 'rebase']);
      const queue = p?.isMergeQueueEnabled === true || rules.some((x) => x?.type === 'merge_queue');
      return { ways: a.ways.filter((w) => allowed.every((list) => list.includes(w))), queue };
    },
    /** Whether an open pull request goes to a branch: deleting it would close that one. */
    async isBase(a: Access, branch: string): Promise<boolean> {
      const r = await call(who(a), 'GET', `${at(a)}/pulls?state=open&per_page=1&base=${encodeURIComponent(branch)}`);
      if (!r.ok || !Array.isArray(r.data)) throw new AiError(502, 'pr_offline', { output: r.why });
      return r.data.length > 0;
    },
    /** Whether an open pull request other than this one comes from a branch: deleting it would close that one. */
    async isHead(a: Access, branch: string, but: number): Promise<boolean> {
      const head = encodeURIComponent(`${a.repo.owner}:${branch}`);
      const r = await call(who(a), 'GET', `${at(a)}/pulls?state=open&per_page=100&head=${head}`);
      if (!r.ok || !Array.isArray(r.data)) throw new AiError(502, 'pr_offline', { output: r.why });
      return r.data.map(pull).some((p) => p.branch === branch && p.state === 'open' && p.number !== but);
    },
    /**
     * Merges a pull request while its last commit is this one. Whatever the answer, GitHub is asked whether it is
     * merged: an answer can be lost, and it can have been merged by someone just before.
     */
    async merge(a: Access, number: number, sha: string, way: MergeWay): Promise<PullState> {
      const r = await call(who(a), 'PUT', `${at(a)}/pulls/${number}/merge`, { sha, merge_method: way });
      const no = r.status >= 400 && r.status < 500;
      for (const wait of no ? [0] : [0, 1500]) {
        await new Promise((ok) => setTimeout(ok, wait));
        const now = await call(who(a), 'GET', `${at(a)}/pulls/${number}`);
        if (now.ok && pull(now.data).state === 'merged') return pull(now.data);
      }
      if (r.status === 409) throw new AiError(409, 'land_moved');
      throw new AiError(502, no ? 'land_refused' : 'land_unsure', { output: r.why });
    },
    /**
     * GitHub's own merge once its rules are met (D191), turned on while its last commit is this one, or called off
     * (`null`). False when GitHub would not: it takes only what something still holds back.
     */
    async autoMerge(a: Access, number: number, on: { sha: string; way: MergeWay } | null): Promise<boolean> {
      const p = await call(who(a), 'GET', `${at(a)}/pulls/${number}`);
      if (!p.ok) {
        if (p.status === 404) return false;
        throw new AiError(502, 'pr_offline', { output: p.why });
      }
      if (!on && !p.data.auto_merge) return true;
      const query = on
        ? `mutation($id: ID!, $sha: GitObjectID!, $way: PullRequestMergeMethod!) { enablePullRequestAutoMerge(input: { pullRequestId: $id, expectedHeadOid: $sha, mergeMethod: $way }) { pullRequest { number } } }`
        : `mutation($id: ID!) { disablePullRequestAutoMerge(input: { pullRequestId: $id }) { pullRequest { number } } }`;
      const id = p.data.node_id;
      const variables = on ? { id, sha: on.sha, way: on.way.toUpperCase() } : { id };
      const r = await call(who(a), 'POST', 'graphql', { query, variables });
      if (r.ok && !r.data?.errors?.length) return true;
      if (on && r.data?.errors?.length) return false;
      throw new AiError(502, 'pr_offline', { output: r.why });
    },
    /** A draft becomes one that can be reviewed and merged. */
    async ready(a: Access, number: number): Promise<void> {
      const p = await call(who(a), 'GET', `${at(a)}/pulls/${number}`);
      const query = `mutation($id: ID!) { markPullRequestReadyForReview(input: { pullRequestId: $id }) { pullRequest { isDraft } } }`;
      const r = p.ok ? await call(who(a), 'POST', 'graphql', { query, variables: { id: p.data.node_id } }) : p;
      if (!r.ok || r.data?.errors?.length) throw new AiError(502, 'land_refused', { output: r.why });
    },
    /** A pull request with its checks, reviews and clashes (D183); null when it is not there any more. */
    async follow(repo: Repo, number: number): Promise<Follow | null> {
      const a = await again(repo);
      const variables = { owner: a.repo.owner, name: a.repo.name, number };
      const r = await call(who(a), 'POST', 'graphql', { query: FOLLOW_QUERY, variables });
      // some of it can be refused to a token, the rest is still an answer
      const found = readFollow(r.data?.data);
      if (found) {
        let page = r.data.data.repository.pullRequest.commits?.nodes?.at(-1)?.commit?.statusCheckRollup?.contexts;
        for (let n = 0; n < 9 && page?.pageInfo?.hasNextPage; n++) {
          const { number: _number, ...where } = variables;
          const more = { ...where, sha: found.pull.sha, after: page.pageInfo.endCursor };
          const next = await call(who(a), 'POST', 'graphql', { query: CHECKS_QUERY, variables: more });
          const got = next.data?.data?.repository?.object?.statusCheckRollup?.contexts;
          if (!got) break;
          page = got;
          found.checks.push(...readChecks(page));
          found.partial = page.pageInfo?.hasNextPage === true;
        }
        return found;
      }
      const missing = r.data?.errors?.some?.((e: any) => e?.type === 'NOT_FOUND');
      if (missing || (r.ok && r.data?.data)) return null;
      lately.clear();
      throw new AiError(502, 'pr_offline', { output: r.why });
    },
    /** What a check says of its failure: its log when GitHub Actions ran it, the lines it marked otherwise. */
    async checkLog(repo: Repo, id: number, actions: boolean): Promise<string | null> {
      const a = await again(repo);
      if (actions) {
        const ask = (more: string[]) =>
          run(['api', '--hostname', a.repo.host, ...more, `${at(a)}/actions/jobs/${id}/logs`], a.token, a.repo.host);
        // a log has colours, which gh keeps to itself unless told; an older one does not know the word
        const first = await ask(['--allow-escape-sequences']);
        const r = first.code !== 0 && /unknown flag/i.test(first.err) ? await ask([]) : first;
        return r.code === 0 && r.out.trim() ? without(r.out, a.token) : null;
      }
      const r = await call(who(a), 'GET', `${at(a)}/check-runs/${id}/annotations?per_page=50`);
      if (!r.ok || !Array.isArray(r.data) || !r.data.length) return null;
      return r.data
        .map(
          (x: any) =>
            `${x.path}:${x.start_line} ${x.annotation_level}: ${[x.title, x.message].filter(Boolean).join(': ')}`,
        )
        .join('\n');
    },
    address,
    ofBranch,
    /** A pull request as it stands; null when it is not there any more. */
    async read(a: Access, number: number): Promise<PullState | null> {
      const r = await call(who(a), 'GET', `${at(a)}/pulls/${number}`);
      if (r.ok) return pull(r.data);
      if (r.status === 404) return null;
      throw new AiError(502, 'pr_offline', { output: r.why });
    },
    /**
     * Opens a pull request for a branch just made. Unless GitHub says yes, one that is open for it already is
     * looked for: its answer was lost, or it was there first. `pr_unsure` when even that cannot be told.
     */
    async open(
      a: Access,
      pr: { branch: string; base: string; title: string; body: string; draft: boolean },
    ): Promise<PullState> {
      const { branch: head, ...rest } = pr;
      const r = await call(who(a), 'POST', `${at(a)}/pulls`, { head, ...rest });
      if (r.ok && r.data?.number) return pull(r.data);
      const no = r.status >= 400 && r.status < 500;
      for (const wait of no ? [0] : [0, 1500]) {
        await new Promise((ok) => setTimeout(ok, wait));
        const list = await ofBranch(a, head).catch(() => null);
        if (list?.[0]?.state === 'open') return list[0];
        if (!list && no) throw new AiError(502, 'pr_unsure', { output: r.why });
      }
      throw new AiError(502, no ? 'pr_refused' : 'pr_unsure', { output: r.why });
    },
  };
}
export type Github = ReturnType<typeof createGithub>;
