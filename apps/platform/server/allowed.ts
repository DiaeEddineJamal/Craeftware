/*
 * The commands Claude Code runs without a question (DECISIONS.md D136, D204): those a project's list begins with, and
 * the project's own check and setup commands. Any other is asked of the person, who may allow it for good. What is
 * decided here is only ever a yes: anything not understood for certain is asked.
 */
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
  const parts = plain.split(/&&|\|\||;|\|/).map((p) => p.trim().replace(/ +/g, ' '));
  return parts.every(Boolean) ? parts : null;
}
const harmless = (part: string) => TRIMS.test(part) || INSIDE.test(part);
/** Options that have git write a file, or read one outside the repository, even where a list says `git diff`. */
const GIT_FILES = /^git .*(?:^| )--(?:ou|no-i)/;
const begins = (part: string, with_: string) => part === with_ || part.startsWith(`${with_} `);

/** Whether every command of a line is allowed already. */
export function isAllowed(line: string, allowed: string[]): boolean {
  const parts = partsOf(line);
  if (!parts || parts.some((p) => GIT_FILES.test(p))) return false;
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
