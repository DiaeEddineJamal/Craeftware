/* A usage limit reached (D154): the request is kept, goes on with the other AI, or by itself after the reset
 * when the person asked for that, and only then. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { failureIn, limitIn } from '../server/ai.js';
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

describe('a request that failed (D205)', () => {
  it('says why, and is tried again as it was, by the same AI or the other', async () => {
    const c = await start();
    const note = 'the hidden note';
    expect(await c.ask('break with "API Error: Unable to connect to API (ECONNRESET)"', { note })).toMatchObject({
      error: 'ai_offline',
    });
    const one = await c.read();
    expect(one.turns).toHaveLength(1);
    expect(one.turns[0].why).toEqual({ code: 'ai_offline', said: 'API Error: Unable to connect to API (ECONNRESET)' });
    // what the page needs, not the request itself
    expect(one.failed).toEqual({ turn: one.turns[0].id, cli: 'claude' });
    const kept = () =>
      JSON.parse(fs.readFileSync(path.join(open.home.dir, 'conversations', c.pid, `${c.cid}.json`), 'utf8')).failed;
    expect(kept().body.note).toBe(note);
    const [row] = (await open.api(`/projects/${c.pid}/conversations`)).body;
    expect(row.last).toEqual({ id: one.turns[0].id, how: 'failed' });
    const r = await open.api(c.at('/continue'), { cli: 'codex' });
    await open.app.jobs.wait(r.body.job);
    const two = await c.read();
    expect(two.turns.map((t: any) => t.cli)).toEqual(['claude', 'codex']);
    expect(two.turns[1].prompt).toBe(two.turns[0].prompt);
    expect(two.failed).toBeUndefined();
  });

  it('is gone with the next message, and stopping leaves nothing to try again', async () => {
    const c = await start();
    await c.ask('break with "something new"');
    expect((await c.read()).turns[0].why).toEqual({ code: 'ai_failed', said: 'something new' });
    await c.ask('make it better');
    expect((await c.read()).failed).toBeUndefined();
    expect((await open.api(c.at('/continue'), {})).body.error).toBe('limit_gone');
    const job = (await c.start('stay a while')).body.job;
    await new Promise((r) => setTimeout(r, 1000));
    await open.api(c.at('/stop'), {});
    await open.app.jobs.wait(job);
    const { failed, turns } = await c.read();
    expect([failed, turns.at(-1).why, turns.at(-1).outcome]).toEqual([undefined, undefined, 'stopped']);
  });

  it('takes the model picked since, when its own was not available', async () => {
    const c = await start();
    expect(
      await c.ask('break with "There is an issue with the selected model (haiku)."', { model: 'haiku' }),
    ).toMatchObject({ error: 'ai_model' });
    const r = await open.api(c.at('/continue'), { choice: { model: 'opus' } });
    await open.app.jobs.wait(r.body.job);
    expect((await c.read()).turns.map((t: any) => t.model)).toEqual([
      expect.stringContaining('haiku'),
      expect.stringContaining('opus'),
    ]);
  });

  it('keeps what an answer rests on, what was refused, and the name it gives; nothing of a slow service (D207)', async () => {
    const c = await start();
    const { body } = await c.start('look it up');
    await open.app.jobs.wait(body.job);
    const log = open.app.jobs.get(body.job)!.events.flatMap((e) => (e.type === 'line' ? [e.text] : []));
    expect(log).toContain('retry {"n":1,"of":10,"busy":true}');
    // over as soon as it writes
    expect(log.indexOf('retry {}')).toBeGreaterThan(0);
    const { turns, title } = await c.read();
    expect(turns[0].said).toEqual(['It breathes. [Lime](https://www.a.org/lime) Also https://d.org/unseen.']);
    // opened, or found and linked to; not all it found, nor an address it never saw
    expect(turns[0].sources).toEqual([
      { url: 'https://c.org/opened' },
      { title: 'Lime, explained', url: 'https://a.org/lime/?utm_source=x' },
    ]);
    expect(turns[0].denied).toEqual([
      { tool: 'Edit', what: expect.stringContaining('elsewhere/x.txt'), why: 'That folder is not yours.' },
      { tool: 'Bash', what: 'rm x' },
    ]);
    expect(title).toBe('Lime plaster at home');
    // a name given by the person stays
    const d = await open.conversation(c.pid);
    const job = (await d.start('stay a while then look it up')).body.job;
    await open.api(d.at(), { title: 'Mine' }, 'PATCH');
    await open.api(d.at('/stop'), {});
    await open.app.jobs.wait(job);
    await d.ask('look it up');
    expect((await d.read()).title).toBe('Mine');
  });

  it('is no failure when Codex gets over a cut', async () => {
    const c = await start();
    expect(await c.ask('the network drops', { cli: 'codex' })).toMatchObject({ type: 'done' });
    const d = await open.conversation(c.pid);
    expect(await d.ask('the network drops for good', { cli: 'codex' })).toMatchObject({ error: 'ai_offline' });
  });
});

it('reads why a CLI failed in its own sentence (D205)', () => {
  const code = (said?: string) => failureIn(said).code;
  expect(code('OAuth token revoked. Please run /login')).toBe('ai_signed_out');
  expect(code('Your refresh token has expired. Please log out and sign in again.')).toBe('ai_signed_out');
  expect(code('Prompt is too long')).toBe('ai_too_long');
  expect(code("Codex ran out of room in the model's context window.")).toBe('ai_too_long');
  expect(code('There is an issue with the selected model (x). It may not exist')).toBe('ai_model');
  expect(code('Repeated 529 Overloaded errors')).toBe('ai_overloaded');
  expect(code('exceeded retry limit, last status: 503 Service Unavailable')).toBe('ai_overloaded');
  // the cause inside the wrapper
  expect(code('stream disconnected before completion: We are at capacity')).toBe('ai_overloaded');
  expect(code('stream disconnected before completion: error sending request')).toBe('ai_offline');
  // Codex with no network, as it said it here (0.179.0)
  expect(code('workspace routing discovery failed')).toBe('ai_offline');
  // a number is no status by itself
  expect(code('Tool 401 of 529 ended')).toBe('ai_failed');
  expect(failureIn('a\n  new one').details).toEqual({ said: 'a new one' });
  expect(failureIn(undefined).details).toEqual({});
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
