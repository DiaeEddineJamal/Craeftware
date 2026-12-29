/*
 * The reply as it is written (DECISIONS.md D149), with the fake Claude Code writing piece by piece: a page
 * gets the words, one that comes midway gets those so far, and only the finished text is kept.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { create } from '@craeftware/cli';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { JobEvent } from '../server/jobs.js';
import { removeFolder, until } from './crash/start.js';
import { serve } from './serve.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-live-'));
let p: Awaited<ReturnType<typeof serve>>;
let pid = '';
beforeAll(async () => {
  const { root } = await create(path.join(dir, 'client'), { from: 'starter', git: false });
  p = await serve(dir);
  pid = (await p.api('/projects', { path: root })).body.id;
}, 120_000);
afterAll(async () => {
  await p.close();
  await removeFolder(dir);
});
/** Everything a job sends a page that follows it from now on. */
const follow = (id: string) => {
  const events: JobEvent[] = [];
  p.app.jobs.get(id)!.listeners.add((e) => events.push(e));
  return events;
};

describe('the reply as it is written (D149)', () => {
  it('comes piece by piece, then whole, in the same event that clears it', async () => {
    const c = await p.conversation(pid);
    const { body } = await c.start('write slowly');
    const events = follow(body.job);
    expect((await p.app.jobs.wait(body.job)).type).toBe('done');
    // what a page shows, event after event
    const shown: string[] = [];
    let live = '';
    const said: string[] = [];
    for (const e of events) {
      if (e.type === 'live') live = live.slice(0, e.at) + e.text;
      if (e.type === 'line' && e.said) {
        said.push(live, e.text);
        live = '';
      }
      shown.push(live);
    }
    expect(shown.filter((x) => x.startsWith('First, the')).length).toBeGreaterThan(2);
    // the words shown last are the beginning of the text that takes their place
    expect(said[1]).toContain('while it is still wet.');
    expect(said[1]!.startsWith(said[0]!)).toBe(true);
    expect(said[3]).toBe('Then the colours, before it dries.');
    expect(live).toBe('');
    // kept once, whole, without a trace of the pieces
    const job = p.app.jobs.get(body.job)!;
    expect(job.events.some((e) => e.type === 'live')).toBe(false);
    const { turns } = await c.read();
    expect(turns[0].said.filter((x: string) => x.includes('plaster'))).toEqual([
      'First, the **plaster** goes on the wall while it is still wet.',
    ]);
    expect(turns[0].memory).toEqual(['The walls are lime.']);
    await p.api(c.at('/discard'), {});
  });

  it('gives a page that comes midway the words so far, and keeps them after Stop', async () => {
    const c = await p.conversation(pid);
    const { body } = await c.start('write and wait');
    const job = await until(
      async () => p.app.jobs.get(body.job)!,
      (j) => j.live === 'Half of a sentence',
      'half written',
    );
    const abort = new AbortController();
    const res = await fetch(`${p.base}/jobs/${job.id}/events`, {
      headers: { authorization: `Bearer ${p.token}` },
      signal: abort.signal,
    });
    let text = '';
    const reader = res.body!.getReader();
    while (!text.includes('"live"')) text += Buffer.from((await reader.read()).value!).toString();
    expect(text).toContain('data: {"type":"live","text":"Half of a sentence","at":0}');
    abort.abort();
    const run = job.events.map((e) => (e.type === 'line' && /^run (\w+)/.exec(e.text)?.[1]) || '').find(Boolean);
    await p.api(`/projects/${pid}/ai/${run}/cancel`, {});
    await p.app.jobs.wait(job.id);
    expect((await c.read()).turns[0]).toMatchObject({ outcome: 'stopped', said: ['Half of a sentence'] });
  });
});
