/*
 * The Atelier's choices (DECISIONS.md D115): the models each CLI offers with their effort levels, and
 * the skills installed for each. Everything the person picks is checked against these lists before it
 * reaches a command line: a model or effort is never free text.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type ModelChoice = {
  id: string;
  label: string;
  efforts: string[];
  defaultEffort: string | null;
  contextWindow?: number;
  /** Has a fast tier (Claude's fast mode, Codex's priority tier). */
  fast?: boolean;
  /** Claude Code's alias for it, on its family's newest version: a pick saved as "opus" is this one (D175). */
  alias?: string;
  /** Out, but for a newer Claude Code than the one here: the version it needs (D176). Shown, never run. */
  needs?: string;
};
export type Skill = { name: string; description: string };

const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
/** Claude Code's aliases always mean its latest models (`claude --help`); offered only without versions (D175). */
const CLAUDE_MODELS: ModelChoice[] = [
  { id: 'fable', label: 'Fable', efforts: CLAUDE_EFFORTS, defaultEffort: null, fast: true },
  { id: 'opus', label: 'Opus', efforts: CLAUDE_EFFORTS, defaultEffort: null, fast: true },
  { id: 'sonnet', label: 'Sonnet', efforts: CLAUDE_EFFORTS, defaultEffort: null },
  { id: 'haiku', label: 'Haiku', efforts: [], defaultEffort: null },
];
const CODEX_EFFORTS = ['low', 'medium', 'high', 'xhigh'];
const CLAUDE_FAMILIES = CLAUDE_MODELS.map((m) => m.id);

export const codexHome = (env: NodeJS.ProcessEnv) => env.CODEX_HOME || path.join(os.homedir(), '.codex');
export const claudeHome = (env: NodeJS.ProcessEnv) => env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
/** Claude Code's own state file: beside its folder when CLAUDE_CONFIG_DIR is set, else in the home folder. */
const claudeJson = (env: NodeJS.ProcessEnv) =>
  env.CLAUDE_CONFIG_DIR ? path.join(env.CLAUDE_CONFIG_DIR, '.claude.json') : path.join(os.homedir(), '.claude.json');

/**
 * A Claude model id as people say it (D119): claude-opus-5-5 is "Opus 5.5", claude-fable-5 "Fable 5",
 * the dated claude-haiku-4-5-20251001 "Haiku 4.5". Null for an id of another shape.
 */
export function claudeModelLabel(id: string): string | null {
  const m = /^claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?:-(\d{8}))?$/.exec(id);
  if (!m) return null;
  const family = m[1]!;
  return `${family[0]!.toUpperCase()}${family.slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ''}`;
}

/** The Claude Code found here, by its state file: what it lists as needing an update may be fine since. */
const claudeInstalled = new Map<string, string>();
export const noteClaudeVersion = (env: NodeJS.ProcessEnv, version: string) =>
  void claudeInstalled.set(claudeJson(env), version);
/** Whether version `a` is `b` or later. */
export const atLeast = (a: string, b: string) => {
  const [x, y] = [a, b].map((v) => v.split('.').map((n) => parseInt(n, 10) || 0));
  for (let i = 0; i < 3; i++) if (x![i] !== y![i]) return (x![i] ?? 0) > (y![i] ?? 0);
  return true;
};

/** Whether Claude Code's access cache says the account cannot use this model (unknown means it can). */
function deniedIn(access: unknown, id: string): boolean {
  const no = (v: unknown) =>
    v === false ||
    (!!v &&
      typeof v === 'object' &&
      ['allowed', 'hasAccess', 'available', 'access'].some((k) => (v as any)[k] === false));
  if (Array.isArray(access))
    return access.some((e) => e && typeof e === 'object' && [e.model, e.id, e.modelId].includes(id) && no(e));
  if (access && typeof access === 'object') return no((access as Record<string, unknown>)[id]);
  return false;
}

/**
 * Claude's versions as Claude Code caches them in ~/.claude.json (D119): the ids of its price table
 * (additionalModelCostsCache) and of its extra model options, minus those its access cache denies and those
 * it lists as disabled. Those need a newer Claude Code ("Opus 5.6 (disabled)", "Update to 2.1.354+ …", under
 * an id of no model): they come last, with the version they need, until the one here is that new (D176).
 * Grouped by family in the aliases' order, newest first; Fast where the price table has a fast tier.
 */
function claudeVersions(env: NodeJS.ProcessEnv): ModelChoice[] {
  let state: Record<string, unknown>;
  try {
    state = JSON.parse(fs.readFileSync(claudeJson(env), 'utf8'));
  } catch {
    return [];
  }
  const costs = (state.additionalModelCostsCache ?? {}) as Record<string, unknown>;
  const options = Array.isArray(state.additionalModelOptionsCache) ? state.additionalModelOptionsCache : [];
  const ids = new Set(Object.keys(costs && typeof costs === 'object' ? costs : {}));
  const disabled = new Set<string>();
  const waiting: ModelChoice[] = [];
  /** Options whose id says no version, by the name Claude Code gives them. */
  const named: ModelChoice[] = [];
  const installed = claudeInstalled.get(claudeJson(env));
  for (const o of options) {
    if (!o || typeof o !== 'object' || typeof o.value !== 'string') continue;
    if (o.disabled !== true) {
      ids.add(o.value);
      if (
        SAFE.test(o.value) &&
        !claudeModelLabel(o.value) &&
        !CLAUDE_FAMILIES.includes(o.value) &&
        typeof o.label === 'string'
      )
        named.push({ id: o.value, label: o.label.slice(0, 60), efforts: CLAUDE_EFFORTS, defaultEffort: null });
      continue;
    }
    const m = /^([A-Z][a-z]+) (\d{1,2})(?:\.(\d{1,2}))?(?= |$)/.exec(String(o.label));
    if (!m) continue;
    const id = `claude-${m[1]!.toLowerCase()}-${m[2]}${m[3] ? `-${m[3]}` : ''}`;
    const needs = /\b(\d+\.\d+\.\d+)\+/.exec(String(o.description))?.[1];
    if (needs && installed && atLeast(installed, needs)) {
      ids.add(id);
      continue;
    }
    disabled.add(m[0]);
    if (needs) waiting.push({ id, label: m[0], efforts: [], defaultEffort: null, needs });
  }
  const rank = (family: string) => {
    const i = CLAUDE_FAMILIES.indexOf(family);
    return i < 0 ? CLAUDE_FAMILIES.length : i;
  };
  const parsed = [...ids]
    .filter((id) => SAFE.test(id) && !deniedIn(state.modelAccessCache, id))
    .map((id) => {
      const m = /^claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?:-(\d{8}))?$/.exec(id);
      return m ? { id, family: m[1]!, major: +m[2]!, minor: +(m[3] ?? 0), dated: !!m[4] } : null;
    })
    .filter((m) => !!m)
    .sort(
      (a, b) =>
        rank(a.family) - rank(b.family) ||
        a.family.localeCompare(b.family) ||
        b.major - a.major ||
        b.minor - a.minor ||
        Number(a.dated) - Number(b.dated),
    );
  const seen = new Set<string>();
  const out: ModelChoice[] = [];
  for (const m of parsed) {
    const label = claudeModelLabel(m.id)!;
    // the same version under a dated and an undated id: offer it once, undated first
    if (seen.has(label) || disabled.has(label)) continue;
    seen.add(label);
    const cost = costs[m.id] as { fast?: unknown } | undefined;
    out.push({
      id: m.id,
      label,
      efforts: m.family === 'haiku' ? [] : CLAUDE_EFFORTS,
      defaultEffort: null,
      ...(cost && typeof cost === 'object' && cost.fast ? { fast: true } : {}),
    });
  }
  return [...out, ...named.filter((n) => !deniedIn(state.modelAccessCache, n.id)), ...waiting];
}

/**
 * Claude's models as offered (D175): each family's newest version first, then the older ones, by their exact
 * names; the alias alone for a family Claude Code has cached no version of.
 */
function claudeModels(env: NodeJS.ProcessEnv): ModelChoice[] {
  const all = claudeVersions(env);
  const versions = all.filter((v) => !v.needs);
  const newest = CLAUDE_MODELS.map((a) => {
    const v = versions.find((x) => x.id.startsWith(`claude-${a.id}-`));
    return v ? { ...v, alias: a.id } : a;
  });
  return [...newest, ...versions.filter((v) => !newest.some((n) => n.id === v.id)), ...all.filter((v) => v.needs)];
}

/** Codex's own model list, as it cached it (the models it shows, with their reasoning levels). */
function codexModels(env: NodeJS.ProcessEnv): ModelChoice[] {
  try {
    const cache = JSON.parse(fs.readFileSync(path.join(codexHome(env), 'models_cache.json'), 'utf8'));
    const list = (cache.models ?? []) as {
      slug?: string;
      display_name?: string;
      visibility?: string;
      supported_reasoning_levels?: { effort: string }[];
      default_reasoning_level?: string;
      context_window?: number;
      service_tiers?: { id?: string }[];
    }[];
    return list
      .filter((m) => m.slug && m.visibility !== 'hide' && SAFE.test(m.slug))
      .map((m) => ({
        id: m.slug!,
        label: m.display_name || m.slug!,
        efforts: (m.supported_reasoning_levels ?? []).map((l) => l.effort).filter((e) => SAFE.test(e)),
        defaultEffort: m.default_reasoning_level ?? null,
        ...(m.context_window ? { contextWindow: m.context_window } : {}),
        ...(m.service_tiers?.some((t) => t.id === 'priority') ? { fast: true } : {}),
      }));
  } catch {
    // no cache yet (Codex never opened): Codex's own default only
    return [];
  }
}

/** What may go on a command line as a model or an effort. */
const SAFE = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

export function aiModels(env: NodeJS.ProcessEnv = process.env) {
  const codex = codexModels(env);
  return {
    claude: claudeModels(env),
    codex: codex.length
      ? codex
      : [{ id: 'default', label: 'Default', efforts: CODEX_EFFORTS, defaultEffort: null } as ModelChoice],
  };
}

/** What the AI may do by itself (D116): read only, edit the copy, decide when to ask, everything. */
export const PERMISSIONS = ['read', 'edit', 'auto', 'full'] as const;
export type Permission = (typeof PERMISSIONS)[number];
export type Choice = {
  model?: string;
  effort?: string;
  speed?: 'fast';
  permission?: Permission;
  /** Ultracode (D120): Claude's parallel agents, Codex's helper agents, at whatever effort is picked. */
  ultracode?: true;
};

/**
 * The model, effort, speed and permission to pass, if they are among the CLI's choices; otherwise the
 * CLI's defaults. Fast only for a model that has a fast tier; the permission is "edit" when not given;
 * ultracode only when it is exactly true (D120), whatever the effort.
 */
export function checkedChoice(
  cli: 'claude' | 'codex',
  model: unknown,
  effort: unknown,
  env: NodeJS.ProcessEnv = process.env,
  extra: { speed?: unknown; permission?: unknown; ultracode?: unknown } = {},
): Choice {
  const list = aiModels(env)[cli].filter((x) => !x.needs);
  const m =
    typeof model === 'string'
      ? list.find((x) => (x.id === model || x.alias === model) && x.id !== 'default')
      : undefined;
  const efforts = m?.efforts ?? (cli === 'claude' ? CLAUDE_EFFORTS : CODEX_EFFORTS);
  const e = typeof effort === 'string' && efforts.includes(effort) && SAFE.test(effort) ? effort : undefined;
  const permission = PERMISSIONS.find((p) => p === extra.permission && p !== 'edit');
  return {
    ...(m ? { model: m.id } : {}),
    ...(e ? { effort: e } : {}),
    ...(extra.speed === 'fast' && m?.fast ? { speed: 'fast' as const } : {}),
    ...(permission ? { permission } : {}),
    ...(extra.ultracode === true ? { ultracode: true as const } : {}),
  };
}

/** A SKILL.md's name and description, from its front matter. */
function readSkill(file: string): Skill | null {
  try {
    const text = fs.readFileSync(file, 'utf8');
    const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? '';
    // a value on its line, or a folded/literal block (description: > / |) on the indented lines below
    const field = (k: string) => {
      const lines = front.split(/\r?\n/);
      const i = lines.findIndex((l) => l.startsWith(`${k}:`));
      if (i < 0) return undefined;
      const value = lines[i]!.slice(k.length + 1).trim();
      if (!/^[>|][+-]?$/.test(value)) return value.replace(/^["']|["']$/g, '');
      const block: string[] = [];
      for (const l of lines.slice(i + 1)) {
        if (!/^\s+\S/.test(l)) break;
        block.push(l.trim());
      }
      return block.join(' ');
    };
    const name = field('name') || path.basename(path.dirname(file));
    if (!SAFE.test(name.replace(/:/g, '-'))) return null;
    return { name, description: (field('description') ?? '').slice(0, 240) };
  } catch {
    return null;
  }
}

/** SKILL.md files under a folder, a few levels down at most. */
export function skillsUnder(dir: string, depth = 3): Skill[] {
  const out: Skill[] = [];
  const walk = (d: string, left: number) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isFile() && e.name === 'SKILL.md') {
        const s = readSkill(path.join(d, e.name));
        if (s) out.push(s);
      } else if (e.isDirectory() && left > 0 && e.name !== 'node_modules' && !e.name.startsWith('.')) {
        walk(path.join(d, e.name), left - 1);
      }
    }
  };
  walk(dir, depth);
  return out;
}

const unique = (skills: Skill[]) =>
  [...new Map(skills.map((s) => [s.name, s])).values()].sort((a, b) => a.name.localeCompare(b.name));

/** The skills each CLI can use for this project: the person's, its plugins', and the project's own. */
export function aiSkills(root: string, env: NodeJS.ProcessEnv = process.env) {
  return {
    claude: unique([
      ...skillsUnder(path.join(claudeHome(env), 'skills'), 2),
      ...skillsUnder(path.join(claudeHome(env), 'plugins'), 6),
      ...skillsUnder(path.join(root, '.claude', 'skills'), 2),
    ]),
    codex: unique([
      ...skillsUnder(path.join(codexHome(env), 'skills'), 3),
      ...skillsUnder(path.join(root, '.agents', 'skills'), 2),
    ]),
  };
}

/** A skill the person picked, if it is one of the CLI's. */
export function checkedSkill(
  root: string,
  cli: 'claude' | 'codex',
  skill: unknown,
  env: NodeJS.ProcessEnv = process.env,
) {
  if (typeof skill !== 'string' || !skill) return undefined;
  return aiSkills(root, env)[cli].find((s) => s.name === skill)?.name;
}

/** Where Codex saves the images it generates (outside the project: they are brought into the copy). */
export const codexImagesDir = (env: NodeJS.ProcessEnv = process.env) => path.join(codexHome(env), 'generated_images');

/** How Claude Code and Codex work together in one conversation (D116). */
export const HANDOFF_RULE =
  'Claude Code and Codex share this conversation and its working copy; the person may address either with @Claude or @Codex. To hand part of the work to the other, end your reply with "HANDOFF @Codex: <what to do>" (or @Claude), as plain text at the start of a line; everything after it in that message, over as many lines as needed, is what the other receives. Hand over only what the other should do next.\n\n';

/** The question an AI ends its reply with, and the two answers the page offers as buttons (D180). */
export type Next = { ask: string; answers: [string, string] };
/** Said with a request that wants a plan first (D189), not with the rules: the next request may not. */
export const PLAN_RULE =
  'The person asked for a plan before anything is done. Change nothing now. Read what you need, ask with the ask_person tool when a choice is theirs, then answer with the plan alone: what you will change, file by file, in which order, what you leave as it is, and how you will check that it works. As short as the work allows, in the language they write in. They approve it with a button or write what to change: do not ask whether to go on, do not begin, and end with no NEXT line.\n\n';
/** Said with the word that starts the work (D189). */
export const APPROVED_RULE =
  'The person approved the plan above: carry it out now, all of it, as it is written. If something in it turns out to be wrong or impossible, do the rest and say what you did instead and why.\n\n';
export const NEXT_RULE =
  'Whenever you changed files, found a problem or laid out ways forward, end your last message with one last line, in exactly this form: "NEXT: <one short question> | <answer> | <answer>". It offers the person the most useful next step you see in this work: something you left out, a limit you just mentioned, the natural continuation, or a choice only they can make. The two answers are what they would most likely tell you, specific to this conversation, in the language they write in, at most five words each, the one you recommend first; the page shows them as buttons, so do not repeat them in the text. Never propose to review, apply, commit, push or merge the changes: the page has its own buttons for that. Leave the line out only when you just answered a question or talked, when you hand over, or when truly nothing useful is left.\n\n';
/** With each request that may use the web (D207): what stands on a page says which, where it is said. */
export const WEB_RULE =
  "- When a sentence rests on a page you found or opened on the web, put a markdown link to that page right after the sentence's full stop: [the page's title](its address). Link only pages you really found or opened in this conversation, with their exact address; when you have none for something, say it without a link. The page shows these links as sources: do not add a list of sources at the end.\n";
/**
 * Given once, with the conversation's context and not with the rules (D207): a session that is resumed was told, and
 * is sent the request alone.
 */
export const TITLE_RULE =
  'This conversation has no name yet. In your first answer only, add one line on its own, before any NEXT or HANDOFF line: "CONVERSATION TITLE: <its subject>", three to six words, in the language the person writes in (English for an English message, even in a French project), no quotes, no final full stop. Name the subject, not the request ("Bakery opening hours", not "Help me write"). The page takes the line out: do not mention it.\n\n';
const TITLE_MARK = /^[ \t>*_`#-]*CONVERSATION TITLE[*_`]*:[*_` \t]*(.*)$/;
/** A reply without the name it gives its conversation, and that name when it is one. */
export function titleIn(text: string): { rest: string; title?: string } {
  if (!text.includes('CONVERSATION TITLE')) return { rest: text };
  let title: string | undefined;
  const rest = text
    .split(/\r?\n/)
    .filter((line) => {
      const m = TITLE_MARK.exec(line);
      if (!m) return true;
      const t = m[1]!.replace(/^[\s*_`"“«]+|[\s*_`"”».。]+$/g, '');
      if (t.length >= 2 && t.length <= 80) title ??= t;
      return false;
    })
    .join('\n')
    .trim();
  return { rest, ...(title ? { title } : {}) };
}
const NEXT_MARK = /^[ \t>*_`-]*NEXT[*_`]*:[*_` \t]*(.*)$/;

/** A reply without its NEXT line, and the choice in it when it is a whole one. */
export function nextIn(text: string): { rest: string; next?: Next } {
  let next: Next | undefined;
  const rest = text
    .split(/\r?\n/)
    .filter((line) => {
      const m = NEXT_MARK.exec(line);
      if (!m) return true;
      const [ask, ...answers] = m[1]!.split('|').map((x) => x.replace(/^[\s*_`"“«]+|[\s*_`"”»]+$/g, ''));
      const whole = !!ask && ask.length <= 240 && answers.length === 2 && answers[0] !== answers[1];
      if (whole && answers.every((a) => a && a.length <= 60)) next = { ask, answers: answers as [string, string] };
      return false;
    })
    .join('\n')
    .trim();
  return { rest, ...(next ? { next } : {}) };
}

// a HANDOFF marker at the start of a line, tolerating markdown around it: "**HANDOFF @Codex:**", "`HANDOFF @Codex`:", "> - HANDOFF @codex:"
const HANDOFF_MARK = /^[ \t>*_`~#-]*HANDOFF[*_`\s]*@(claude|codex)\b[*_`\s]*:[*_` \t]*/gim;
const FENCE = /^\s*(`{3,}|~{3,})[\w-]*\s*$/;

/**
 * The hand-overs in one message of a reply (D116, D121), one text block as the CLI sent it: each
 * marker's prompt runs from the marker to the next marker or the end of that message, so a prompt
 * written over several lines arrives whole, and text the AI writes later, after a tool, stays out.
 * Code fences left open or closed around the prompt are dropped. Hand-overs to `from` are left out.
 */
export function handoffsIn(text: string, from: 'claude' | 'codex'): { cli: 'claude' | 'codex'; prompt: string }[] {
  const marks = [...text.matchAll(HANDOFF_MARK)];
  return marks
    .map((m, i) => {
      const end = i + 1 < marks.length ? marks[i + 1]!.index : text.length;
      const lines = text.slice(m.index + m[0].length, end).split('\n');
      while (lines.length && (!lines[0]!.trim() || FENCE.test(lines[0]!))) lines.shift();
      while (lines.length && (!lines.at(-1)!.trim() || FENCE.test(lines.at(-1)!))) lines.pop();
      return { cli: m[1]!.toLowerCase() as 'claude' | 'codex', prompt: lines.join('\n').trim() };
    })
    .filter((h) => h.cli !== from && h.prompt);
}
