/*
 * GitHub, through the `gh` the person is signed in with on this computer (DECISIONS.md D179): which repository
 * a project's remote is, which of the signed-in accounts can push to it, and calls to its API. FrescoKit never
 * asks for or keeps a token: `gh` gives it when one is needed, it goes to `gh` and `git` in their environment
 * only, and it is taken out of anything they print before the page sees it.
 */
import { spawn } from 'node:child_process';
import { AiError } from './ai.js';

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
};
export type PullState = {
  number: number;
  url: string;
  state: 'open' | 'merged' | 'closed';
  draft: boolean;
  branch: string;
  base: string;
  /** Its last commit. */
  sha: string;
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

  return {
    access,
    reader,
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
