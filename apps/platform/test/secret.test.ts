/* A password the AI asks for (D211): kept as a variable of the project, its value never told, nor in the conversation. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, it, vi } from 'vitest';
import { removeFolder } from './crash/start.js';
import { serve } from './serve.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-secret-'));
let open: Awaited<ReturnType<typeof serve>>;
afterAll(async () => {
  await open.close();
  await removeFolder(dir);
}, 60_000);

it('keeps it as a variable of the project, and tells the AI its name only', async () => {
  open = await serve(dir);
  const pid = await open.scratch(fs.mkdtempSync(path.join(dir, 'app-')));
  const c = await open.conversation(pid);
  const asks = (args: object) =>
    open.api(`/projects/${pid}/browser/command`, { action: 'secret', args, agent: 'claude', conversation: c.cid });
  // a name the AI programs use themselves, or no name at all
  for (const name of ['PATH', 'OPENAI_API_KEY', 'not a name', undefined])
    expect((await asks({ name, why: 'x' })).body).toMatchObject({
      ok: false,
      error: expect.stringMatching(/STRIPE_KEY/),
    });
  const waiting = async () => {
    const page = await fetch(`${open.base}/projects/${pid}/browser/commands`, {
      headers: { authorization: `Bearer ${open.token}` },
    });
    const reader = page.body!.getReader();
    const { value } = await reader.read();
    await reader.cancel();
    return JSON.parse(new TextDecoder().decode(value).split('\n')[0]!.slice(6)).asks;
  };
  const said = asks({ name: 'STRIPE_KEY', why: 'to test the payments' });
  const [ask] = await vi.waitFor(async () => {
    const all = await waiting();
    expect(all).toHaveLength(1);
    return all;
  });
  expect(ask).toMatchObject({ action: 'secret', args: { name: 'STRIPE_KEY', why: 'to test the payments' } });
  const at = `/projects/${pid}/browser/results/${ask.id}`;
  expect((await open.api(at, { ok: true, data: { value: 'a\nb' } })).body.error).toBe('forge_env_value');
  expect((await open.api(at, { ok: true, data: { value: 'very-secret-1' } })).status).toBe(200);
  const told = (await said).body;
  expect(told.data).toContain('the variable STRIPE_KEY');
  expect(JSON.stringify(told)).not.toContain('very-secret-1');
  // the next request's commands have it; the conversation does not
  await c.ask('show vars STRIPE_KEY', { cli: 'codex' });
  expect((await c.read()).turns[0].said).toContain('vars: STRIPE_KEY=very-secret-1');
  expect((await open.api(`/forge/settings?project=${pid}`)).body.vars).toEqual(['STRIPE_KEY']);
  // not now
  const no = asks({ name: 'OTHER_KEY', why: 'x' });
  const [second] = await vi.waitFor(async () => {
    const all = await waiting();
    expect(all).toHaveLength(1);
    return all;
  });
  await open.api(`/projects/${pid}/browser/results/${second.id}`, { ok: false, error: 'The person did not give it.' });
  expect((await no).body).toMatchObject({ ok: false, error: 'The person did not give it.' });
  expect((await open.api(`/forge/settings?project=${pid}`)).body.vars).toEqual(['STRIPE_KEY']);
}, 120_000);
