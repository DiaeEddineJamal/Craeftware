/*
 * GitHub, through the `gh` the person is signed in with on this computer (DECISIONS.md D179): which repository
 * a project's remote is, which of the signed-in accounts can push to it, and calls to its API. FrescoKit never
 * asks for or keeps a token: `gh` gives it when one is needed, it goes to `gh` and `git` in their environment
 * only, and it is taken out of anything they print before the page sees it.
 */
import { spawn } from 'node:child_process';
import { AiError } from './ai.js';

export type Repo = { host: string; owner: string; name: string };
export type Access = {
  repo: Repo;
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
  return /^[\w.-]+$/.test(host) ? { host, owner: m[2]!, name: m[3]! } : null;
}

/** The HTTPS address of a repository: pushed to and fetched from with the account's token, however the remote is. */
export const addressOf = (r: Repo) => `https://${r.host}/${r.owner}/${r.name}.git`;

/** Takes a token out of what a program printed. */
export const without = (text: string, token: string) => (token ? text.split(token).join('***') : text);

type Said = { code: number | null; out: string; err: string; missing: boolean };

export function createGithub(gh: string[] = ['gh']) {
  function run(args: string[], token = '', host = '', input?: string): Promise<Said> {
    return new Promise((resolve) => {
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        GH_PROMPT_DISABLED: '1',
        NO_COLOR: '1',
        GH_NO_UPDATE_NOTIFIER: '1',
      };
      delete env.GH_FORCE_TTY;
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

  /** The accounts signed in on a host, the active one first. */
  async function accounts(host: string): Promise<{ login: string; active: boolean }[]> {
    const r = await run(['auth', 'status', '--hostname', host, '--json', 'hosts']);
    if (r.missing) throw new AiError(409, 'pr_no_gh');
    let list: { login?: string; active?: boolean; state?: string }[] = [];
    try {
      list = JSON.parse(r.out).hosts?.[host] ?? [];
    } catch {
      // an older gh, without --json: its active account, whoever it is
      const me = await run(['api', 'user', '--hostname', host, '--jq', '.login']);
      if (me.code === 0 && me.out.trim()) list = [{ login: me.out.trim(), active: true }];
    }
    return list
      .filter((a) => !!a.login && (a.state === undefined || a.state === 'success'))
      .map((a) => ({ login: a.login!, active: !!a.active }))
      .sort((a, b) => Number(b.active) - Number(a.active));
  }

  async function tokenOf(host: string, login: string): Promise<string> {
    const r = await run(['auth', 'token', '--hostname', host, '--user', login]);
    if (r.code === 0 && r.out.trim()) return r.out.trim();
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
    let offline = '';
    for (const { login } of list) {
      const token = await tokenOf(repo.host, login);
      if (!token) continue;
      const r = await call({ host: repo.host, token }, 'GET', `repos/${repo.owner}/${repo.name}`);
      if (!r.ok) {
        if (!r.status) offline = r.why;
        continue;
      }
      seen = true;
      if (r.data?.archived) throw new AiError(409, 'pr_archived');
      if (r.data?.permissions?.push !== true) continue;
      return {
        // a repository that was renamed answers under its new name
        repo: { ...repo, ...ownerAndName(r.data.full_name, repo) },
        fullName: String(r.data.full_name ?? `${repo.owner}/${repo.name}`),
        account: login,
        token,
        private: r.data.private === true,
        defaultBranch: String(r.data.default_branch ?? 'main'),
      };
    }
    if (offline && !seen) throw new AiError(502, 'pr_offline', { output: offline });
    throw new AiError(409, seen ? 'pr_no_push' : 'pr_repo_missing');
  }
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
  });
  const at = (a: Access) => `repos/${a.repo.owner}/${a.repo.name}`;
  const who = (a: Access) => ({ host: a.repo.host, token: a.token });

  return {
    access,
    /** A pull request as it stands; null when it is not there any more. */
    async read(a: Access, number: number): Promise<PullState | null> {
      const r = await call(who(a), 'GET', `${at(a)}/pulls/${number}`);
      if (r.ok) return pull(r.data);
      if (r.status === 404) return null;
      throw new AiError(502, 'pr_offline', { output: r.why });
    },
    /** Opens a pull request. When the answer got lost, the one made meanwhile is found by its branch. */
    async open(
      a: Access,
      pr: { branch: string; base: string; title: string; body: string; draft: boolean },
    ): Promise<PullState> {
      const { branch: head, ...rest } = pr;
      const r = await call(who(a), 'POST', `${at(a)}/pulls`, { head, ...rest });
      if (r.ok && r.data?.number) return pull(r.data);
      const made = await call(
        who(a),
        'GET',
        `${at(a)}/pulls?state=all&head=${encodeURIComponent(`${a.repo.owner}:${head}`)}`,
      );
      if (made.ok && Array.isArray(made.data) && made.data[0]?.number) return pull(made.data[0]);
      throw new AiError(502, 'pr_refused', { output: r.why, unsure: !r.status || !made.ok });
    },
  };
}
export type Github = ReturnType<typeof createGithub>;
