/*
 * Long work (generating a project, npm install, an upgrade) runs as a job: the UI gets its id at
 * once and follows its output as server-sent events. Jobs live in memory, for this launch only.
 */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import type { Request, Response } from 'express';

export type JobEvent =
  { type: 'line'; text: string } | { type: 'done'; result: unknown } | { type: 'failed'; error: string };

export type Job = {
  id: string;
  kind: string;
  events: JobEvent[];
  state: 'running' | 'done' | 'failed';
  listeners: Set<(e: JobEvent) => void>;
};

export type Log = (text: string) => void;

export function createJobs() {
  const jobs = new Map<string, Job>();
  const emit = (job: Job, e: JobEvent) => {
    job.events.push(e);
    for (const l of job.listeners) l(e);
  };

  return {
    /** Start work; its log lines and its end go to whoever follows the job. */
    start(kind: string, work: (log: Log) => Promise<unknown>): Job {
      const job: Job = {
        id: crypto.randomBytes(8).toString('hex'),
        kind,
        events: [],
        state: 'running',
        listeners: new Set(),
      };
      jobs.set(job.id, job);
      void work((text) => emit(job, { type: 'line', text }))
        .then((result) => {
          job.state = 'done';
          emit(job, { type: 'done', result });
        })
        .catch((e) => {
          job.state = 'failed';
          emit(job, { type: 'failed', error: String(e?.message ?? e) });
        });
      return job;
    },
    get: (id: string) => jobs.get(id),
    /** Wait for a job's end (tests). */
    wait: (id: string) =>
      new Promise<JobEvent>((resolve) => {
        const job = jobs.get(id)!;
        const end = job.events.find((e) => e.type !== 'line');
        if (end) return resolve(end);
        job.listeners.add((e) => e.type !== 'line' && resolve(e));
      }),
    /** Follow a job as server-sent events: everything so far, then what comes. */
    stream(job: Job, req: Request, res: Response) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.flushHeaders();
      const send = (e: JobEvent) => {
        res.write(`data: ${JSON.stringify(e)}\n\n`);
        if (e.type !== 'line') res.end();
      };
      job.events.forEach(send);
      if (job.state !== 'running') return;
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
