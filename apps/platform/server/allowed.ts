/*
 * The commands Claude Code runs without a question (DECISIONS.md D136, D204): those a project's list begins with, and
 * the project's own check and setup commands. Any other is asked of the person, who may allow it for good. What is
 * decided here is only ever a yes: anything not understood for certain is asked.
 */
import path from 'node:path';
import { ALLOWED_COMMAND } from './forge-settings.js';

/** What a shell would read as more than words: a substitution, a redirection, a second line, a command left running. */
const SHELL = /[\n\r`$<>(){}%^!]|(?<!&)&(?!&)/;
/** Where output goes, which changes nothing. */
const QUIET = / *(?:2>&1|[12]?>\/dev\/null)(?= |$)/g;
/**
 * What only shortens or picks in the output of the command before it: a fixed set of options, one pattern for grep, and
 * never a file. More would read elsewhere (`grep -r`), write (`sort -o`) or run a program (`sort --compress-program`).
 */
const TRIMS =
  /^(?:(?:tail|head)(?: -(?:[nc] ?)?\d+)?|wc(?: -[lwc]+)?|sort(?: -[nrufhV]+)*|uniq(?: -[cdui]+)*|grep(?: -[ivEFcnowx]+| -[ABCm] ?\d+)* (?:"(?!-)[^"\\]*"|'(?!-)[^']*'|\w[\w.*-]*))$/;
/** A folder inside the one it is in. */
const INSIDE = /^cd +(?!\/|-|~)(?!.*\.\.)[\w.\-/]+$/;

/** The commands of a line, one by one; null when it is not a plain chain of them. */
function partsOf(line: string): string[] | null {
  const plain = line.trim().replace(QUIET, '');
  if (!plain || SHELL.test(plain)) return null;
  const parts = plain.split(/&&|\|\||;|\|/).map((p) => p.trim().replace(/[ \t]+/g, ' '));
  return parts.every(Boolean) ? parts : null;
}
const harmless = (part: string) => TRIMS.test(part) || INSIDE.test(part);
/** Options that have git write a file, or read one outside the repository, even where a list says `git diff`. */
const GIT_FILES = /^git .*(?:^| )--(?:ou|no-i)/;
/** The same words as git gets them: a shell takes the quotes and the backslashes away first. */
const asGit = (part: string) => part.replace(/["'\\]/g, '');
const begins = (part: string, with_: string) => part === with_ || part.startsWith(`${with_} `);

/** Whether every command of a line is allowed already. */
export function isAllowed(line: string, allowed: string[]): boolean {
  const parts = partsOf(line);
  if (!parts || parts.some((p) => GIT_FILES.test(asGit(p)))) return false;
  // something of it was allowed: `cd x` alone needs no one's word, and is not ours to give
  return parts.some((p) => !harmless(p)) && parts.every((p) => harmless(p) || allowed.some((a) => begins(p, a)));
}

/** Tools whose next word says what they do. */
const TOOLS =
  /^(?:npm|pnpm|yarn|bun|cargo|go|dotnet|composer|make|(?:\.\/)?mvnw?|(?:\.\/)?gradlew?|node|python3?|php|ng|nx|turbo)$/;
/** Tools that do one thing to the project. */
const ALONE = /^(?:tsc|eslint|prettier|vitest|jest|pytest|ruff|phpunit)$/;
/** What runs a package's program, with its name next. */
const FETCHES = /^(?:npx|(?:npm|pnpm|yarn|bun) (?:exec|x|dlx))$/;
/** Words after which the one that matters comes next: `npm run build`, `python -m pytest`, `php artisan test`. */
const THEN = /^(?:run|run-script|-m|artisan)$/;
/** What runs a file of the project: kept with that file. */
const SCRIPTS = /^(?:tsx|ts-node)$/;
/** What would run anything at all. */
const RUNNERS =
  /^(?:sh|bash|zsh|cmd|powershell|pwsh|node|python3?|deno|bun|shx|cross-env|dotenv|env-cmd|concurrently|npm|pnpm|yarn|npx|explore)$/;
/** What leaves the project, or cannot be taken back: looked at each time, whatever runs it. */
const NEVER =
  /^(?:publish|unpublish|deploy|release|login|logout|token|owner|access|config|link|rimraf|del-cli|reset|push|drop|destroy|delete)$/;
/** Git's own reading, which writes no file and reads no other. */
const READS = /^git (?:status|blame)$/;
const isOption = (word: string) => word.startsWith('-');

/** The start of a command worth allowing for good; null for one that should be looked at each time. */
function startOf(part: string): string | null {
  const words = part.split(' ');
  const end = words.findIndex((w, i) => i > 0 && w !== '-m' && (isOption(w) || /[./"']/.test(w)));
  // the words that say what is done, before any option or file; `npm run deploy:prod` deploys too
  const says = words.slice(1, end < 0 ? undefined : end).flatMap((w) => w.split(/[:_-]/));
  if (says.some((w) => NEVER.test(w)) || words.slice(0, 4).some((w) => /^(?:rimraf|del-cli)$/.test(w))) return null;
  const start = shortest(words);
  // a file elsewhere is not the project's
  if (!start || /\.\.|^[/~]|^[A-Za-z]:\//.test(start.split(' ').at(-1)!)) return null;
  return ALLOWED_COMMAND.test(start) ? start : null;
}

/** The fewest words that say what a command does. */
function shortest(words: string[]): string | null {
  const [tool = '', next = ''] = words;
  if (READS.test(`${tool} ${next}`)) return `${tool} ${next}`;
  if (ALONE.test(tool)) return tool;
  const by = [1, 2].find((n) => FETCHES.test(words.slice(0, n).join(' ')));
  if (by) {
    const [program = '', first = ''] = words.slice(by);
    const run = words.slice(0, by).join(' ');
    if (!program || isOption(program) || RUNNERS.test(program)) return null;
    if (ALONE.test(program)) return `${run} ${program}`;
    // the program alone would allow all it can do: with what it is asked, which must be a word, or its script
    if (!first || isOption(first) || (/[./]/.test(first) && !SCRIPTS.test(program))) return null;
    return `${run} ${program} ${first}`;
  }
  if (!TOOLS.test(tool) || !next) return null;
  if (THEN.test(next)) return words[2] && !isOption(words[2]) ? `${tool} ${next} ${words[2]}` : null;
  // an option there would allow anything after it: node -e, python -c; and `yarn node` is node
  return isOption(next) || RUNNERS.test(next) || SCRIPTS.test(next) ? null : `${tool} ${next}`;
}

/** What "always allow" would add for a line: nothing when some of it cannot be allowed for good. */
export function startsToAllow(line: string, allowed: string[]): string[] {
  const parts = partsOf(line);
  if (!parts) return [];
  const missing = parts.filter((p) => !harmless(p) && !allowed.some((a) => begins(p, a)));
  const starts = missing.map(startOf);
  return starts.every((s): s is string => !!s) ? [...new Set(starts)] : [];
}

type Commands = { allowedCommands: string[]; checkCommand: string; setupCommand: string };
/**
 * Every start allowed in a project: its list, and its own check and setup commands, but when it only reads (D202):
 * these write.
 */
export function allowedIn(p: Commands, permission?: string): string[] {
  if (permission === 'read') return p.allowedCommands;
  const own = [p.checkCommand, p.setupCommand].flatMap((c) => partsOf(c) ?? []).filter((c) => ALLOWED_COMMAND.test(c));
  return [...new Set([...p.allowedCommands, ...own.filter((c) => !harmless(c))])];
}
/** Whether a line is the project's own check or setup command, word for word, whatever is in it. */
export const isOwn = (line: string, p: Commands) =>
  [p.checkCommand, p.setupCommand].some((c) => !!c.trim() && c.trim() === line.trim());

/**
 * What only shows files on Windows, where Codex reads through PowerShell and knows none of it as harmless (D208): it
 * would ask before each file it opens. A yes runs a line outside Codex's sandbox, so only what is understood word by
 * word gets one: a command of these, options of these, and paths of the folder.
 */
const CMDLETS =
  /^(?:get-childitem|gci|ls|dir|get-content|gc|cat|type|select-string|sls|get-item|gi|test-path|get-location|gl|pwd|measure-object|select-object|sort-object)$/i;
const GIT = /^(?:status|diff|log|show|ls-files|rev-parse)$/;
const OPTIONS: Record<'cmdlet' | 'rg' | 'git', RegExp> = {
  // PowerShell's own take their value apart: `-Path:x` is asked
  cmdlet: /^-[A-Za-z]+$/,
  rg: /^(?:-[nilSwFcvoUHe]+|-[ABCm]\d*|-[gt]|--(?:files|files-with-matches|hidden|line-number|ignore-case|smart-case|word-regexp|fixed-strings|count|no-heading|glob|type|max-count|context|sort))$/,
  git: /^(?:-s|-p|-n|-\d+|--|--(?:short|stat|oneline|name-only|name-status|cached|staged|porcelain|show-toplevel|abbrev-ref|no-color))$/,
};
/** Another folder, a drive, another computer, or what is no file at all (`env:`, `HKCU:`). */
const ELSEWHERE = /\.\.|~|\w:|(?:^|[=,])[\\/]/;
/** Quotes a keyboard does not write, which PowerShell takes for its own; and white space that is not a space. */
const ODD = /[\u2018-\u201f]|[^\S ]/;
/** A word, or one text in quotes, whole: a quote inside a word would make it another word than it seems. */
const WORD = /'([^']*)'|"([^"$`]*)"|([^\s'"|;]+)|([|;])/y;

/** Whether a line only shows what is in a folder, run from it: nothing written, run, or read elsewhere. */
export function onlyReads(line: string, folder: string): boolean {
  if (ODD.test(line)) return false;
  const root = path.resolve(folder).toLowerCase().replace(/\//g, '\\');
  /** A full path in the folder, as one from it. */
  const local = (w: string) => {
    const x = w.toLowerCase().replace(/\//g, '\\');
    return x === root ? '.' : x.startsWith(`${root}\\`) ? w.slice(root.length + 1) : w;
  };
  const parts: { word: string; quoted: boolean }[][] = [[]];
  WORD.lastIndex = 0;
  for (let at = 0; at < line.length;) {
    while (line[at] === ' ') at++;
    if (at === line.length) break;
    WORD.lastIndex = at;
    const m = WORD.exec(line);
    if (!m) return false;
    at = WORD.lastIndex;
    if (m[4]) {
      parts.push([]);
      continue;
    }
    // the next word starts after a space
    if (at < line.length && !/[ |;]/.test(line[at]!)) return false;
    const quoted = m[3] === undefined;
    const word = m[1] ?? m[2] ?? m[3]!;
    if (!quoted && (SHELL.test(word) || /[&@#*]{2}|^[&@#]/.test(word))) return false;
    parts.at(-1)!.push({ word: local(word), quoted });
  }
  return parts.every(([first, ...words]) => {
    if (!first || first.quoted) return false;
    const git = first.word === 'git' && !!words[0] && !words[0].quoted && GIT.test(words[0].word);
    const kind = git ? 'git' : first.word === 'rg' ? 'rg' : CMDLETS.test(first.word) ? 'cmdlet' : null;
    if (!kind) return false;
    return words
      .slice(git ? 1 : 0)
      .every(({ word, quoted }) =>
        word.startsWith('-') ? !quoted && OPTIONS[kind].test(word) : !ELSEWHERE.test(word) && !/\s-/.test(word),
      );
  });
}
