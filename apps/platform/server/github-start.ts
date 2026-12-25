/*
 * A conversation started from GitHub (DECISIONS.md D185): the open issues and pull requests of a project's
 * repository, and what the AI gets of the one picked. Others wrote it: it goes to the AI in a file that says so, and
 * never into the person's own request.
 */
import { AiError } from './ai.js';
import { gitIn } from './commit.js';
import { parseRemote, type Github } from './github.js';
import { cleanText, FROM_OTHERS, isKnown, oneLine } from './pull-follow.js';
import { fetchBranch, home, rulesAllow, type SavedPull } from './pull-request.js';

export type OpenItem = {
  kind: 'issue' | 'pull';
  number: number;
  title: string;
  url: string;
  author: string;
  updatedAt: string;
  labels: string[];
  comments: number;
  draft: boolean;
  /** From a copy of the repository on another account: its branch is not one that can be carried on here. */
  fork: boolean;
};
/** What a conversation keeps of where it came from. */
export type From = Pick<OpenItem, 'kind' | 'number' | 'title' | 'url'>;

const SHARED = `number title url updatedAt author { login } comments { totalCount } labels(first: 6) { nodes { name } }`;
/** A list of one kind refuses the other's name in its question. */
const OF = {
  issue: `... on Issue { ${SHARED} }`,
  pull: `... on PullRequest { ${SHARED} isDraft isCrossRepository }`,
};
const FIELDS = `__typename ${OF.issue} ${OF.pull}`;
/** Without words, the list itself: GitHub's search learns of a new one a little later. */
export const LIST_QUERY = (kind: OpenItem['kind']) => `query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    list: ${kind === 'issue' ? 'issues' : 'pullRequests'}(first: 40, states: OPEN, orderBy: { field: UPDATED_AT, direction: DESC }) {
      nodes { __typename ${OF[kind]} }
    }
  }
}`;
export const SEARCH_QUERY = `query($words: String!) { list: search(type: ISSUE, first: 40, query: $words) { nodes { ${FIELDS} } } }`;
export const ITEM_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) { item: issueOrPullRequest(number: $number) { ${FIELDS}
    ... on Issue { state body authorAssociation said: comments(last: 40) { totalCount nodes { author { login } authorAssociation body isMinimized } } }
    ... on PullRequest { state body authorAssociation headRefName baseRefName
      said: comments(last: 40) { totalCount nodes { author { login } authorAssociation body isMinimized } } }
  } }
}`;

const nodes = (x: any): any[] => (Array.isArray(x?.nodes) ? x.nodes.filter(Boolean) : []);
function readItem(n: any): OpenItem | null {
  if (!n?.number || !/^https?:\/\//.test(String(n.url))) return null;
  return {
    kind: n.__typename === 'PullRequest' ? 'pull' : 'issue',
    ...{ number: Number(n.number), title: oneLine(n.title), url: String(n.url) },
    ...{ author: String(n.author?.login ?? 'ghost'), updatedAt: String(n.updatedAt ?? '') },
    labels: nodes(n.labels).map((l) => oneLine(l.name)),
    ...{ comments: Number(n.comments?.totalCount) || 0, draft: !!n.isDraft, fork: !!n.isCrossRepository },
  };
}

/** The number a person means: "12", "#12", or a link to one of this repository. */
export function numberIn(text: string, fullName: string): number | null {
  const s = text.trim();
  const bare = /^#?(\d{1,9})$/.exec(s)?.[1];
  if (bare) return Number(bare);
  const m = /^(https?:\/\/[^/]+\/[^/]+\/[^/]+)\/(?:issues|pull)\/(\d{1,9})(?:[/?#].*)?$/i.exec(s);
  const repo = m && parseRemote(m[1]!);
  if (!repo) return null;
  if (`${repo.owner}/${repo.name}`.toLowerCase() !== fullName.toLowerCase()) throw new AiError(400, 'gh_other_repo');
  return Number(m[2]);
}

export async function openItems(
  gh: Github,
  root: string,
  kind: OpenItem['kind'],
  text: string,
): Promise<{ repo: string; items: OpenItem[] }> {
  const { repo } = await home(root);
  const a = await gh.viewer(repo);
  const where = { owner: a.repo.owner, name: a.repo.name };
  const number = numberIn(text, a.fullName);
  let found: any[];
  if (number) found = [(await gh.graph(a, ITEM_QUERY, { ...where, number }))?.repository?.item];
  else if (text.trim()) {
    // words only: a person's text is not a way to search elsewhere, nor for closed ones
    const words = text
      .replace(/["\\]/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => `"${w}"`)
      .join(' ')
      .slice(0, 200);
    const asked = `repo:${where.owner}/${where.name} is:open is:${kind === 'issue' ? 'issue' : 'pr'} sort:updated-desc ${words}`;
    found = nodes((await gh.graph(a, SEARCH_QUERY, { words: asked }))?.list);
  } else found = nodes((await gh.graph(a, LIST_QUERY(kind), where))?.repository?.list);
  const items = found.filter((n) => !n?.state || n.state === 'OPEN').map(readItem);
  return { repo: a.fullName, items: items.filter((x): x is OpenItem => !!x) };
}

/** The issue or pull request picked, read whole: for the conversation, and the AI's file. */
export async function pickItem(
  gh: Github,
  root: string,
  number: number,
): Promise<{ from: From; pull: SavedPull | null; file: { name: string; text: string } }> {
  const at = await home(root);
  const seen = await gh.viewer(at.repo);
  const n = (await gh.graph(seen, ITEM_QUERY, { owner: seen.repo.owner, name: seen.repo.name, number }))?.repository
    ?.item;
  const item = readItem(n);
  if (!item || n.state !== 'OPEN') throw new AiError(409, 'gh_not_open');
  let pull: SavedPull | null = null;
  if (item.kind === 'pull') {
    if (item.fork) throw new AiError(409, 'gh_fork');
    // the AI's copy is one of the whole repository
    if (at.prefix) throw new AiError(409, 'gh_subfolder');
    const a = await gh.access(at.repo);
    const state = await gh.read(a, number);
    if (state?.state !== 'open') throw new AiError(409, 'gh_not_open');
    const url = gh.address(a.repo);
    const git = gitIn(at.top);
    await rulesAllow(git, url);
    const head = await fetchBranch(at.top, at.remote, a, url, state.branch);
    const base = await fetchBranch(at.top, at.remote, a, url, state.base);
    const from = head && base ? (await git(['merge-base', head, base])).text : '';
    if (!head || !from) throw new AiError(409, 'pr_gone');
    pull = {
      ...{ ...state, sha: head, repo: a.repo, repoId: a.id, fullName: a.fullName, account: a.account },
      ...{ head, from, own: {} },
    };
  }
  const { kind, title, url } = item;
  return {
    from: { kind, number, title, url },
    pull,
    file: { name: `${kind === 'issue' ? 'issue' : 'pull-request'}-${number}.txt`, text: fileOf(item, n) },
  };
}

function fileOf(item: OpenItem, n: any): string {
  const what = item.kind === 'issue' ? 'Issue' : 'Pull request';
  const by = (c: any) =>
    `${String(c.author?.login ?? 'ghost')}${isKnown(c.authorAssociation) ? '' : ' (not of this repository)'} wrote:`;
  const quoted = (x: unknown, max: number) => cleanText(x, max).replace(/^/gm, '> ');
  const said = nodes(n.said).filter((c) => !c.isMinimized && cleanText(c.body, 10));
  const more = item.comments - nodes(n.said).length;
  return [
    FROM_OTHERS,
    `${what} ${item.number}: ${item.title}${item.labels.length ? `\nLabels: ${item.labels.join(', ')}` : ''}`,
    `${by(n)}\n${quoted(n.body, 40_000) || '> (nothing)'}`,
    more > 0 ? `(${more} earlier comments are not here.)` : '',
    ...said.map((c) => `${by(c)}\n${quoted(c.body, 8000)}`),
  ]
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 200_000);
}

/** Said to the AI in every request of a conversation that carries on a pull request. Names of others', as data. */
export const pullRule = (
  p: Pick<SavedPull, 'number' | 'branch' | 'base'>,
  /** What it started from, as a tree without what the copy leaves out: a diff with it shows no secret. */
  tree: string | null,
) =>
  `This conversation carries on pull request ${p.number}, open on the branch ${JSON.stringify(p.branch)}, which goes to ${JSON.stringify(p.base)}. Your folder holds that branch, not the project as the person has it on their computer, which is what project_run shows. ${tree ? `\`git diff ${tree}\` shows all the pull request changes, yours included. ` : ''}The person sends your changes to it from Sinopis; project_pull brings what others added to it since.\n\n`;
