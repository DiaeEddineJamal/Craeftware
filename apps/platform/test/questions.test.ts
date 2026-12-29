/*
 * An AI's questions (DECISIONS.md D139), with the fake Claude Code asking through the real atelier-browser
 * server: each waits in its own conversation, with or without a page open, is given again to a page that
 * connects, and ends when it is answered, its run stops or its time is up.
 */
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { create } from '@craeftware/cli';
import { createPlatform } from '../server/app.js';
import { createBridge } from '../server/bridge.js';
import { codexMcp } from '../server/connectors.js';
import { createHome } from '../server/home.js';
import { removeFolder, until } from './crash/start.js';
// @ts-expect-error: a plain .mjs helper, shared with the e2e platform
import { fakeAiEnv } from './fake-cli/bin.mjs';

const TOKEN = 'questions-token';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-ask-'));
let server: Server;
let base: string;
let pid: string;
const headers = { authorization: `Bearer ${TOKEN}` };
const api = async (p: string, body?: unknown) => {
  const r = await fetch(`${base}/api${p}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, body: (await r.json()) as any };
};
/** A page of the project: what it is sent, as it comes; `close` leaves. */
function page(view = '') {
  const events: any[] = [];
  const gone = new AbortController();
  void (async () => {
    const r = await fetch(`${base}/api/projects/${pid}/browser/commands?view=${view}`, {
      headers,
      signal: gone.signal,
    });
    let rest = '';
    for await (const chunk of r.body as any) {
      rest += Buffer.from(chunk).toString('utf8');
      const parts = rest.split('\n\n');
      rest = parts.pop()!;
      for (const x of parts) if (x.startsWith('data: ')) events.push(JSON.parse(x.slice(6)));
    }
  })().catch(() => {});
  /** The questions it was given: as they came, or waiting already when it connected. */
  const asked = () => events.flatMap((e) => (e.action ? [e] : (e.asks ?? [])));
  return { events, asked, close: () => gone.abort() };
}
const ask = async (prompt: string) => {
  const cid = (await api(`/projects/${pid}/conversations`, {})).body.id as string;
  const { job } = (await api(`/projects/${pid}/conversations/${cid}/turns`, { cli: 'claude', prompt })).body;
  return { cid, job: job as string };
};
const read = async (cid: string) => (await api(`/projects/${pid}/conversations/${cid}`)).body;
const marks = async () =>
  Object.fromEntries((await api(`/projects/${pid}/conversations`)).body.map((c: any) => [c.id, c.asking]));
const said = async (cid: string) => {
  const c = await until(
    () => read(cid),
    (x) => x.turns[0].outcome !== 'working',
    'the turn ended',
  );
  return c.turns[0].said as string[];
};

beforeAll(async () => {
  const { root } = await create(path.join(dir, 'client'), { from: 'starter', git: false });
  const env = { ...fakeAiEnv().env, CRAEFTWARE_AI_IDLE_MS: '8000' };
  server = createPlatform({ home: createHome(path.join(dir, 'home')), token: TOKEN, aiEnv: env }).listen(
    0,
    '127.0.0.1',
  );
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
  pid = (await api('/projects', { path: root })).body.id;
}, 120_000);
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await removeFolder(dir);
});

// each test starts several programs, slow on a busy computer
vi.setConfig({ testTimeout: 120_000 });

describe('an AI’s questions (D139)', () => {
  it('carry their conversation, two at once, and each answer reaches the AI that asked', async () => {
    const p = page();
    const [a, b] = [await ask('ask me about the colours'), await ask('ask me about the fonts')];
    const asked = await until(
      async () => p.asked(),
      (x) => x.length === 2,
      'both asked',
    );
    const of = (cid: string) => asked.find((x) => x.conversation === cid);
    expect(of(a.cid).args.question).toBe('about the colours');
    expect(of(b.cid).args.question).toBe('about the fonts');
    expect(await marks()).toMatchObject({ [a.cid]: true, [b.cid]: true });
    // a page that opens a conversation at work is told its job
    expect((await read(a.cid)).job).toEqual({ id: a.job, turn: (await read(a.cid)).turns[0].id });
    await api(`/projects/${pid}/browser/results/${of(b.cid).id}`, { ok: true, data: 'Geist' });
    expect(await said(b.cid)).toContain('answer: Geist');
    expect(await marks()).toMatchObject({ [a.cid]: true, [b.cid]: false });
    expect(p.events).toContainEqual({ type: 'settled', id: of(b.cid).id });
    await api(`/projects/${pid}/browser/results/${of(a.cid).id}`, { ok: true, data: 'Red' });
    expect(await said(a.cid)).toContain('answer: Red');
    p.close();
  });

  it('wait with no page open, longer than the silence that stops a run, and show on a page that connects', async () => {
    const { cid } = await ask('get permission');
    await until(marks, (m) => m[cid] === true, 'asked with no page open');
    await new Promise((r) => setTimeout(r, 10_000));
    expect((await read(cid)).turns[0].outcome).toBe('working');
    // a page opens, then is reloaded: both are given the question
    for (let i = 0; i < 2; i++) {
      const p = page();
      const [first] = await until(
        async () => p.events,
        (e) => e.length > 0,
        'connected',
      );
      expect(first).toMatchObject({ type: 'asks', asks: [{ action: 'approve', conversation: cid }] });
      p.close();
      if (i) await api(`/projects/${pid}/browser/results/${first.asks[0].id}`, { ok: true, data: { allow: true } });
    }
    expect((await said(cid)).join('\n')).toContain('"behavior":"allow"');
  });

  it('come with a key that opens their own conversation alone, and nothing once the run ended (D202)', async () => {
    const { cid } = await ask('get permission');
    await until(marks, (m) => m[cid] === true, 'asked');
    // what an AI allowed to run commands could read: the configuration of its own tools
    const runs = path.join(dir, 'home', 'runs');
    const mine = fs
      .readdirSync(runs)
      .map((f) => JSON.parse(fs.readFileSync(path.join(runs, f), 'utf8')))
      .find((r) => r.working && r.temp?.length && r.copy.includes(cid));
    const { FK_TOKEN: key } = JSON.parse(fs.readFileSync(mine.temp[0], 'utf8')).mcpServers['atelier-browser'].env;
    expect(key).not.toBe(TOKEN);
    const as = (p: string, body?: object) =>
      fetch(`${base}/api${p}`, {
        method: body ? 'POST' : 'GET',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: body && JSON.stringify(body),
      });
    const p = page();
    const [asked] = await until(
      async () => p.asked(),
      (x) => x.length > 0,
      'given to the page',
    );
    // it can neither answer its own question, nor apply, nor open a terminal, nor read anything
    for (const [route, body] of [
      [`/projects/${pid}/browser/results/${asked.id}`, { ok: true, data: { allow: true } }],
      [`/projects/${pid}/conversations/${cid}/apply`, { files: ['custom/hooks.ts'] }],
      [`/projects/${pid}/terminals`, {}],
      ['/session'],
      [`/projects/${pid}/conversations/${cid}`],
    ] as const)
      expect((await as(route, body)).status, route).toBe(403);
    // what it asks is its own conversation's, whatever it says
    const other = (await api(`/projects/${pid}/conversations`, {})).body.id;
    const late = new AbortController();
    void fetch(`${base}/api/projects/${pid}/browser/command`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'ask', args: { question: 'mine?' }, conversation: other }),
      signal: late.signal,
    }).catch(() => {});
    const [, second] = await until(
      async () => p.asked(),
      (x) => x.length > 1,
      'asked again',
    );
    expect(second.conversation).toBe(cid);
    late.abort();
    await api(`/projects/${pid}/browser/results/${asked.id}`, { ok: true, data: { allow: true } });
    await said(cid);
    expect((await as(`/projects/${pid}/browser/command`, { action: 'snapshot' })).status).toBe(401);
    p.close();
  });

  it('are kept for the project when the answer is always, and not asked again (D204)', async () => {
    const allowed = async () =>
      (await api(`/forge/settings?project=${pid}`)).body.effective.allowedCommands as string[];
    const p = page();
    const { cid } = await ask('get permission');
    const [asked] = await until(
      async () => p.asked(),
      (x) => x.length > 0,
      'asked',
    );
    expect(asked.args).toEqual({ tool_name: 'Bash', input: { command: 'npm test' }, always: ['npm test'] });
    const answer = await api(`/projects/${pid}/browser/results/${asked.id}`, {
      ok: true,
      data: { allow: true, always: true },
    });
    expect(answer.body).toEqual({ ok: true, kept: ['npm test'] });
    await said(cid);
    expect(await allowed()).toEqual(['npm test']);
    // the same command again waits for no one
    const again = await ask('get permission');
    await said(again.cid);
    expect(p.asked()).toHaveLength(1);
    p.close();
    await fetch(`${base}/api/forge/settings`, {
      method: 'PUT',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ scope: pid, values: { allowedCommands: null } }),
    });
    expect(await allowed()).toEqual([]);
  });

  it('go when their run is stopped, and a late answer is refused', async () => {
    const p = page();
    const { cid } = await ask('ask me anything');
    const [q] = await until(
      async () => p.asked(),
      (x) => x.length === 1,
      'asked',
    );
    await api(`/projects/${pid}/ai/${(await read(cid)).run}/cancel`, {});
    await until(marks, (m) => m[cid] === false, 'no longer waiting');
    expect((await api(`/projects/${pid}/browser/results/${q.id}`, { ok: true })).status).toBe(404);
    p.close();
  });

  it('leave a browser command to one page: the one on its conversation, else the latest', async () => {
    const follows = async (view: string) => {
      const p = page(view);
      await until(
        async () => p.events.length,
        (n) => n > 0,
        'the page follows',
      );
      return p;
    };
    const first = await follows('one');
    const second = await follows('two');
    const command = (conversation: string) =>
      void api(`/projects/${pid}/browser/command`, { action: 'click', args: {}, conversation });
    const clicks = (p: typeof first) => p.events.filter((e: any) => e.action === 'click').length;
    await api(`/projects/${pid}/browser/view`, { view: 'one', conversation: 'c1' });
    command('c1');
    await until(
      async () => clicks(first),
      (n) => n === 1,
      'the page on c1 has it',
    );
    command('c2');
    await until(
      async () => clicks(second),
      (n) => n === 1,
      'the latest has it',
    );
    expect([clicks(first), clicks(second)]).toEqual([1, 1]);
    for (const p of [first, second])
      for (const e of p.events.filter((x: any) => x.action === 'click'))
        await api(`/projects/${pid}/browser/results/${e.id}`, { ok: true });
    first.close();
    second.close();
  });

  it('end when their time is up, and only in their own project', async () => {
    const bridge = createBridge({ person: 50, browser: 50 });
    const asked = bridge.run('p1', 'ask', { question: 'x' }, 'codex', 'c1');
    expect(bridge.asking('p1', 'c1')).toBe(true);
    expect(bridge.asking('p1', 'c2')).toBe(false);
    expect(await asked).toEqual({ ok: false, error: 'No answer came in time.' });
    expect(bridge.asking('p1', 'c1')).toBe(false);
    // the browser itself still needs an open page, and says so at once
    expect(await bridge.run('p1', 'snapshot', {}, 'claude')).toMatchObject({ ok: false });
  });

  it('give Codex the time a person needs', () => {
    const { args } = codexMcp([
      { name: 'atelier-browser', kind: 'stdio', command: 'node', enabled: true, waits: 1860 },
    ]);
    expect(args).toContain('mcp_servers.atelier-browser.tool_timeout_sec=1860');
  });
});
