/*
 * Speech to text on this computer (DECISIONS.md D193): the models the person installed, in the platform's home, and
 * what they say turned into words by one of them. Nothing said leaves the computer; only a model is fetched, when the
 * person asks for it, from Hugging Face at a fixed revision, each file checked against its published checksum.
 */
import { fork, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { HomeData } from './home.js';
import { sizeOf, SPEECH_MODELS, type SpeechFile, type SpeechModel } from './speech-models.js';
import type { SpeechAnswer, SpeechAsk } from './speech-worker.js';

export class SpeechError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}
/**
 * A model on its way: `waiting` for the connection, which is tried again by itself; `paused` by the person, or by the
 * app being closed; `failed`, with why. What came is kept until the person cancels.
 */
export type Fetching = {
  id: string;
  state: 'running' | 'waiting' | 'checking' | 'paused' | 'failed';
  done: number;
  /** Bytes a second, of late. */
  speed: number;
  error?: string;
};

/** `language`: 'auto', or the one always spoken. */
export type SpeechSettings = { model?: string; language?: string };
export type SpeechOptions = {
  models?: SpeechModel[];
  /** Where a file of a model is; the tests have their own. */
  address?: (m: SpeechModel, f: SpeechFile) => string;
  /** The engine's process; the tests pretend one. */
  worker?: string;
  /** How long the model stays in memory after the last word. */
  idleMs?: number;
  /** Between tries once the connection is lost, and how long a silent one is given. */
  retryMs?: number[];
  silentMs?: number;
};
/** A minute of speech, 16-bit at 16 kHz: more comes in pieces. */
export const MAX_SPEECH = 60 * 16_000 * 2;
/** Kept free on the disk beside a model. */
const ROOM = 300 * 1048576;
export const LANGUAGES = ['auto', 'fr', 'en', 'ar'] as const;
const TIMEOUT = 90_000;
/** After a lost connection: soon at first, then every half a minute, for as long as the app is open. */
const RETRY = [2000, 4000, 8000, 15_000, 30_000];

const hub = (m: SpeechModel, f: SpeechFile) => `https://huggingface.co/${m.repo}/resolve/${m.revision}/${f.name}`;

export function createSpeech(
  homeDir: string,
  settings: { read(): SpeechSettings; save(change: (d: HomeData) => void): void },
  {
    models = SPEECH_MODELS,
    address = hub,
    worker,
    idleMs = 5 * 60_000,
    retryMs = RETRY,
    silentMs = 30_000,
  }: SpeechOptions = {},
) {
  const root = path.join(homeDir, 'speech');
  const dirOf = (m: SpeechModel) => path.join(root, m.id);
  const partOf = (m: SpeechModel) => path.join(root, `${m.id}.part`);
  const modelOf = (id: unknown) => {
    const m = models.find((x) => x.id === id);
    if (!m) throw new SpeechError(404, 'speech_unknown');
    return m;
  };
  const has = (dir: string, f: SpeechFile) => fs.statSync(path.join(dir, f.name), { throwIfNoEntry: false })?.size;
  const installed = (m: SpeechModel) => m.files.every((f) => has(dirOf(m), f) === f.size);
  /** What came of a model that is not all there. */
  const came = (m: SpeechModel) => m.files.reduce((n, f) => n + Math.min(has(partOf(m), f) ?? 0, f.size), 0);
  let now: (Fetching & { stop: AbortController; again?: () => void }) | null = null;
  const busy = () => !!now && ['running', 'waiting', 'checking'].includes(now.state);

  /** The checksum of a file on disk: SHA-256, or git's for a small one. */
  const matches = (file: string, f: SpeechFile) =>
    new Promise<boolean>((resolve, reject) => {
      const h = crypto.createHash(f.sha256 ? 'sha256' : 'sha1');
      if (!f.sha256) h.update(`blob ${f.size}\0`);
      fs.createReadStream(file)
        .on('error', reject)
        .on('data', (d) => h.update(d))
        .on('end', () => resolve(h.digest('hex') === (f.sha256 ?? f.git)));
    });

  /** One file, from where an earlier try stopped. A connection that goes silent counts as lost. */
  async function get(m: SpeechModel, f: SpeechFile, stop: AbortSignal, tell: (bytes: number) => void) {
    const file = path.join(partOf(m), f.name);
    let from = has(partOf(m), f) ?? 0;
    if (from > f.size) from = 0;
    if (from < f.size) {
      const silent = new AbortController();
      let quiet = setTimeout(() => silent.abort(), silentMs);
      const heard = () => {
        clearTimeout(quiet);
        quiet = setTimeout(() => silent.abort(), silentMs);
      };
      try {
        const r = await fetch(address(m, f), {
          signal: AbortSignal.any([stop, silent.signal]),
          headers: from ? { range: `bytes=${from}-` } : {},
        });
        // busy for a moment is as good as away; gone for good is not
        if ([401, 403, 404, 410].includes(r.status)) throw new SpeechError(502, 'speech_gone');
        if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
        // a server that does not know how to go on starts over
        if (from && r.status !== 206) {
          tell(-from);
          from = 0;
        }
        const out = await fs.promises.open(file, from ? 'a' : 'w');
        try {
          const reader = r.body.getReader();
          for (;;) {
            const { value: chunk } = await reader.read();
            if (!chunk) break;
            heard();
            // longer than it should be: not the file that was published
            if ((from += chunk.length) > f.size) throw new SpeechError(502, 'speech_broken');
            await out.write(chunk);
            tell(chunk.length);
          }
        } finally {
          await out.close();
        }
      } finally {
        clearTimeout(quiet);
      }
      if ((has(partOf(m), f) ?? 0) < f.size) throw new Error('cut short');
    }
  }

  /** The files of a model until all are there and right, through lost connections; the state says where it is. */
  async function bring(m: SpeechModel, mine: NonNullable<typeof now>) {
    const { signal } = mine.stop;
    let [tries, broken, at, since] = [0, 0, Date.now(), 0];
    const tell = (n: number) => {
      mine.done += n;
      mine.state = 'running';
      since += n;
      if (n > 0) tries = 0;
      const ms = Date.now() - at;
      if (ms < 1000) return;
      const rate = (Math.max(since, 0) * 1000) / ms;
      mine.speed = Math.round(mine.speed ? mine.speed * 0.7 + rate * 0.3 : rate);
      [at, since] = [Date.now(), 0];
    };
    for (const f of m.files)
      for (;;) {
        try {
          await get(m, f, signal, tell);
          mine.state = 'checking';
          const right = await matches(path.join(partOf(m), f.name), f);
          signal.throwIfAborted();
          if (right) break;
          // damaged on its way: that file again, once
          fs.rmSync(path.join(partOf(m), f.name), { force: true });
          mine.done = came(m);
          if (++broken > 1) throw new SpeechError(502, 'speech_broken');
        } catch (e) {
          if (signal.aborted) throw e;
          if (e instanceof SpeechError) throw e;
          if ((e as NodeJS.ErrnoException).code === 'ENOSPC') throw new SpeechError(507, 'speech_room');
          if (/^(EACCES|EPERM|EROFS|EIO)$/.test(String((e as NodeJS.ErrnoException).code)))
            throw new SpeechError(500, 'speech_write');
          // the connection: again in a moment, or as soon as the person says so
          Object.assign(mine, { state: 'waiting', speed: 0, done: came(m) });
          await new Promise<void>((ok) => {
            const go = () => (clearTimeout(timer), signal.removeEventListener('abort', go), ok());
            const timer = setTimeout(go, retryMs[Math.min(tries++, retryMs.length - 1)]);
            mine.again = go;
            signal.addEventListener('abort', go);
          });
          mine.again = undefined;
          if (signal.aborted) throw e;
          [at, since] = [Date.now(), 0];
        }
      }
  }

  // the engine's process, while there is something to hear and for a while after
  let child: ChildProcess | null = null;
  let idle: NodeJS.Timeout | undefined;
  let last = 0;
  const waiting = new Map<number, { ok(text: string): void; no(e: Error): void }>();
  const quit = () => {
    clearTimeout(idle);
    const c = child;
    child = null;
    c?.kill();
    for (const w of waiting.values()) w.no(new SpeechError(502, 'speech_failed'));
    waiting.clear();
  };
  const here = path.dirname(fileURLToPath(import.meta.url));
  const script = () =>
    worker ?? ['speech-worker.js', 'speech-worker.ts'].map((f) => path.join(here, f)).find((f) => fs.existsSync(f))!;
  function engine(): ChildProcess {
    if (child) return child;
    const c = fork(script(), [], { serialization: 'advanced', stdio: 'ignore', windowsHide: true });
    child = c;
    c.on('message', (a: SpeechAnswer) => {
      const w = waiting.get(a.id);
      waiting.delete(a.id);
      if (a.error !== undefined) {
        console.error(`speech: ${a.error}`);
        w?.no(new SpeechError(502, 'speech_failed'));
      } else w?.ok(a.text ?? '');
    });
    const gone = () => {
      if (child === c) quit();
    };
    c.on('error', gone);
    c.on('exit', gone);
    return c;
  }

  const current = () => {
    const m = models.find((x) => x.id === settings.read().model);
    return m && installed(m) ? m : null;
  };
  return {
    /** The models, which are here, the one in use, and what is being fetched. */
    state() {
      return {
        models: models.map(({ repo: _repo, revision: _revision, files, kind: _kind, ...m }) => ({
          ...m,
          size: sizeOf({ files }),
          installed: installed(modelOf(m.id)),
          // left by an earlier try: it goes on from there
          came: installed(modelOf(m.id)) ? 0 : came(modelOf(m.id)),
        })),
        model: current()?.id ?? null,
        language: settings.read().language ?? 'auto',
        fetching: now
          ? {
              id: now.id,
              state: now.state,
              done: now.done,
              speed: now.speed,
              ...(now.error ? { error: now.error } : {}),
            }
          : null,
      };
    },
    set({ model, language }: { model?: unknown; language?: unknown }) {
      if (language !== undefined && !(LANGUAGES as readonly unknown[]).includes(language))
        throw new SpeechError(400, 'bad_request');
      if (model !== undefined && !installed(modelOf(model))) throw new SpeechError(409, 'speech_missing');
      settings.save((d) => {
        d.speech = {
          ...d.speech,
          ...(model !== undefined ? { model: String(model) } : {}),
          ...(language !== undefined ? { language: String(language) } : {}),
        };
      });
      if (model !== undefined) quit();
    },
    /**
     * Fetches a model, or goes on with it, and has it used from then on. Resolves once it is on its way; `ended`
     * when it is over, however it ends.
     */
    install(id: unknown): { ended: Promise<void> } {
      const m = modelOf(id);
      // waiting for the connection: now rather than later
      if (now?.id === m.id && now.state === 'waiting') {
        now.again?.();
        return { ended: Promise.resolve() };
      }
      if (busy()) throw new SpeechError(409, 'speech_busy');
      fs.mkdirSync(root, { recursive: true });
      const s = fs.statfsSync(root);
      if (s.bavail * s.bsize < sizeOf(m) - came(m) + ROOM) throw new SpeechError(507, 'speech_room');
      fs.mkdirSync(partOf(m), { recursive: true });
      const mine: NonNullable<typeof now> = {
        ...{ id: m.id, state: 'running', done: came(m), speed: 0, stop: new AbortController() },
      };
      now = mine;
      const ended = bring(m, mine)
        .then(() => {
          if (now !== mine) return;
          fs.rmSync(dirOf(m), { recursive: true, force: true });
          fs.renameSync(partOf(m), dirOf(m));
          quit();
          settings.save((d) => void (d.speech = { ...d.speech, model: m.id }));
          now = null;
        })
        .catch((e) => {
          if (now !== mine) return;
          if (mine.stop.signal.aborted) Object.assign(mine, { state: 'paused', speed: 0 });
          else
            Object.assign(mine, {
              state: 'failed',
              speed: 0,
              error: e instanceof SpeechError ? e.code : 'speech_write',
            });
        });
      return { ended };
    },
    /** Stops for now: what came stays. */
    pause() {
      if (now && busy()) now.stop.abort();
    },
    /** Gives it up: what came goes. */
    async cancel(id: unknown) {
      const m = modelOf(id);
      if (now?.id === m.id) {
        now.stop.abort();
        now = null;
        // the file being written is let go first
        await new Promise((ok) => setTimeout(ok, 100));
      }
      fs.rmSync(partOf(m), { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
    },
    /** Removes a model that is here. */
    remove(id: unknown) {
      const m = modelOf(id);
      if (settings.read().model === m.id) quit();
      fs.rmSync(dirOf(m), { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      const next = models.find((x) => installed(x));
      if (settings.read().model === m.id) settings.save((d) => void (d.speech = { ...d.speech, model: next?.id }));
    },
    /** What was said, in words. */
    async hear(samples: Uint8Array): Promise<{ text: string }> {
      const m = current();
      if (!m) throw new SpeechError(409, 'speech_missing');
      if (!samples.length || samples.length > MAX_SPEECH || samples.length % 2)
        throw new SpeechError(400, 'bad_request');
      const asked = settings.read().language ?? 'auto';
      // each finds the language by itself unless the person says which
      const spoken = asked === 'auto' ? '' : asked;
      clearTimeout(idle);
      const id = ++last;
      const c = engine();
      const text = await new Promise<string>((ok, no) => {
        const late = setTimeout(quit, TIMEOUT);
        const end =
          <T>(then: (x: T) => void) =>
          (x: T) => (clearTimeout(late), then(x));
        waiting.set(id, { ok: end(ok), no: end(no) });
        const ask: SpeechAsk = { id, dir: dirOf(m), kind: m.kind, language: spoken, samples };
        c.send(ask, (e) => e && waiting.get(id)?.no(new SpeechError(502, 'speech_failed')));
      }).finally(() => {
        waiting.delete(id);
        clearTimeout(idle);
        idle = setTimeout(quit, idleMs);
        idle.unref();
      });
      return { text };
    },
    /** The model read into memory while the person takes a breath: the first words come sooner. */
    warm() {
      if (current()) void this.hear(new Uint8Array(3200)).catch(() => {});
    },
    closeAll() {
      now?.stop.abort();
      quit();
    },
  };
}
export type Speech = ReturnType<typeof createSpeech>;
