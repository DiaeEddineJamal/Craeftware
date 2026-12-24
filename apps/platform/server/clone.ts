/*
 * Importing a project from its GitHub link (DECISIONS.md D182): cloned into the projects folder over HTTPS, as
 * the signed-in `gh` account that can see it, or as the computer's own git would when none does (a public
 * repository, another host). The link is rebuilt from its parts, so a password someone left in it goes nowhere.
 */
import fs from 'node:fs';
import path from 'node:path';
import { AiError } from './ai.js';
import { parseRemote, type Github, type Repo } from './github.js';
import type { Log } from './jobs.js';
import { reach, sshHost } from './pull-request.js';

/**
 * The repository a person's link means: a page of it (the code, an issue, a branch), its git address, the
 * `git clone …` line copied from somewhere, or owner/name. Null for anything else.
 */
export function repoOf(text: string): Repo | null {
  const s = text.trim().replace(/^git\s+clone\s+/i, '');
  if (/\s/.test(s)) return null;
  // GitHub's owners have no dot, so this is never a host
  if (/^[\w-]+\/[\w.-]+$/.test(s)) return parseRemote(`https://github.com/${s}`);
  const web = /^(?:https?:\/\/)?(?:[^@/]+@)?((?:[\w-]+\.)+[a-z]{2,})\/([^/?#]+)\/([^/?#]+)(?:\/([^/?#]+))?/i.exec(s);
  if (web) {
    const host = web[1]!.toLowerCase().replace(/^www\./, '');
    // elsewhere a third part can be the project itself (GitLab's groups in groups): not taken for a page of the second
    if (host !== 'github.com' && web[4] && !PAGES.has(web[4])) return null;
    return parseRemote(`https://${host}/${web[2]}/${web[3]}`);
  }
  const ssh = parseRemote(s);
  return ssh?.ssh ? ssh : null;
}
/** The pages of a repository a link can lead to, GitLab's under a dash. */
const PAGES = new Set([
  '-',
  'tree',
  'blob',
  'commit',
  'commits',
  'issues',
  'pull',
  'pulls',
  'releases',
  'actions',
  'wiki',
]);

/** Moves a folder; Windows refuses for a moment while an antivirus still reads what was just written. */
async function moveTo(from: string, to: string) {
  for (let n = 0; ; n++)
    try {
      return fs.renameSync(from, to);
    } catch (e) {
      if (fs.existsSync(to)) throw new AiError(409, 'folder_exists');
      if (n === 20) throw e;
      await new Promise((r) => setTimeout(r, 250));
    }
}

/**
 * Clones it, then puts it at its place, which nothing may hold by then. The work is done in a folder of its own
 * beside it: whatever happens, only that one is ever removed.
 */
export async function cloneRepo(gh: Github, link: Repo, folder: string, log: Log): Promise<void> {
  const parent = path.dirname(folder);
  fs.mkdirSync(parent, { recursive: true });
  // the host of an SSH address can be a name of ~/.ssh/config
  const alias = link.ssh && link.host !== 'github.com' ? await sshHost(link.host) : null;
  const repo = alias ? { ...link, host: alias } : link;
  // no gh, no account, GitHub not answering: git is tried as the computer has it, and says what is wrong
  const as = await gh.reader(repo).catch(() => null);
  const url = gh.address(as?.repo ?? repo);
  const work = fs.mkdtempSync(path.join(parent, '.import-'));
  const into = path.join(work, path.basename(folder));
  try {
    const how = ['--progress', '--no-recurse-submodules', '--origin', 'origin'];
    // Windows stops at 260 characters otherwise; kept in the clone's own settings
    if (process.platform === 'win32') how.push('--config', 'core.longpaths=true');
    // stopped after a long silence, not after a time: a large repository takes what it takes
    const r = await reach(parent, as, url, ['clone', ...how, '--', url, into], log, true);
    if (r.ok) {
      // an empty folder may be there; one that is not empty stays, and the move is refused
      if (fs.existsSync(folder) && !fs.readdirSync(folder).length) fs.rmdirSync(folder);
      if (fs.existsSync(folder)) throw new AiError(409, 'folder_exists');
      return await moveTo(into, folder);
    }
    // the reasons git gives, never its counters ("403/1300")
    const why = r.out
      .split('\n')
      .filter((l) => /^(fatal|error|warning|remote):?.*[a-z]/i.test(l) && !/\d%|\d+\/\d+/.test(l));
    const said = (x: RegExp) => why.some((l) => x.test(l));
    const files = /checkout failed|unable to checkout|invalid path|filename too long|cannot create/i;
    const hidden =
      /not found|could not read username|authentication failed|access denied|error: 40[13]|prompts disabled/i;
    const offline = /could not resolve host|unable to access|failed to connect|timed out|early eof|disconnect/i;
    const code = said(files)
      ? 'clone_files'
      : said(hidden)
        ? 'clone_hidden'
        : said(offline) || r.code === null
          ? 'clone_offline'
          : 'clone_failed';
    throw new AiError(502, code, { output: r.out });
  } finally {
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
