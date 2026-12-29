/*
 * The memory of every project and a project's instructions for everyone (DECISIONS.md D197), over the routes with the
 * fake Claude Code: an AI only proposes, the person decides, and no file of Craeftware's core is written.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { claudeNotes, readEveryone, saveEveryone, toldToClaude } from '../server/everyone.js';
import { removeFolder } from './crash/start.js';
import { serve } from './serve.js';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 60_000 });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-shared-'));
let p: Awaited<ReturnType<typeof serve>>;
let [one, two] = ['', ''];
const folder = (name: string) => {
  const root = path.join(dir, name);
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'notes.txt'), 'one\n');
  return root;
};
const read = (root: string, f: string) => fs.readFileSync(path.join(root, f), 'utf8');
beforeAll(async () => {
  p = await serve(dir, { CLAUDE_CONFIG_DIR: path.join(dir, 'claude') });
  one = await p.scratch(folder('one'), 'One');
  two = await p.scratch(folder('two'), 'Two');
});
afterAll(async () => {
  await p.close();
  await removeFolder(dir);
});
const context = async (pid: string) => (await p.api(`/projects/${pid}/atelier/context`)).body;
const said = async (pid: string, prompt: string) => {
  const c = await p.conversation(pid);
  await c.ask(prompt);
  return (await c.read()).turns.at(-1);
};

it('asks before an AI’s note reaches every project, then tells them all', async () => {
  const t = await said(one, 'know me everywhere');
  expect(t.said.join()).not.toContain('MEMORY');
  expect(t.memory).toBeUndefined();
  let c = await context(two);
  expect(c.shared).toEqual([]);
  expect(c.proposals).toMatchObject([{ text: 'Prefers short answers.', project: one }]);
  expect((await said(two, 'show shared')).said.join()).toContain('shared: none');

  // asked once, however often it is proposed
  await said(one, 'know me everywhere');
  expect((await context(one)).proposals).toHaveLength(1);
  expect((await p.api(`/atelier/proposals/${c.proposals[0].id}`, { keep: 'yes' })).status).toBe(400);
  expect((await p.api(`/atelier/proposals/${c.proposals[0].id}`, { keep: 'all' })).status).toBe(200);
  c = await context(two);
  expect(c.shared).toMatchObject([{ text: 'Prefers short answers.', by: 'ai' }]);
  expect(c.proposals).toEqual([]);
  expect((await said(two, 'show shared')).said.join()).toContain('shared: - Prefers short answers.');

  // moved to one project alone, and back
  await p.api(`/projects/${two}/atelier/memory/${c.shared[0].id}/move?of=all`, {});
  expect(await context(two)).toMatchObject({ shared: [], memory: [{ text: 'Prefers short answers.' }] });
  await p.api(`/projects/${two}/atelier/memory/${c.shared[0].id}/move`, {});
  expect(await context(one)).toMatchObject({ shared: [{ text: 'Prefers short answers.' }], memory: [] });

  // one refused is not asked again
  await p.api(`/projects/${two}/atelier/memory/${c.shared[0].id}?of=all`, undefined, 'DELETE');
  await said(one, 'know me everywhere');
  await p.api(`/atelier/proposals/${(await context(one)).proposals[0].id}`, { keep: 'no' });
  await said(one, 'know me everywhere');
  expect(await context(one)).toMatchObject({ shared: [], proposals: [] });
});

it('keeps instructions for everyone in the project, and sends Claude Code to them', async () => {
  const root = path.join(dir, 'one');
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), '# Ours\r\n');
  const { everyone } = await context(one);
  expect(everyone).toMatchObject({ text: '', claude: false });
  const put = (body: object) => p.api(`/projects/${one}/atelier/everyone`, body, 'PUT');
  expect((await put({ text: 'Write in French.\n', version: everyone.version })).body.claude).toBe(true);
  expect(read(root, 'AGENTS.md')).toBe('Write in French.\n');
  expect(read(root, 'CLAUDE.md')).toBe('# Ours\r\n\r\n@AGENTS.md\r\n');
  // changed meanwhile, by hand or by a pull: not written over
  const late = await put({ text: 'Mine', version: everyone.version });
  expect([late.status, late.body.error]).toEqual([409, 'everyone_changed']);
  // it reads the file by itself now: not told twice
  expect((await said(one, 'show shared')).said.join()).toContain('everyone: none');
});

it('never writes a template project’s CLAUDE.md, and tells Claude Code instead', () => {
  const root = folder('client');
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), 'core\n');
  saveEveryone(root, 'Be brief.', readEveryone(root).version, true);
  expect(read(root, 'CLAUDE.md')).toBe('core\n');
  expect(toldToClaude(root)).toBe('Be brief.');
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), 'core\n\n@AGENTS.md\n');
  expect(toldToClaude(root)).toBe('');
  expect(() => saveEveryone(root, 'x'.repeat(20_001), '', true)).toThrow('everyone_too_long');
});

it('shows Claude Code’s own notes of this project, its index first', () => {
  const home = path.join(dir, 'claude-home');
  const root = path.join(dir, 'one');
  const notes = path.join(home, 'projects', root.replace(/[^A-Za-z0-9]/g, '-'), 'memory');
  fs.mkdirSync(notes, { recursive: true });
  for (const [f, text] of Object.entries({ 'a.md': 'A', 'MEMORY.md': 'Index', 'x.json': '{}' }))
    fs.writeFileSync(path.join(notes, f), text);
  fs.writeFileSync(path.join(home, 'CLAUDE.md'), 'Everywhere');
  expect(claudeNotes(root, home).map((n) => [n.name, n.text])).toEqual([
    ['CLAUDE.md', 'Everywhere'],
    ['MEMORY.md', 'Index'],
    ['a.md', 'A'],
  ]);
});
