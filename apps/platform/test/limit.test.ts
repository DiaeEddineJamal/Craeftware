/* A usage limit reached (D154): the request is kept, goes on with the other AI, or by itself after the reset
 * when the person asked for that, and only then. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { limitIn } from '../server/ai.js';
import { removeFolder } from './crash/start.js';
import { serve } from './serve.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-limit-'));
let open: Awaited<ReturnType<typeof serve>>;
const until = async (check: () => Promise<boolean>, what: string) => {
  for (const end = Date.now() + 30_000; Date.now() < end; await new Promise((r) => setTimeout(r, 100)))
    if (await check()) return;
  throw new Error(`never: ${what}`);
};
const start = async (options: Parameters<typeof serve>[2] = {}) => {
  open = await serve(dir, {}, { limitMargin: 200, ...options });
  const pid = await open.scratch(fs.mkdtempSync(path.join(dir, 'app-')));
  return { pid, ...(await open.conversation(pid)) };
};
beforeEach(() => async () => void (await open.close()));
afterAll(() => removeFolder(dir), 60_000);

// many git and CLI starts each, slow on a busy computer
vi.setConfig({ testTimeout: 120_000 });

describe('a usage limit', () => {
  it('is named, keeps the request, and never starts it again unasked', async () => {
    const c = await start();
    expect(await c.ask('hit the limit for 1 second', { note: 'the hidden note' })).toMatchObject({ error: 'ai_limit' });
    const { limited, turns } = await c.read();
    expect(limited).toMatchObject({ cli: 'claude', name: 'five_hour', at: null });
    expect(limited.resetsAt).toBeGreaterThan(Date.now() - 2000);
    // what the page needs, not the request itself
    expect(limited.body).toBeUndefined();
    expect(turns[0]).toMatchObject({ outcome: 'failed', limit: true });
    await new Promise((r) => setTimeout(r, 2500));
    expect((await c.read()).turns).toHaveLength(1);
  });

  it('goes on with the other AI, whatever the message mentions', async () => {
    const c = await start();
    expect(await c.ask('@Claude hit the limit for 60 seconds')).toMatchObject({ error: 'ai_limit' });
    const r = await open.api(c.at('/continue'), { cli: 'codex' });
    expect(r.status).toBe(200);
    await open.app.jobs.wait(r.body.job);
    const { turns, limited } = await c.read();
    expect(turns.map((t: any) => t.cli)).toEqual(['claude', 'codex']);
    expect(turns[1].prompt).toBe('@Claude hit the limit for 60 seconds');
    expect(limited).toBeUndefined();
  });

  it('goes on by itself after the reset once asked, and is shown in the list until then', async () => {
    const c = await start();
    expect(await c.ask('hit the limit for 3 seconds')).toMatchObject({ error: 'ai_limit' });
    const waiting = (await open.api(c.at('/continue'), { wait: true })).body.limited;
    expect(waiting.at).toBe(waiting.resetsAt + 200);
    const [row] = (await open.api(`/projects/${c.pid}/conversations`)).body;
    expect(row.waitsUntil).toBe(waiting.at);
    await until(async () => (await c.read()).turns.at(-1).outcome === 'pending', 'it went on');
    const { turns, limited } = await c.read();
    expect(turns.map((t: any) => t.outcome)).toEqual(['failed', 'pending']);
    expect(limited).toBeUndefined();
  });

  it('can be called off, and another request takes its place', async () => {
    const c = await start();
    expect(await c.ask('hit the limit for 2 seconds')).toMatchObject({ error: 'ai_limit' });
    await open.api(c.at('/continue'), { wait: true });
    const off = await open.api(c.at('/continue'), undefined, 'DELETE');
    expect(off.body.limited.at).toBeNull();
    await new Promise((r) => setTimeout(r, 3000));
    expect((await c.read()).turns).toHaveLength(1);
    expect((await open.api(c.at('/continue'), { wait: true })).body.error).toBe('limit_passed');
    await c.ask('something else');
    expect((await c.read()).limited).toBeUndefined();
    expect((await open.api(c.at('/continue'), {})).body.error).toBe('limit_gone');
  });

  it('survives a restart: still waiting, or asking again when the time passed meanwhile', async () => {
    const home = fs.mkdtempSync(path.join(dir, 'home-'));
    const c = await start({ home });
    expect(await c.ask('hit the limit for 60 seconds')).toMatchObject({ error: 'ai_limit' });
    await open.api(c.at('/continue'), { wait: true });
    await open.close();
    const file = path.join(home, 'conversations', c.pid, `${c.cid}.json`);
    const set = (at: number) => {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      Object.assign(saved.limited, { at, resetsAt: at });
      fs.writeFileSync(file, JSON.stringify(saved));
    };
    // passed while it was closed: nothing starts, the page is told so
    set(Date.now() - 1000);
    open = await serve(dir, {}, { home });
    await new Promise((r) => setTimeout(r, 1500));
    const asked = (await open.api(c.at())).body;
    expect(asked.turns).toHaveLength(1);
    expect(asked.limited.at).toBeLessThan(Date.now());
    await open.close();
    // still to come: it goes at its time
    set(Date.now() + 4000);
    open = await serve(dir, {}, { home });
    await until(async () => (await open.api(c.at())).body.turns.length === 2, 'it went on after the restart');
  });
});

describe('reading a CLI’s words about its limit', () => {
  const window = { name: 'seven_day', used: 1, resetsAt: Date.now() + 3_600_000 };
  it('takes Codex’s sentence and its own figures', () => {
    const line = JSON.stringify({
      type: 'turn.failed',
      error: { message: 'You’ve hit your usage limit. Try again later.' },
    });
    expect(limitIn(line, () => ({ at: 0, windows: [window] }))).toEqual({
      name: 'seven_day',
      resetsAt: window.resetsAt,
    });
    expect(limitIn(line, () => undefined)).toEqual({ name: 'other', resetsAt: null });
  });
  it('takes nothing else for one', () => {
    const say = (e: object) => limitIn(JSON.stringify(e), () => undefined);
    expect(
      say({ type: 'assistant', message: { content: [{ type: 'text', text: "You've hit your usage limit" }] } }),
    ).toBeNull();
    expect(say({ type: 'turn.failed', error: { message: 'context length limit exceeded' } })).toBeNull();
    expect(say({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed' } })).toBeNull();
  });
});
