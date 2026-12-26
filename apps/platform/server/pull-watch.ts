/*
 * A pull request watched for the person (DECISIONS.md D191), with two switches, off until they turn them on, for that
 * pull request alone. Auto-fix hands what fails or is asked for to the AI and sends what it changes; Merge when ready
 * merges it once GitHub has nothing against it. The switch is the click D179 and D185 ask for. It goes off by itself,
 * and says why, as soon as something is not as it was when the person turned it on.
 *
 * It runs on the platform, page open or not. What it does is the platform's (`Acts`); when, is decided here.
 */
import fs from 'node:fs';
import path from 'node:path';
import { AiError } from './ai.js';
import { alive } from './commands.js';
import type { Conversation, Conversations } from './conversations.js';
import type { MergeWay } from './github.js';
import type { Follow } from './pull-follow.js';

export type FixWatch = {
  /** Which time it was turned on: what was at work before is not of this one. */
  id: string;
  /** Requests since the checks last passed, and since it was turned on. */
  tries: number;
  asked: number;
  /** The commit whose failing checks the AI was given. */
  checked?: string;
  /** The requests as the thread shows them, in the person's language: their page wrote them. */
  words: { checks: string; remarks: string };
  /** At work: a restart in the middle leaves it to the person. */
  doing?: true;
};
export type LandWatch = {
  id: string;
  /** Who merges: GitHub by itself, even with this computer off, or Sinopis while it is open. */
  by: 'github' | 'here';
  /** As the person saw it in the window, and what they chose there. */
  way: MergeWay;
  sha: string;
  base: string;
  repo: string;
  account: string;
  branch: boolean;
  project: boolean;
};
type What = 'fix' | 'land';
export type WatchNote = {
  at: string;
  /** `off`: a switch went off, `why`; the others are what was done. */
  did: 'checks' | 'remarks' | 'sent' | 'answered' | 'merged' | 'off';
  what?: What;
  why?: string;
  n?: number;
};
export type Watch = {
  /** The pull request's number: another one is not watched. */
  number: number;
  fix?: FixWatch;
  land?: LandWatch;
  log: WatchNote[];
};

/** Requests in a row that did not make the checks pass, and in all, before the person is needed. */
const TRIES = 3;
const MOST = 10;
const MAX_LOG = 20;

export type Step =
  { do: 'off'; what: What; why: string } | { do: 'checks' | 'remarks'; ids: string[] } | { do: 'passed' | 'merge' };

/** Whether GitHub has nothing more to say of it: every check there and passed, no clash, no one asking for more. */
const ready = (f: Follow) =>
  f.merge === 'clean' &&
  !(f.behind || f.blocked || f.partial || f.pending || f.pull.draft) &&
  f.checks.every((c) => c.state === 'passed' || c.state === 'skipped') &&
  f.review !== 'changes' &&
  f.review !== 'required';

/**
 * What to do of a pull request as GitHub has it now. `settled`: it has been ready long enough, as a check can take a
 * moment to show after a push.
 */
export function next(w: Pick<Watch, 'fix' | 'land'>, f: Follow, given: string[] = [], settled = true): Step[] {
  const off = (why: string, ...of: What[]) =>
    of.filter((what) => w[what]).map((what): Step => ({ do: 'off', what, why }));
  if (f.pull.state !== 'open') return off(f.pull.state, 'fix', 'land');
  if (f.merge === 'conflict') return off('conflict', 'fix', 'land');
  const { fix, land } = w;
  if (land) {
    // what is merged is what was seen, or what Auto-fix sent since
    if (f.pull.sha !== land.sha || f.pull.base !== land.base) return off('moved', 'land');
    if (f.pull.draft) return off('draft', 'land');
    if (land.by === 'github' && !f.auto) return off('github', 'land');
    if (land.by === 'here' && f.behind) return off('behind', 'land');
  }
  const failed = f.checks.filter((c) => c.state === 'failed');
  const busy = f.pending || f.partial || f.checks.some((c) => c.state === 'running');
  if (fix) {
    // never those of someone who cannot write to the repository: they can be anyone
    const remarks = f.remarks.filter((r) => r.known && !given.includes(r.key));
    // all the failures at once, when nothing runs any more
    const broken = !!failed.length && !busy && fix.checked !== f.pull.sha;
    if (broken || remarks.length) {
      if (fix.tries >= TRIES || fix.asked >= MOST) return off('tries', 'fix');
      return [
        broken ? { do: 'checks', ids: failed.map((c) => c.id) } : { do: 'remarks', ids: remarks.map((r) => r.key) },
      ];
    }
    if (!failed.length && !busy && fix.tries) return [{ do: 'passed' }];
  }
  return land?.by === 'here' && settled && ready(f) ? [{ do: 'merge' }] : [];
}

/** What the platform does for it. */
export type Acts = {
  follow(pid: string, cid: string): Promise<Follow | null>;
  /** The AI, a check or a push is at work in the conversation. */
  busy(pid: string, cid: string): boolean;
  /**
   * Null when changes in the conversation wait to be sent; otherwise the files its pull request cannot take, with their
   * change: the person sent the rest without them.
   */
  waiting(pid: string, cid: string): Promise<Map<string, string> | null>;
  /** Hands it to the AI, and waits for its answer: null once it ended well, or why not. */
  ask(pid: string, cid: string, what: 'checks' | 'remarks', ids: string[], words: string): Promise<string | null>;
  /**
   * Sends what the AI changed: the commit it made, or that there was nothing, or that some of it cannot go, `stays`
   * aside as long as it is the same.
   */
  send(pid: string, cid: string, stays: Map<string, string>): Promise<{ sha: string } | 'nothing' | 'left'>;
  merge(pid: string, cid: string, land: LandWatch): Promise<void>;
  /** GitHub's own merge called off. */
  cancel(pid: string, cid: string): Promise<void>;
};
export type WatchTimes = { soon: number; later: number; settle: number };
const TIMES: WatchTimes = { soon: 20_000, later: 60_000, settle: 60_000 };
/** GitHub could not be reached, or would not say: asked again later. */
const PASSING = new Set(['pr_offline', 'land_unsure', 'pr_busy', 'ai_busy', 'gh_sending']);
const codeOf = (e: unknown) =>
  e instanceof AiError || (e as { code?: unknown })?.code ? String((e as AiError).code) : '';

export function createWatcher(dir: string, conversations: Conversations, acts: Acts, times: Partial<WatchTimes> = {}) {
  const { soon, later, settle } = { ...TIMES, ...times };
  const timers = new Map<string, NodeJS.Timeout>();
  /** What is being done now: once at a time for a conversation. */
  const at = new Set<string>();
  /** Since when a commit has been ready, in this launch. */
  const since = new Map<string, { sha: string; at: number }>();
  let closed = false;

  const read = (pid: string, cid: string): Conversation | null =>
    conversations.has(pid, cid) ? conversations.get(pid, cid) : null;
  const change = (pid: string, cid: string, how: (w: Watch, c: Conversation) => void) => {
    if (!conversations.has(pid, cid)) return;
    conversations.amend(pid, cid, (c) => {
      if (c.watch) how(c.watch, c);
    });
  };
  const note = (w: Watch, n: Omit<WatchNote, 'at'>) =>
    void (w.log = [...w.log, { at: new Date().toISOString(), ...n }].slice(-MAX_LOG));

  /**
   * Another platform on the same home folder (the desktop app beside `npm run platform`) may watch already: one does.
   */
  const lock = path.join(dir, 'watching.json');
  const mine = () => {
    try {
      const held = JSON.parse(fs.readFileSync(lock, 'utf8'));
      const late = Date.now() - held.at > 5 * TIMES.later;
      if (held.pid !== process.pid && !late && alive(held.pid)) return false;
    } catch {
      // no one yet
    }
    try {
      fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, at: Date.now() }));
      return true;
    } catch {
      return false;
    }
  };

  const plan = (pid: string, cid: string, ms: number) => {
    const key = `${pid}:${cid}`;
    clearTimeout(timers.get(key));
    if (closed) return;
    const timer = setTimeout(() => {
      timers.delete(key);
      void tick(pid, cid).then(
        (again) => again && plan(pid, cid, again),
        (e) => {
          console.error(e);
          plan(pid, cid, later);
        },
      );
    }, ms);
    timer.unref();
    timers.set(key, timer);
  };

  /** Turns a switch off, and says why; GitHub's own merge is called off first, or it would go on without a word. */
  async function off(pid: string, cid: string, what: What, why?: string): Promise<void> {
    const land = read(pid, cid)?.watch?.land;
    if (what === 'land' && land?.by === 'github' && !['merged', 'closed', 'github'].includes(why ?? ''))
      await acts.cancel(pid, cid);
    change(pid, cid, (w) => {
      if (!w[what]) return;
      delete w[what];
      if (why && why !== 'merged') note(w, { did: 'off', what, why });
    });
  }

  /** The AI asked, then what it changed sent: everything read again in between, as the person may have come back. */
  async function fix(pid: string, cid: string, of: FixWatch, what: 'checks' | 'remarks', ids: string[], sha: string) {
    const still = () => read(pid, cid)?.watch?.fix?.id === of.id;
    const stop = (why: string) => (still() ? off(pid, cid, 'fix', why) : undefined);
    let stays: Map<string, string> | null;
    try {
      stays = await acts.waiting(pid, cid);
      if (!stays) return await stop('waiting');
    } catch (e) {
      if (PASSING.has(codeOf(e))) throw e;
      return stop(codeOf(e) || 'failed');
    }
    if (!still()) return;
    change(pid, cid, (w, c) => {
      Object.assign(w.fix!, { tries: w.fix!.tries + 1, asked: w.fix!.asked + 1, doing: true });
      if (what === 'checks') w.fix!.checked = sha;
      else c.given = [...new Set([...(c.given ?? []), ...ids])].slice(-500);
      note(w, { did: what, n: ids.length });
    });
    try {
      const why = await acts.ask(pid, cid, what, ids, of.words[what]);
      if (why) return await stop(why);
      if (!still()) return;
      const sent = await acts.send(pid, cid, stays);
      if (sent === 'left') return await stop('left');
      if (sent === 'nothing') {
        // a comment can need no change; a check that fails and that the AI leaves needs the person
        if (what === 'checks') return await stop('nothing');
        return change(pid, cid, (w) => note(w, { did: 'answered' }));
      }
      change(pid, cid, (w) => {
        note(w, { did: 'sent' });
        // sent by the switch itself: still what the person wants merged
        if (w.land?.sha === sha) w.land.sha = sent.sha;
      });
    } catch (e) {
      await stop(codeOf(e) || 'failed');
    } finally {
      change(pid, cid, (w) => {
        if (w.fix?.id === of.id) delete w.fix.doing;
      });
    }
  }

  /** One look, and what it leads to; how long until the next, or 0 when there is nothing left to watch. */
  async function tick(pid: string, cid: string): Promise<number> {
    const key = `${pid}:${cid}`;
    const c = read(pid, cid);
    if (!c?.watch?.fix && !c?.watch?.land) return 0;
    if (at.has(key) || acts.busy(pid, cid)) return soon;
    if (!mine()) return later;
    at.add(key);
    try {
      let f: Follow | null;
      try {
        f = await acts.follow(pid, cid);
      } catch (e) {
        if (PASSING.has(codeOf(e))) return later;
        // signed out, no right to it any more: nothing will change by itself
        for (const what of ['fix', 'land'] as const) await off(pid, cid, what, codeOf(e) || 'failed').catch(() => {});
        return read(pid, cid)?.watch?.land ? later : 0;
      }
      const now = read(pid, cid);
      const w = now?.watch;
      if (!w || acts.busy(pid, cid)) return soon;
      if (!f || w.number !== f.pull.number) {
        for (const what of ['fix', 'land'] as const) await off(pid, cid, what, 'gone').catch(() => {});
        return 0;
      }
      const been = since.get(key);
      if (!ready(f)) since.delete(key);
      else if (been?.sha !== f.pull.sha) since.set(key, { sha: f.pull.sha, at: Date.now() });
      const settled = Date.now() - (since.get(key)?.at ?? Date.now()) >= settle;
      for (const s of next(w, f, now.given, settled)) {
        if (s.do === 'off') {
          await off(pid, cid, s.what, s.why);
          if (s.why === 'merged' && s.what === 'land') {
            // merged while this was not looking: what the person asked for afterwards is left to do
            change(pid, cid, (x) => note(x, { did: 'merged' }));
            if (w.land) await acts.merge(pid, cid, w.land);
          }
        } else if ('ids' in s) await fix(pid, cid, w.fix!, s.do, s.ids, f.pull.sha);
        else if (s.do === 'passed') change(pid, cid, (x) => void (x.fix && (x.fix.tries = 0)));
        else {
          await acts.merge(pid, cid, w.land!);
          change(pid, cid, (x) => {
            delete x.fix;
            delete x.land;
            note(x, { did: 'merged' });
          });
        }
      }
      const left = read(pid, cid)?.watch;
      if (!left?.fix && !left?.land) return 0;
      return f.pending || f.merge === 'unknown' || f.checks.some((x) => x.state === 'running') || ready(f)
        ? soon
        : later;
    } catch (e) {
      const code = codeOf(e);
      if (PASSING.has(code)) return later;
      if (!code) console.error(e);
      await off(pid, cid, 'land', code || 'failed').catch(() => {});
      return later;
    } finally {
      at.delete(key);
    }
  }

  return {
    /** Looks at it now, then again and again while a switch is on. */
    look: (pid: string, cid: string) => plan(pid, cid, 0),
    /** What an earlier launch watched; a request it was in the middle of is the person's to look at. */
    resume(pid: string, c: Conversation) {
      if (!c.watch?.fix && !c.watch?.land) return;
      if (c.watch.fix?.doing) void off(pid, c.id, 'fix', 'stopped');
      plan(pid, c.id, 0);
    },
    set(pid: string, cid: string, on: { fix?: FixWatch; land?: LandWatch }) {
      conversations.amend(pid, cid, (c) => {
        const number = c.pull!.number;
        const had = c.watch?.number === number ? c.watch : { number, log: [] };
        c.watch = { ...had, ...on };
      });
      plan(pid, cid, 0);
    },
    off,
    closeAll() {
      closed = true;
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
    },
  };
}
export type Watcher = ReturnType<typeof createWatcher>;
