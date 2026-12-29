/*
 * The helpers an AI starts, and a command's whole output (DECISIONS.md D195), over the routes with the fake Claude
 * Code: each helper's steps are its own, one left in the background is waited for, and one can be stopped alone.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { codexHelpers } from '../server/helpers.js';
import { removeFolder, until } from './crash/start.js';
import { serve } from './serve.js';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 60_000 });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-helpers-'));
let p: Awaited<ReturnType<typeof serve>>;
let pid: string;
beforeAll(async () => {
  const root = path.join(dir, 'app');
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'notes.txt'), 'one\n');
  p = await serve(dir);
  pid = await p.scratch(root);
});
afterAll(async () => {
  await p.close();
  await removeFolder(dir);
});
const last = async (c: Awaited<ReturnType<typeof p.conversation>>) => (await c.read()).turns.at(-1);
const byName = (t: any, name: string) => t.helpers.find((h: any) => h.name === name);

describe('helpers', () => {
  it('are kept with their turn, what each did beside it and not in the conversation', async () => {
    const c = await p.conversation(pid);
    await c.ask('start two helpers');
    const t = await last(c);
    expect(t.helpers).toHaveLength(2);
    expect(byName(t, 'Read the hooks')).toMatchObject({
      ...{ state: 'done', task: 'Please: Read the hooks', result: 'The hooks are **fine**.', tokens: 1200, ms: 3400 },
      ...{ steps: expect.arrayContaining(['Read custom/hooks.ts']), tools: [{ command: 'ls custom', exit: 0 }] },
    });
    expect(byName(t, 'Check the texts')).toMatchObject({ state: 'failed', result: 'No texts here.', tools: [] });
    expect(byName(t, 'Read the hooks').steps.join()).not.toContain('Handback');
    expect(t.said.join()).not.toContain('Words of the helper');
    expect(t.actions.join()).not.toContain('hooks.ts');
    expect(t.tools ?? []).toEqual([]);
  });

  it('left in the background are waited for, and a message sent meanwhile is answered', async () => {
    const c = await p.conversation(pid);
    const { job } = (await c.start('start a helper behind')).body;
    await until(c.read, () => p.app.jobs.get(job)!.events.some((e: any) => /^usage/.test(e.text)), 'it answered');
    expect((await p.api(c.at('/steer'), { text: 'and this too' })).body).toMatchObject({ mode: 'live' });
    expect(await p.app.jobs.wait(job)).toMatchObject({ type: 'done' });
    const t = await last(c);
    expect(t.said).toEqual(
      expect.arrayContaining(['Noted while working: and this too', 'What came of it: all is well.']),
    );
    expect(byName(t, 'Behind')).toMatchObject({ kind: 'agent', state: 'done', result: 'All read.' });
  });

  it('of a workflow each stand on their own', async () => {
    const c = await p.conversation(pid);
    await c.ask('start a workflow');
    const { helpers } = await last(c);
    const flow = helpers.find((h: any) => h.kind === 'flow');
    expect(flow).toMatchObject({ name: 'review-all', state: 'done' });
    expect(helpers.filter((h: any) => h.group === flow.id)).toMatchObject([
      { name: 'reviewer 1', state: 'done', ms: 900, result: 'Nothing wrong.' },
      { name: 'reviewer 2', state: 'done' },
    ]);
  });

  it('can be stopped one at a time, and stop with the run', async () => {
    const c = await p.conversation(pid);
    const { job } = (await c.start('start a helper behind for long')).body;
    const works = (x: any) => p.app.jobs.get(job)!.events.some((e: any) => /^usage/.test(e.text)) && x.turns.length;
    await until(c.read, works, 'it works');
    expect((await p.api(c.at('/helpers/nobody/stop'), {})).body.error).toBe('ai_helper_over');
    expect((await p.api(c.at('/helpers/w1/stop'), {})).status).toBe(200);
    await p.app.jobs.wait(job);
    expect(byName(await last(c), 'Behind').state).toBe('stopped');
    expect((await last(c)).said).toContain('It was stopped.');
    expect((await p.api(c.at('/helpers/w1/stop'), {})).status).toBe(409);

    const other = await p.conversation(pid);
    const held = (await other.start('start two helpers and hold them')).body.job;
    const run = () => p.app.jobs.get(held)!.events.map((e: any) => e.text ?? '');
    await until(other.read, () => run().some((l) => l.includes('Reading fr.json')), 'they work');
    await p.api(other.at('/stop'), {});
    await p.app.jobs.wait(held);
    expect((await last(other)).helpers.map((h: any) => h.state)).toEqual(['stopped', 'stopped']);
  });
});

it('keeps a long output whole, beside the end shown with its command', async () => {
  const c = await p.conversation(pid);
  await c.ask('print a lot');
  const [ran] = (await last(c)).tools;
  expect(ran.output.length).toBe(6000);
  const { output } = (await p.api(c.at(`/outputs/${ran.whole}`))).body;
  expect(output.split('\n')).toHaveLength(2000);
  expect((await p.api(c.at('/outputs/..%2F..%2Fplatform'))).status).toBe(404);
});

it('reads a helper of Codex from its own session file, after the copy it begins with', () => {
  const id = '019a-helper-0001';
  const folder = path.join(dir, 'codex', 'sessions', '2026', '12', '26');
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `rollout-x-${id}.jsonl`);
  const line = (payload: object) => `${JSON.stringify({ type: 'event_msg', payload })}\n`;
  const ran = (command: string) =>
    line({
      type: 'item_completed',
      item: { type: 'command_execution', command, aggregated_output: 'ok', exit_code: 0 },
    });
  const h = codexHelpers({ CODEX_HOME: path.join(dir, 'codex') }, (command) => `tool ${command}`);
  const item = { type: 'collab_tool_call', tool: 'spawn_agent', receiver_thread_ids: [id], status: 'completed' };
  expect(h.read({ type: 'item.completed', item }).join()).toContain('"state":"working"');
  expect(h.look()).toEqual([]);
  fs.writeFileSync(
    file,
    line({ agent_nickname: 'Ada' }) +
      line({ type: 'task_started' }) +
      ran('of the parent') +
      line({ type: 'task_started' }),
  );
  expect(h.look()).toEqual([`helper {"name":"Ada","id":"${id}"}`]);
  // half a line is read once it is whole
  const next = ran('npm test');
  fs.appendFileSync(file, next.slice(0, 30));
  expect(h.look()).toEqual([]);
  fs.appendFileSync(file, next.slice(30));
  expect(h.look()[0]).toBe(`@helper ${id} tool npm test`);
  fs.appendFileSync(file, line({ type: 'task_complete', last_agent_message: 'All good.', duration_ms: 5000 }));
  expect(h.look().join()).toContain('"result":"All good."');
  expect(h.end()).toEqual([]);
});
