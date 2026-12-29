/* A plan before the work, and changes read by another AI (D189), with the pretend Claude Code and Codex. */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { auditRequest, findingsIn, markOf } from '../server/audit.js';
import { serve } from './serve.js';

vi.setConfig({ testTimeout: 120_000 });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-plan-'));
let s: Awaited<ReturnType<typeof serve>>;
let root: string;
let pid: string;
beforeAll(async () => void (s = await serve(dir, {}, { limitMargin: 0 })));
afterAll(async () => {
  await s.close();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});
beforeEach(async () => {
  root = fs.mkdtempSync(path.join(dir, 'app-'));
  fs.writeFileSync(path.join(root, 'notes.txt'), 'one\n');
  spawnSync('git', ['init', '--quiet'], { cwd: root });
  pid = await s.scratch(root);
});
type Saved = { cli: string; messages: string[]; args: string[][] };
/** The sessions the pretend AIs hold for a conversation, by AI. */
const session = (cid: string, cli: string) =>
  fs
    .readdirSync(path.join(s.bin, 'sessions'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(s.bin, 'sessions', f), 'utf8')) as Saved & { cwd: string })
    .find((x) => x.cli === cli && path.basename(x.cwd) === cid)!;
const after = (args: string[], name: string) => args[args.indexOf(name) + 1];

describe('a plan first', () => {
  it('changes nothing whatever is allowed, then is carried out in the same session with the usual rights', async () => {
    const c = await s.conversation(pid);
    await c.ask('a new page', { plan: true, permission: 'full' });
    let { turns, review } = await c.read();
    expect(turns[0]).toMatchObject({ plan: {}, outcome: 'pending', files: [] });
    // approving is what comes next, not the AI's own question
    expect(turns[0].next).toBeUndefined();
    expect(review?.changes ?? []).toEqual([]);

    await c.ask('go ahead', { approve: true, permission: 'edit' });
    ({ turns, review } = await c.read());
    expect(turns[0].plan).toEqual({ approved: 'claude' });
    expect(turns[1].plan).toBeUndefined();
    expect(review.changes.map((x: any) => x.path)).toEqual(['core/x.ts']);
    const { args, messages } = session(c.cid, 'claude');
    expect(args.map((a) => after(a, '--permission-mode'))).toEqual(['plan', 'acceptEdits']);
    // nothing to write with, not even a copy of the plan in the person's own ~/.claude
    expect(args.map((a) => after(a, '--tools')!.split(',').includes('Write'))).toEqual([false, true]);
    expect(messages[1]).toContain('approved the plan above');
    expect(messages[1]).not.toContain('Change nothing now');

    // once only
    expect((await c.start('again', { approve: true })).body.error).toBe('plan_gone');
  });

  it('is handed whole to the other AI', async () => {
    const c = await s.conversation(pid);
    await c.ask('a new page', { plan: true });
    await c.ask('go ahead', { cli: 'codex', approve: true, alone: true });
    const [given] = session(c.cid, 'codex').messages;
    expect(given).toContain('a plan the person approved');
    // past what an ordinary answer is cut to
    expect(given).toContain('3. The last step.');
    expect((await c.read()).turns[0].plan).toEqual({ approved: 'codex' });
  });

  it('is not there to approve once the conversation went on', async () => {
    const c = await s.conversation(pid);
    await c.ask('a new page', { plan: true });
    await c.ask('append two to notes.txt');
    expect((await c.start('go ahead', { approve: true })).body.error).toBe('plan_gone');
  });

  it('is still approved when its AI met its usage limit meanwhile', async () => {
    const c = await s.conversation(pid);
    await c.ask('a new page', { plan: true });
    await c.ask('hit the limit for 2 seconds', { approve: true });
    expect((await c.read()).turns.at(-1)).toMatchObject({ outcome: 'failed', limit: true });
    await new Promise((r) => setTimeout(r, 3000));
    const r = await s.api(c.at('/continue'), {});
    expect(r.status).toBe(200);
    await s.app.jobs.wait(r.body.job);
    expect((await c.read()).review.changes).toHaveLength(1);
    expect(session(c.cid, 'claude').messages.at(-1)).toContain('approved the plan above');
  });
});

describe('changes read by another AI', () => {
  const audit = async (c: Awaited<ReturnType<typeof s.conversation>>, cli: string) => {
    const r = await s.api(c.at('/audit'), { cli });
    return { ...r, end: r.status === 200 ? await s.app.jobs.wait(r.body.job) : null };
  };
  const given = () => JSON.parse(fs.readFileSync(path.join(s.bin, 'review.json'), 'utf8'));

  it.each(['claude', 'codex'])(
    'by %s: read only, without the connectors, what it finds kept with them',
    async (cli) => {
      fs.writeFileSync(path.join(root, 'REVIEW.md'), 'Look at the prices first.');
      const c = await s.conversation(pid);
      await c.ask('append two to notes.txt');
      expect((await audit(c, cli)).end).toEqual({ type: 'done', result: { findings: 2 } });

      const { args, prompt, cwd } = given();
      expect(prompt).toContain('append two to notes.txt');
      expect(prompt).toContain('+two');
      expect(prompt).toContain('Look at the prices first.');
      if (cli === 'claude') {
        // held here: with the account's connectors a small review cost 640,000 tokens (D189)
        expect(args).toContain('--strict-mcp-config');
        expect(args).not.toContain('--mcp-config');
        expect(args).toContain('--no-session-persistence');
        expect(after(args, '--permission-mode')).toBe('plan');
        expect(after(args, '--tools')).toBe('Read,Glob,Grep');
        expect(path.basename(cwd)).toBe(c.cid);
      } else {
        expect(after(args, '--sandbox')).toBe('read-only');
        expect(args).toEqual(expect.arrayContaining(['--ephemeral', '--ignore-user-config', '--output-schema']));
        expect(path.basename(after(args, '-C')!)).toBe(c.cid);
      }

      const { audit: a, turns } = await c.read();
      expect(a).toMatchObject({ cli, old: false });
      expect(a.findings).toMatchObject([
        { file: 'core/x.ts', line: 1, severity: 'high', title: 'x is wrong' },
        { file: 'notes.txt', line: null, severity: 'medium' },
      ]);
      // it is no message of the conversation
      expect(turns).toHaveLength(1);

      const [x, y] = a.findings;
      await s.api(c.at('/audit'), { ids: [x.id], state: 'dismissed' }, 'PATCH');
      await s.api(c.at('/audit'), { ids: [y.id], state: 'sent' }, 'PATCH');
      expect((await c.read()).audit.findings.map((f: any) => f.state)).toEqual(['dismissed', 'sent']);
      await s.api(c.at('/audit'), { ids: [x.id], state: null }, 'PATCH');
      expect((await c.read()).audit.findings[0].state).toBeUndefined();

      // the next change makes it old; the end of the changes ends it
      await c.ask('append three to notes.txt');
      expect((await c.read()).audit.old).toBe(true);
      await s.api(c.at('/discard'), {});
      expect((await c.read()).audit).toBeUndefined();
    },
  );

  it('is still of the same changes whatever the project gets, and tells the next one what is open', async () => {
    const c = await s.conversation(pid);
    await c.ask('append two to notes.txt');
    await audit(c, 'codex');
    // the project has a file of that name by now, from another conversation
    fs.mkdirSync(path.join(root, 'core'), { recursive: true });
    fs.writeFileSync(path.join(root, 'core', 'x.ts'), 'mine\n');
    // read again, as after a restart
    s.app.ai.edited((await c.read()).run);
    const { audit: a, review } = await c.read();
    expect(review.changes.find((x: any) => x.path === 'core/x.ts').kind).toBe('changed');
    expect(a.old).toBe(false);
    expect(given().prompt).not.toContain('An earlier review');
    await s.api(c.at('/audit'), { ids: [a.findings[1].id], state: 'dismissed' }, 'PATCH');
    await audit(c, 'claude');
    const [, open, dismissed] = given().prompt.split(/An earlier review found|The person dismissed this/);
    expect(open).toContain('core/x.ts:1: x is wrong');
    expect(open).not.toContain('Notes are thin');
    expect(dismissed).toContain('Notes are thin');
  });

  it('says when nothing was found, and when the answer cannot be read', async () => {
    const c = await s.conversation(pid);
    expect((await audit(c, 'codex')).body.error).toBe('audit_nothing');
    await c.ask('all is well');
    await audit(c, 'codex');
    expect((await c.read()).audit).toMatchObject({ findings: [], old: false });

    const other = await s.conversation(pid);
    await other.ask('answer in prose');
    expect((await audit(other, 'codex')).end).toMatchObject({ type: 'failed', error: 'audit_unread' });
    expect((await other.read()).audit).toBeUndefined();
  });

  it('stops when asked, and gives way to a new request', async () => {
    const c = await s.conversation(pid);
    await c.ask('review slowly');
    const start = async () => {
      const r = await s.api(c.at('/audit'), { cli: 'codex' });
      expect(r.status).toBe(200);
      return s.app.jobs.wait(r.body.job);
    };
    const first = start();
    await vi.waitFor(async () => expect((await c.read()).auditing).toBe(true), 30_000);
    expect((await s.api(c.at('/audit'), { cli: 'claude' })).body.error).toBe('audit_running');
    await s.api(c.at('/audit'), undefined, 'DELETE');
    expect(await first).toMatchObject({ type: 'failed', error: 'ai_stopped' });
    expect((await c.read()).auditing).toBeUndefined();

    const second = start();
    await vi.waitFor(async () => expect((await c.read()).auditing).toBe(true), 30_000);
    await c.ask('append two to notes.txt');
    expect(await second).toMatchObject({ type: 'failed', error: 'ai_stopped' });
    expect((await c.read()).audit).toBeUndefined();
  });
});

describe('the request and its answer', () => {
  const change = (p: string, diff: string) => ({ path: p, kind: 'changed' as const, diff });
  it('leaves out what is too long, and says which', () => {
    const { text, long } = auditRequest({ changes: [change('a', 'x'.repeat(200_000)), change('b', '+b')], asked: [] });
    expect(long).toEqual(['a']);
    expect(text).toContain('a (changed): too long to be here');
    expect(text).toContain('+b');
  });
  it('reads an answer in a fence or after words, once each, and nothing that is not one', () => {
    const f = { file: 'C:\\copy\\A.ts', line: 3, severity: 'low', title: 'T', why: 'W' };
    const text = `Here:\n\`\`\`json\n${JSON.stringify({ findings: [f, f, { file: 'b' }, null] })}\n\`\`\``;
    const found = findingsIn(text, 'C:\\copy', [{ path: 'a.ts' }]);
    expect(found).toMatchObject([{ file: 'a.ts', line: 3, severity: 'low' }]);
    expect(findingsIn('{"findings": "none"}', '/c', [])).toBeNull();
    expect(findingsIn('{"findings":[]}', '/c', [])).toEqual([]);
  });
  it('marks the same changes alike, in any order', () => {
    const [a, b] = [change('a', '1'), change('b', '2')];
    expect(markOf([a, b])).toBe(markOf([b, a]));
    expect(markOf([a, b])).not.toBe(markOf([a, change('b', '3')]));
  });
});
