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
import { reach } from './pull-request.js';

/**
 * The repository a person's link means: a page of it (the code, an issue, a branch), its git address, the
 * `git clone …` line copied from somewhere, or owner/name. Null for anything else.
 */
export function repoOf(text: string): Repo | null {
  const s = text.trim().replace(/^git\s+clone\s+/i, '');
  if (/\s/.test(s)) return null;
  // GitHub's owners have no dot, so this is never a host
  if (/^[\w-]+\/[\w.-]+$/.test(s)) return parseRemote(`https://github.com/${s}`);
  const web = /^(?:https?:\/\/)?(?:[^@/]+@)?((?:[\w-]+\.)+[a-z]{2,})\/([^/?#]+)\/([^/?#]+)/i.exec(s);
  if (web) return parseRemote(`https://${web[1]!.replace(/^www\./i, '')}/${web[2]}/${web[3]}`);
  const ssh = parseRemote(s);
  return ssh?.ssh ? { host: ssh.host, owner: ssh.owner, name: ssh.name } : null;
}

/** Clones it into a new or empty folder; what was made is taken away again when it fails. */
export async function cloneRepo(gh: Github, repo: Repo, folder: string, log: Log): Promise<void> {
  const parent = path.dirname(folder);
  fs.mkdirSync(parent, { recursive: true });
  // no gh, no account, GitHub not answering: git is tried as the computer has it, and says what is wrong
  const as = await gh.reader(repo).catch(() => null);
  const url = gh.address(as?.repo ?? repo);
  const how = ['--progress', '--no-recurse-submodules', '--origin', 'origin'];
  const r = await reach(parent, as, url, ['clone', ...how, '--', url, folder], log);
  if (r.ok) return;
  // git empties the folder itself, unless it was stopped midway
  fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
  const hidden = /not found|could not read username|authentication failed|access denied|403|terminal prompts disabled/i;
  const offline = /could not resolve host|unable to access|failed to connect|timed out/i;
  const code = hidden.test(r.out) ? 'clone_hidden' : offline.test(r.out) ? 'clone_offline' : 'clone_failed';
  throw new AiError(502, code, { output: r.out });
}
