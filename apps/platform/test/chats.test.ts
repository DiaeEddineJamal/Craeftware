/** Chat, with no project (D198): its closed tools, artifacts, memory, private chats, past chats, and Code. */
import { afterAll, beforeAll, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CHATS } from '../server/chats.js';
import { serve } from './serve.js';

let dir: string;
let s: Awaited<ReturnType<typeof serve>>;
let project: string;
beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-chats-'));
  s = await serve(dir);
  const folder = path.join(dir, 'shop');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'index.js'), 'ok\n');
  s.home.update((d) => void d.projects.push({ path: folder, kind: 'scratch', name: 'Shop' }));
  project = (await s.api('/projects')).body[0].id;
}, 60_000);
afterAll(async () => {
  await s.close();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

type Given = { prompt: string; args: string[]; cwd: string; files: string[] };
const given = (): Given => JSON.parse(fs.readFileSync(path.join(s.bin, 'last-chat.json'), 'utf8'));
const value = (args: string[], name: string) => args[args.indexOf(name) + 1];
const newChat = async (more: object = {}) => {
  const id = (await s.api(`/projects/${CHATS}/conversations`, more)).body.id as string;
  const at = `/projects/${CHATS}/conversations/${id}`;
  return {
    id,
    at,
    read: async () => (await s.api(at)).body,
    ask: async (prompt: string, body: object = {}) => {
      const r = await s.api(`${at}/turns`, { cli: 'claude', prompt, ...body });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      return s.app.jobs.wait(r.body.job);
    },
  };
};

it('is in no list of projects, and has none of a project’s other routes', async () => {
  expect((await s.api('/projects')).body).toHaveLength(1);
  const c = await newChat();
  for (const [route, method] of [
    [`/projects/${CHATS}/files`, 'GET'],
    [`/projects/${CHATS}`, 'GET'],
    [`/projects/${CHATS}/terminals`, 'POST'],
    [`${c.at}/apply`, 'POST'],
    [`${c.at}/pull`, 'POST'],
  ] as const)
    expect((await s.api(route, method === 'GET' ? undefined : {}, method)).status, route).toBe(404);
});

it('starts with the AI and the model picked for chats, apart from the projects’', async () => {
  const r = await s.api('/forge/settings', { scope: CHATS, values: { cli: 'codex' } }, 'PUT');
  expect(r.body.effective.cli).toBe('codex');
  expect((await s.api(`/forge/settings?project=${project}`)).body.effective.cli).toBe('claude');
});

it('gives Claude no command, and allows no file tool by name', async () => {
  const c = await newChat();
  await c.ask('hello', { permission: 'full', commands: true, web: true });
  const { args, cwd, prompt } = given();
  expect(value(args, '--tools')!.split(',')).not.toContain('Bash');
  expect(value(args, '--permission-mode')).toBe('acceptEdits');
  expect(value(args, '--allowedTools')).not.toMatch(/\b(Read|Edit|Write|Glob|Grep|Bash|Task)\b/);
  expect(value(args, '--setting-sources')).toBe('');
  expect(cwd).toContain(c.id);
  expect(prompt).not.toContain('atelier-browser');
  const turn = (await c.read()).turns[0];
  expect(turn).toMatchObject({ outcome: 'answered', said: ['Hello.'] });
  expect((await c.read()).review).toBeNull();
});

it('gives Codex no command, keeps it to its folder, and tells it what it cannot open', async () => {
  const c = await newChat();
  await c.ask('write plan.md: # Plan\\nOne.');
  const up = await fetch(`${s.base}/projects/${CHATS}/atelier/uploads?name=facts.txt`, {
    method: 'POST',
    headers: { authorization: `Bearer ${s.token}` },
    body: 'The sky is green here.',
  }).then((r) => r.json());
  await c.ask('write plan.md: # Plan\\nTwo.', { cli: 'codex', permission: 'full', files: [up.upload] });
  const { args, prompt } = given();
  for (const f of ['shell_tool', 'unified_exec', 'apps', 'plugins', 'hooks', 'computer_use', 'browser_use'])
    expect(args).toContain(`features.${f}=false`);
  expect(args).toContain('--ignore-user-config');
  expect(value(args, '--sandbox')).toBe('workspace-write');
  expect(args).toContain('sandbox_workspace_write.exclude_tmpdir_env_var=true');
  expect(prompt).toContain('The sky is green here.');
  expect(prompt).toContain('# Plan\nOne.');
  const { artifacts } = await c.read();
  expect(artifacts).toHaveLength(1);
  expect(artifacts[0].versions).toHaveLength(2);
});

it('keeps what it writes as artifacts, with their versions, through an edit and a lost copy', async () => {
  const c = await newChat();
  await c.ask('write plan.md: # The *plan*\\nOne.');
  let a = (await c.read()).artifacts[0];
  expect(a).toMatchObject({ title: 'The plan', kind: 'document', path: 'plan.md' });
  expect((await c.read()).turns[0].artifacts).toEqual([{ id: a.id, n: 1 }]);
  // an answer that changes nothing makes no version
  await c.ask('thanks');
  expect((await c.read()).turns[1].artifacts).toEqual([]);
  // the person's own edit, over what they saw only
  const put = (text: string, over: number) => s.api(`/chats/${c.id}/artifacts/${a.id}`, { text, over }, 'PUT');
  expect((await put('# Mine', 1)).status).toBe(200);
  expect((await put('# Late', 1)).body.error).toBe('artifact_moved');
  await c.ask('write notes.md: hi');
  expect(given().prompt).toContain('plan.md');
  // the copy goes: the next one starts with the artifacts
  const run = (await c.read()).run;
  s.app.ai.discard(run);
  await c.ask('write plan.md: # Third');
  expect(given().files.sort()).toEqual(['notes.md', 'plan.md']);
  a = (await c.read()).artifacts.find((x: { path: string }) => x.path === 'plan.md');
  expect(a.versions.map((v: { by: string }) => v.by)).toEqual(['ai', 'you', 'ai']);
  expect((await s.api(`/chats/${c.id}/artifacts/${a.id}?n=2`)).body.text).toBe('# Mine');
  const all = (await s.api('/chats/artifacts')).body;
  expect(all.find((x: { chat: string; id: string }) => x.chat === c.id && x.id === a.id).versions).toBe(3);
  // started again from its first answer: the plan as it was then
  const again = (await s.api(`${c.at}/again`, { turn: (await c.read()).turns[0].id })).body.id;
  const then = (await s.api(`/projects/${CHATS}/conversations/${again}`)).body.artifacts;
  expect(then).toHaveLength(1);
  expect((await s.api(`/chats/${again}/artifacts/${then[0].id}`)).body.text).toBe('# The *plan*\nOne.');
}, 60_000);

it('keeps an artifact of an answer that failed', async () => {
  const c = await newChat();
  await c.ask('write half.md: # Half then fail').catch(() => {});
  const { artifacts, turns, review } = await c.read();
  expect(turns[0].outcome).toBe('failed');
  expect(artifacts).toHaveLength(1);
  expect(review).toBeNull();
});

it('remembers the person from one chat to the next, and forgets when told', async () => {
  const a = await newChat();
  await a.ask('reply <<Noted.\nMEMORY: [Work] Runs a bakery.\nMEMORY: [Bank] Card 4111 1111 1111 1111>>');
  expect((await a.read()).turns[0]).toMatchObject({ said: ['Noted.'], memory: ['Runs a bakery.'] });
  const { notes } = (await s.api('/chats/memory')).body;
  expect(notes).toMatchObject([{ topic: 'Work', text: 'Runs a bakery.', by: 'ai' }]);
  const b = await newChat();
  await b.ask('hello');
  expect(given().prompt).toContain('[Work] Runs a bakery.');
  // not in a chat without memory, nor while it is paused
  const c = await newChat({ forgetful: true });
  await c.ask('reply <<Yes.\nMEMORY: [Work] Sells bread.>>');
  expect(given().prompt).not.toContain('bakery');
  await s.api('/chats/memory', { paused: true }, 'PATCH');
  await (await newChat()).ask('hello');
  expect(given().prompt).not.toContain('bakery');
  await s.api('/chats/memory', { paused: false }, 'PATCH');
  // the projects' memories are not told of it
  expect((await s.api(`/projects/${project}/atelier/context`)).body).toMatchObject({ memory: [], shared: [] });
  await b.ask(`reply <<Done.\nMEMORY: FORGET ${notes[0].id}>>`);
  expect((await b.read()).turns[1].forgot).toEqual(['Runs a bakery.']);
  expect((await s.api('/chats/memory')).body.notes).toEqual([]);
}, 60_000);

it('looks in the other chats, never in a private one', async () => {
  const open = await newChat();
  await open.ask('reply <<The harissa soup needs cumin.>>');
  const hidden = await newChat({ private: true });
  await hidden.ask('reply <<The harissa secret is fennel.>>');
  expect(given().args).toContain('--no-session-persistence');
  expect(given().args.join(' ')).not.toContain('past-chats');
  const c = await newChat();
  await c.ask('past harissa');
  const said = (await c.read()).turns[0].said.join('\n');
  expect(said).toContain('harissa soup');
  expect(said).not.toContain('fennel');
  const list = (await s.api(`/projects/${CHATS}/conversations`)).body.map((x: { id: string }) => x.id);
  expect(list).toContain(open.id);
  expect(list).not.toContain(hidden.id);
  const found = (await s.api('/conversations/search?q=harissa&in=chat')).body;
  expect(found.some((h: { conversation: string }) => h.conversation === hidden.id)).toBe(false);
  expect((await s.api('/conversations/search?q=harissa')).body).toEqual([]);
  // a second message knows the first, with no session kept by the CLI
  await hidden.ask('hello');
  expect(given().prompt).toContain('fennel');
  await s.api(hidden.at, undefined, 'DELETE');
  expect(fs.existsSync(path.join(s.home.dir, 'chats', hidden.id))).toBe(false);
}, 60_000);

it('gives a long chat by pages, from its beginning (D202)', async () => {
  const long = await newChat();
  await long.ask('hello');
  await long.ask('reply <<The boat is called Zineb.>>');
  for (const n of [1, 2, 3]) await long.ask(`hello ${`Line ${n}. `.repeat(900)}`);
  const asks = await newChat();
  const read = async (more: object) =>
    (await s.api('/chats/past', { action: 'read_past_chat', chat: long.id, from: asks.id, ...more })).body
      .text as string;
  const last = await read({});
  const [, page, pages] = /page (\d+) of (\d+)/.exec(last)!;
  expect(page).toBe(pages);
  expect(last).toContain('Line 3.');
  expect(last).not.toContain('Zineb');
  expect(await read({ page: 1 })).toContain('The boat is called Zineb.');
  expect(await read({ words: 'called zineb' })).toContain('The boat is called Zineb.');
}, 60_000);

it('files artifacts in folders, and deletes one for good', async () => {
  const c = await newChat();
  await c.ask('write a.md: # A\nwrite b.md: # B');
  const [a, b] = (await c.read()).artifacts.map((x: { id: string }) => `${c.id}:${x.id}`);
  const one = (await s.api('/chats/folders', { name: 'Meetings', items: [a, b] })).body;
  const two = (await s.api('/chats/folders', { name: 'Other', items: [b, '../x:y'] })).body;
  const items = async () =>
    Object.fromEntries(
      (await s.api('/chats/folders')).body.map((f: { id: string; items: string[] }) => [f.id, f.items]),
    );
  expect(await items()).toEqual({ [one.id]: [a], [two.id]: [b] });
  await s.api(`/chats/${c.id}/artifacts/${a.split(':')[1]}`, undefined, 'DELETE');
  expect(await items()).toEqual({ [one.id]: [], [two.id]: [b] });
  expect((await c.read()).artifacts.map((x: { path: string }) => x.path)).toEqual(['b.md']);
  // it does not come back with the next answer
  await c.ask('hello');
  expect((await c.read()).artifacts).toHaveLength(1);
  // a folder that goes leaves what it held
  await s.api(`/chats/folders/${two.id}`, undefined, 'DELETE');
  expect((await c.read()).artifacts).toHaveLength(1);
});

it('goes on in a project, with what was said and its artifacts', async () => {
  const c = await newChat();
  await c.ask('write costs.xlsx.json: {"sheets":[{"name":"C","columns":["A"],"rows":[[1]]}]}');
  await c.ask('write spec.md: # Spec\nreply <<Here.\nNEEDS PROJECT: Build the page.>>');
  expect((await c.read()).turns[1]).toMatchObject({ said: ['Here.'], needs: 'Build the page.' });
  const { id, files } = (await s.api(`/chats/${c.id}/code`, { project })).body;
  // the workbook itself, and its words, never what it is made from
  expect(files.map((f: { name: string }) => f.name)).toEqual(['spec.md', 'costs.xlsx', 'costs.md']);
  const made = (await s.api(`/projects/${project}/conversations/${id}`)).body;
  expect(made.chat.cid).toBe(c.id);
  expect(made.turns[1]).toMatchObject({ outcome: 'imported', chat: true, said: ['Here.'] });
  // the chat stays, and the project is not changed
  expect((await c.read()).turns).toHaveLength(2);
  expect(fs.readdirSync(path.join(dir, 'shop')).filter((f) => f !== '.git')).toEqual(['index.js']);
});

it('gives both AIs the person’s instructions, in every chat but a private one (D207)', async () => {
  const put = (instructions: string) => s.api('/chats/instructions', { instructions }, 'PUT');
  expect((await put('x'.repeat(8001))).body.error).toBe('instructions_too_long');
  await put('Answer in one line.');
  const a = await newChat();
  await a.ask('hello');
  expect(given().prompt).toContain("The person's instructions for every chat:\nAnswer in one line.");
  await a.ask('hello', { cli: 'codex' });
  expect(given().prompt).toContain('Answer in one line.');
  // said once, and again only when they change
  await a.ask('and now');
  expect(given().prompt).not.toContain('one line');
  await put('Be formal.');
  await a.ask('go on');
  expect(given().prompt).toContain('changed their instructions for every chat. They are now:\nBe formal.');
  // they are no memory
  await (await newChat({ forgetful: true })).ask('hello');
  expect(given().prompt).toContain('Be formal.');
  await s.api('/chats/memory', undefined, 'DELETE');
  expect((await s.api('/chats/memory')).body.instructions).toBe('Be formal.');
  await (await newChat({ private: true })).ask('hello');
  expect(given().prompt).not.toContain('Be formal.');
  await put('');
  await a.ask('again');
  expect(given().prompt).toContain('removed their instructions for every chat');
}, 120_000);

it('asks the person and waits, with that tool alone (D207)', async () => {
  const c = await newChat();
  const r = await s.api(`${c.at}/turns`, { cli: 'claude', prompt: 'ask Which size?' });
  const asking = async () =>
    (await s.api(`/projects/${CHATS}/conversations`)).body.find((x: any) => x.id === c.id).asking as boolean;
  for (let i = 0; i < 100 && !(await asking()); i++) await new Promise((ok) => setTimeout(ok, 100));
  expect(await asking()).toBe(true);
  expect(value(given().args, '--tools')).not.toContain('ToolSearch');
  // what a page that opens now is given
  const page = await fetch(`${s.base}/projects/${CHATS}/browser/commands`, {
    headers: { authorization: `Bearer ${s.token}` },
  });
  const reader = page.body!.getReader();
  const { value: first } = await reader.read();
  await reader.cancel();
  const [waits] = JSON.parse(new TextDecoder().decode(first).replace(/^data: /, '')).asks;
  expect(waits).toMatchObject({ action: 'ask', conversation: c.id, args: { question: 'Which size?' } });
  await s.api(`/projects/${CHATS}/browser/results/${waits!.id}`, { ok: true, data: 'Two' });
  await s.app.jobs.wait(r.body.job);
  expect((await c.read()).turns[0].said).toEqual(['tools: ask_person; answer: Two']);
  await c.ask('misuse project_run');
  expect((await c.read()).turns[1].said[0]).toContain('Failed');
  // its key, or the page's, for anything else
  for (const action of ['approve', 'project_run', 'open'])
    expect((await s.api(`/projects/${CHATS}/browser/command`, { action, conversation: c.id })).body.ok).toBe(false);
}, 60_000);
