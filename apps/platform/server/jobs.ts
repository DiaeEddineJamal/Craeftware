/*
 * Long work (generating a project, npm install, an upgrade) runs as a job: the UI gets its id at
 * once and follows its output as server-sent events. Jobs live in memory, for this launch only.
 */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { OF_HELPER } from './helpers.js';

export type JobEvent =
  /** `said`: the words shown as they were written are in this line now. */
  | { type: 'line'; text: string; said?: boolean }
  /** Words being written (D149), to put at `at` in those shown so far. Never kept: the finished line is. */
  | { type: 'live'; text: string; at: number }
  | { type: 'done'; result: unknown }
  | { type: 'failed'; error: string };
/** How long after its end a job keeps its output, for a page that comes back to it. */
const KEEP = 10 * 60_000;
/** Whether an event ends its job. */
const ends = (e: JobEvent) => e.type === 'done' || e.type === 'failed';

export type Job = {
  id: string;
  kind: string;
  events: JobEvent[];
  state: 'running' | 'done' | 'failed';
  listeners: Set<(e: JobEvent) => void>;
  /** The words being written now, for a page that comes to it midway. */
  live: string;
};

export type Log = (text: string) => void;
/** A job's log, which also takes words as they are written (D149). */
export type JobLog = Log & { live(text: string, at: number): void };

export function createJobs() {
  const jobs = new Map<string, Job>();
  const emit = (job: Job, e: JobEvent) => {
    if (e.type === 'live') job.live = job.live.slice(0, e.at) + e.text;
    else job.events.push(e);
    for (const l of job.listeners) l(e);
  };

  /**
   * Its end stays, for a page that slept: without it, it would look at work for ever. Its output goes, and what an
   * AI's turn changed: the conversation has them.
   */
  const over = (job: Job) => {
    job.listeners.clear();
    setTimeout(() => {
      job.events = job.events.filter(ends).map((e) => {
        if (job.kind !== 'ai' || e.type !== 'done' || !e.result || typeof e.result !== 'object') return e;
        const { changes: _changes, ...result } = e.result as { changes?: unknown };
        return { type: 'done', result };
      });
    }, KEEP).unref();
  };

  return {
    /** Start work; its log lines and its end go to whoever follows the job. */
    start(kind: string, work: (log: JobLog) => Promise<unknown>): Job {
      const job: Job = {
        id: crypto.randomBytes(8).toString('hex'),
        kind,
        events: [],
        state: 'running',
        listeners: new Set(),
        live: '',
      };
      jobs.set(job.id, job);
      const log = (text: string) => {
        // what it uses is told before the words themselves
        const said = !!job.live && !/^(context \d+$|usage \{)/.test(text) && !OF_HELPER.test(text);
        if (said) job.live = '';
        emit(job, { type: 'line', text, ...(said ? { said } : {}) });
      };
      void work(Object.assign(log, { live: (text: string, at: number) => emit(job, { type: 'live', text, at }) }))
        .then((result) => {
          job.state = 'done';
          emit(job, { type: 'done', result });
          over(job);
        })
        .catch((e) => {
          job.state = 'failed';
          emit(job, { type: 'failed', error: String(e?.message ?? e) });
          over(job);
        });
      return job;
    },
    get: (id: string) => jobs.get(id),
    /** Wait for a job's end (tests). */
    wait: (id: string) =>
      new Promise<JobEvent>((resolve) => {
        const job = jobs.get(id)!;
        const end = job.events.find(ends);
        if (end) return resolve(end);
        job.listeners.add((e) => ends(e) && resolve(e));
      }),
    /** Follow a job as server-sent events: everything so far, then what comes. */
    stream(job: Job, req: Request, res: Response) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.flushHeaders();
      const send = (e: JobEvent) => {
        res.write(`data: ${JSON.stringify(e)}\n\n`);
        if (ends(e)) res.end();
      };
      job.events.forEach(send);
      if (job.state !== 'running') return;
      if (job.live) send({ type: 'live', text: job.live, at: 0 });
      job.listeners.add(send);
      req.on('close', () => job.listeners.delete(send));
    },
  };
}
export type Jobs = ReturnType<typeof createJobs>;

/** Run a command in a folder, its output into the log; fails on a non-zero exit. */
export function run(command: string, cwd: string, log: Log): Promise<void> {
  return new Promise((resolve, reject) => {
    log(`$ ${command}`);
    const child = spawn(command, { cwd, shell: true, env: { ...process.env, FORCE_COLOR: '0' } });
    let rest = '';
    const take = (chunk: Buffer) => {
      const text = rest + chunk.toString('utf8');
      const lines = text.split(/\r?\n/);
      rest = lines.pop() ?? '';
      lines.filter((l) => l.trim()).forEach(log);
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    child.on('error', reject);
    child.on('close', (code) => {
      if (rest.trim()) log(rest);
      if (code === 0) resolve();
      else reject(new Error(`${command} failed (exit ${code})`));
    });
  });
}
