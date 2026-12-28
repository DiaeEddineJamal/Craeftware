/*
 * What Claude Code and Codex used on this computer (DECISIONS.md D116), for the platform's Usage
 * window: tokens by day, model and type, and Claude Code's cost from its own price table. Both CLIs
 * keep a log of every session; each file is read once and its sums kept (by path, size and date) in
 * the platform's data, so later reports read only what changed. Nothing here leaves the computer.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { lines, zstd } from './ai-import.js';

type Provider = 'claude' | 'codex';
/** One day of one model in one session file. */
type Row = {
  day: string;
  provider: Provider;
  model: string;
  input: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
  thinking: number;
  /** In dollars; null when the CLI has no price for it (Codex). */
  cost: number | null;
  /** What the cache read saved, against the same tokens read as input. */
  saved: number;
};
type FileSums = { size: number; mtime: number; session: string; rows: Row[] };
type Prices = Record<
  string,
  {
    inputTokens: number;
    outputTokens: number;
    promptCacheWriteTokens: number;
    promptCacheWrite1hTokens?: number;
    promptCacheReadTokens: number;
    fast?: Prices[string];
  }
>;

export type UsageReport = {
  from: string;
  to: string;
  providers: { provider: Provider; tokens: number; cost: number | null; sessions: number }[];
  daily: { day: string; claude: number; codex: number; claudeCost: number; codexCost: number }[];
  totals: {
    processed: number;
    cachedInput: number;
    uncachedInput: number;
    output: number;
    saved: number;
    cost: number;
  };
  byType: { input: number; cacheRead: number; cacheWrite: number; thinking: number; output: number };
  byModel: { model: string; provider: Provider; cost: number | null; tokens: number }[];
};

const claudeHome = (env: NodeJS.ProcessEnv) => env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const codexHome = (env: NodeJS.ProcessEnv) => env.CODEX_HOME || path.join(os.homedir(), '.codex');

/** Claude Code's price table, per million tokens, as it caches it. */
function claudePrices(env: NodeJS.ProcessEnv): Prices {
  const file = env.CLAUDE_CONFIG_DIR
    ? path.join(env.CLAUDE_CONFIG_DIR, '.claude.json')
    : path.join(os.homedir(), '.claude.json');
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')).additionalModelCostsCache ?? {};
  } catch {
    return {};
  }
}

/** Codex compresses its older sessions; both can be there for a moment, and count once. */
const LOG = /\.jsonl(\.zst)?$/;

function files(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string, depth: number) => {
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory() && depth < 6) walk(p, depth + 1);
      else if (e.isFile() && LOG.test(e.name)) out.push(p);
    }
  };
  walk(dir, 0);
  const all = new Set(out);
  return out.filter((f) => !f.endsWith('.zst') || (zstd && !all.has(f.slice(0, -4))));
}

const dayOf = (iso: string) => iso.slice(0, 10);

/** One Claude Code session log: each API answer once (its id), by day and model. */
async function readClaude(file: string, prices: Prices): Promise<Row[]> {
  const rows = new Map<string, Row>();
  const seen = new Set<string>();
  const log = readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity });
  for await (const line of log) {
    if (!line.includes('"usage"') || !line.includes('"assistant"')) continue;
    let e: any;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    const u = e.message?.usage;
    const model = String(e.message?.model ?? '');
    if (!u || !model || model === '<synthetic>' || typeof e.timestamp !== 'string') continue;
    const id = `${e.requestId ?? ''}:${e.message?.id ?? e.uuid}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const day = dayOf(e.timestamp);
    const key = `${day}|${model}`;
    const row =
      rows.get(key) ??
      ({
        day,
        provider: 'claude',
        model,
        input: 0,
        cacheRead: 0,
        cacheWrite: 0,
        output: 0,
        thinking: 0,
        cost: 0,
        saved: 0,
      } as Row);
    const input = u.input_tokens ?? 0;
    const read = u.cache_read_input_tokens ?? 0;
    const write = u.cache_creation_input_tokens ?? 0;
    const write1h = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
    const output = u.output_tokens ?? 0;
    row.input += input;
    row.cacheRead += read;
    row.cacheWrite += write;
    row.output += output;
    row.thinking += u.output_tokens_details?.thinking_tokens ?? 0;
    const base = prices[model];
    const p = u.speed === 'fast' && base?.fast ? base.fast : base;
    if (p && row.cost !== null) {
      row.cost +=
        (input * p.inputTokens +
          output * p.outputTokens +
          (write - write1h) * p.promptCacheWriteTokens +
          write1h * (p.promptCacheWrite1hTokens ?? p.promptCacheWriteTokens) +
          read * p.promptCacheReadTokens) /
        1e6;
      row.saved += (read * (p.inputTokens - p.promptCacheReadTokens)) / 1e6;
    } else row.cost = null;
    rows.set(key, row);
  }
  return [...rows.values()];
}

/** One Codex session log: each turn's tokens, by day and model; Codex keeps no prices. */
async function readCodex(file: string): Promise<Row[]> {
  const rows = new Map<string, Row>();
  let model = 'codex';
  for await (const line of lines(file)) {
    if (!line.includes('"turn_context"') && !line.includes('"token_count"')) continue;
    let e: any;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    if (e.type === 'turn_context' && e.payload?.model) model = String(e.payload.model);
    const u = e.payload?.type === 'token_count' ? e.payload.info?.last_token_usage : undefined;
    if (!u || typeof e.timestamp !== 'string') continue;
    const day = dayOf(e.timestamp);
    const key = `${day}|${model}`;
    const row =
      rows.get(key) ??
      ({
        day,
        provider: 'codex',
        model,
        input: 0,
        cacheRead: 0,
        cacheWrite: 0,
        output: 0,
        thinking: 0,
        cost: null,
        saved: 0,
      } as Row);
    const cached = u.cached_input_tokens ?? 0;
    // Codex counts its cached input inside input_tokens
    row.input += Math.max(0, (u.input_tokens ?? 0) - cached);
    row.cacheRead += cached;
    row.cacheWrite += u.cache_write_input_tokens ?? 0;
    row.output += u.output_tokens ?? 0;
    row.thinking += u.reasoning_output_tokens ?? 0;
    rows.set(key, row);
  }
  return [...rows.values()];
}

/** `envOf`: the CLIs' environment, read at each refresh (their data folders can change in Forge's settings, D134). */
export function createUsage(homeDir: string, envOf: NodeJS.ProcessEnv | (() => NodeJS.ProcessEnv) = process.env) {
  const cacheFile = path.join(homeDir, 'usage-cache.json');
  let cache: Record<string, FileSums> = {};
  try {
    cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
  } catch {
    cache = {};
  }
  let reading: Promise<void> | null = null;

  /** Reads the session logs that changed since the last time. */
  async function refresh() {
    const env = typeof envOf === 'function' ? envOf() : envOf;
    const prices = claudePrices(env);
    const list = [
      ...files(path.join(claudeHome(env), 'projects')).map((f) => ({ f, provider: 'claude' as const })),
      ...files(path.join(codexHome(env), 'sessions')).map((f) => ({ f, provider: 'codex' as const })),
    ];
    const next: Record<string, FileSums> = {};
    for (const { f, provider } of list) {
      let st: fs.Stats;
      try {
        st = fs.statSync(f);
      } catch {
        continue;
      }
      const was = cache[f];
      if (was && was.size === st.size && was.mtime === st.mtimeMs) {
        next[f] = was;
        continue;
      }
      try {
        const rows = provider === 'claude' ? await readClaude(f, prices) : await readCodex(f);
        next[f] = {
          size: st.size,
          mtime: st.mtimeMs,
          session: `${provider}:${path.basename(f).replace(LOG, '')}`,
          rows,
        };
      } catch {
        // a log being written right now: read it next time
      }
    }
    cache = next;
    try {
      fs.mkdirSync(homeDir, { recursive: true });
      fs.writeFileSync(cacheFile, JSON.stringify(cache));
    } catch {
      // the sums stay in memory
    }
  }

  return {
    /** The report for the last `days` days (1 for the past 24 hours), for one provider or both. */
    async report(days: number, provider?: Provider): Promise<UsageReport> {
      reading ??= refresh().finally(() => {
        reading = null;
      });
      await reading;
      const to = new Date();
      const fromDate = new Date(to.getTime() - (Math.max(1, days) - 1) * 86_400_000);
      const from = dayOf(fromDate.toISOString());
      const today = dayOf(to.toISOString());
      const rows: Row[] = [];
      const sessions: Record<Provider, Set<string>> = { claude: new Set(), codex: new Set() };
      for (const f of Object.values(cache))
        for (const r of f.rows)
          if (r.day >= from && r.day <= today && (!provider || r.provider === provider)) {
            rows.push(r);
            sessions[r.provider].add(f.session);
          }
      const tokens = (r: Row) => r.input + r.cacheRead + r.cacheWrite + r.output;
      const sum = (pick: (r: Row) => number, list = rows) => list.reduce((n, r) => n + pick(r), 0);
      const providers = (['claude', 'codex'] as const)
        .map((p) => {
          const mine = rows.filter((r) => r.provider === p);
          return {
            provider: p,
            tokens: sum(tokens, mine),
            cost: p === 'codex' ? null : sum((r) => r.cost ?? 0, mine),
            sessions: sessions[p].size,
          };
        })
        .filter((p) => p.tokens > 0);
      const daily: UsageReport['daily'] = [];
      for (
        let d = new Date(`${from}T00:00:00Z`);
        dayOf(d.toISOString()) <= today;
        d = new Date(d.getTime() + 86_400_000)
      ) {
        const day = dayOf(d.toISOString());
        const of = (p: Provider) => rows.filter((r) => r.day === day && r.provider === p);
        daily.push({
          day,
          claude: sum(tokens, of('claude')),
          codex: sum(tokens, of('codex')),
          claudeCost: sum((r) => r.cost ?? 0, of('claude')),
          codexCost: 0,
        });
      }
      const models = new Map<string, UsageReport['byModel'][number]>();
      for (const r of rows) {
        const m = models.get(r.model) ?? {
          model: r.model,
          provider: r.provider,
          cost: r.provider === 'codex' ? null : 0,
          tokens: 0,
        };
        m.tokens += tokens(r);
        if (m.cost !== null) m.cost += r.cost ?? 0;
        models.set(r.model, m);
      }
      const thinking = sum((r) => r.thinking);
      const output = sum((r) => r.output);
      return {
        from,
        to: today,
        providers,
        daily,
        totals: {
          processed: sum(tokens),
          cachedInput: sum((r) => r.cacheRead),
          uncachedInput: sum((r) => r.input),
          output,
          saved: sum((r) => r.saved),
          cost: sum((r) => r.cost ?? 0),
        },
        byType: {
          input: sum((r) => r.input),
          cacheRead: sum((r) => r.cacheRead),
          cacheWrite: sum((r) => r.cacheWrite),
          thinking,
          output: Math.max(0, output - thinking),
        },
        byModel: [...models.values()].sort((a, b) => (b.cost ?? 0) - (a.cost ?? 0) || b.tokens - a.tokens),
      };
    },
  };
}
