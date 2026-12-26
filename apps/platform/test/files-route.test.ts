/* The files beside a conversation, and conversations put away (D188), with the pretend Claude Code. */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { meant, named, openFile, placeOf, saveFile } from '../server/ai-files.js';
import { editorArgs, editorIn } from '../server/desktop-open.js';
import { serve } from './serve.js';

vi.setConfig({ testTimeout: 60_000 });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-files-'));
let s: Awaited<ReturnType<typeof serve>>;
let root: string;
let pid: string;
beforeAll(async () => void (s = await serve(dir)));
afterAll(async () => {
  await s.close();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});
const put = (files: Record<string, string | Buffer>) => {
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), text);
  }
};
beforeEach(async () => {
  root = fs.mkdtempSync(path.join(dir, 'app-'));
  put({ 'notes.txt': 'one\n', 'src/a.ts': 'a\n', 'src/b/page.ts': 'b\n', 'lib/page.ts': 'c\n', '.env': 'KEY=1' });
  spawnSync('git', ['init', '--quiet'], { cwd: root });
  spawnSync('git', ['config', 'core.autocrlf', 'false'], { cwd: root });
  pid = await s.scratch(root);
});
const url = (file: string, cid?: string) =>
  `/projects/${pid}/atelier/file?path=${encodeURIComponent(file)}${cid ? `&conversation=${cid}` : ''}`;
const save = (body: object) => s.api(`/projects/${pid}/atelier/file`, body, 'PUT');

describe('the names an AI writes', () => {
  it('are read with their line, in the copy or the project', () => {
    expect(named('src/a.ts:12', [])).toEqual({ path: 'src/a.ts', line: 12 });
    expect(named('./src\\a.ts:12-20', [])).toEqual({ path: 'src/a.ts', line: 12 });
    expect(named('C:\\Home\\copies\\c1\\src\\a.ts:3', ['c:/home/copies/c1'])).toEqual({ path: 'src/a.ts', line: 3 });
  });
  it('find the file, or those it can mean, and never a secret', () => {
    const files = () => ['src/a.ts', 'src/b/page.ts', 'lib/page.ts'];
    expect(meant(root, 'src/a.ts', files)).toEqual(['src/a.ts']);
    expect(meant(root, 'A.ts', files)).toEqual(['src/a.ts']);
    expect(meant(root, 'page.ts', files)).toEqual(['src/b/page.ts', 'lib/page.ts']);
    expect(meant(root, 'age.ts', files)).toEqual([]);
    expect(meant(root, '.env', () => ['.env'])).toEqual([]);
  });
});

it('stays in its folder, whatever is asked and wherever a link leads', () => {
  const out = path.join(dir, 'outside.txt');
  fs.writeFileSync(out, 'theirs');
  for (const f of ['../outside.txt', out, '.git/config', '.GIT/config', 'src', '', 'nowhere.txt'])
    expect(placeOf(root, f)).toBeNull();
  // a folder of the project that is a link out of it (a junction needs no rights on Windows)
  fs.symlinkSync(dir, path.join(root, 'away'), 'junction');
  expect(placeOf(root, 'away/outside.txt')).toBeNull();
  expect(() => openFile(root, 'away/outside.txt', false)).toThrow('file_unknown');
});

it('saves what it can give back whole, and nothing else', () => {
  put({ 'bom.txt': '\uFEFFhi\r\n', 'latin.txt': Buffer.from([0x63, 0xe9]), 'p.png': Buffer.from([1, 0, 2]) });
  const bom = openFile(root, 'bom.txt', false);
  expect(bom).toMatchObject({ content: 'hi\r\n', locked: null });
  saveFile(root, 'bom.txt', 'ho\r\n', bom.version);
  expect(fs.readFileSync(path.join(root, 'bom.txt'), 'utf8')).toBe('\uFEFFho\r\n');
  expect(() => saveFile(root, 'bom.txt', 'late', bom.version)).toThrow('file_changed');
  // another encoding would be spoilt by a save
  const latin = openFile(root, 'latin.txt', false);
  expect(latin).toMatchObject({ kind: 'other', locked: 'text' });
  expect(() => saveFile(root, 'latin.txt', 'x', latin.version)).toThrow('file_forbidden');
  expect(openFile(root, 'p.png', false)).toMatchObject({ kind: 'picture', picture: 'data:image/png;base64,AQAC' });
});

it('knows the program beside an editor’s command on Windows', () => {
  const app = path.join(dir, 'Cursor');
  fs.mkdirSync(path.join(app, 'resources', 'app', 'bin'), { recursive: true });
  fs.writeFileSync(path.join(app, 'Cursor.exe'), '');
  const script = path.join(app, 'resources', 'app', 'bin', 'cursor.cmd');
  expect(editorIn([script], 'Cursor.exe', true)).toBe(path.join(app, 'Cursor.exe'));
  expect(editorIn([script], 'Code.exe', true)).toBeNull();
  expect(editorIn(['/usr/bin/code'], 'Code.exe', false)).toBe('/usr/bin/code');
  // the file alone, never its folder: an editor can run what a folder asks for
  expect(editorArgs({}, '/x/a.ts', 3)).toEqual(['--goto', '/x/a.ts:3']);
  expect(editorArgs({ first: ['--classic'] }, '/x/a.ts')).toEqual(['--classic', '--goto', '/x/a.ts']);
});

describe('a conversation’s files', () => {
  it('are the project’s until its AI has a copy, then the copy’s, with the person’s edits among its changes', async () => {
    const c = await s.conversation(pid);
    const first = (await s.api(url('notes.txt:1', c.cid))).body;
    expect(first).toMatchObject({ path: 'notes.txt', where: 'project', content: 'one\n', line: 1, locked: null });
    expect((await s.api(url('page.ts'))).body.choices).toEqual(['lib/page.ts', 'src/b/page.ts']);
    expect((await s.api(url('.env'))).body.error).toBe('file_unknown');

    await c.ask('append two to notes.txt');
    // what was read of the project is not saved into the copy
    expect((await save({ ...first, content: 'x', conversation: c.cid })).body.error).toBe('file_changed');
    const now = (await s.api(url('notes.txt', c.cid))).body;
    expect(now).toMatchObject({ where: 'copy', content: 'one\ntwo\n' });
    const edit = { conversation: c.cid, where: 'copy' };
    expect((await save({ ...now, ...edit, content: 'one\ntwo\nmine\n' })).status).toBe(200);
    const other = (await s.api(url('src/a.ts', c.cid))).body;
    await save({ ...other, ...edit, content: 'a, by hand\n' });
    // in the review, and not in the project
    const { review } = await c.read();
    expect(review.changes.map((x: any) => x.path).sort()).toEqual(['core/x.ts', 'notes.txt', 'src/a.ts']);
    expect(fs.readFileSync(path.join(root, 'src/a.ts'), 'utf8')).toBe('a\n');

    // its AI is told, once
    const sent = () =>
      fs
        .readdirSync(path.join(s.bin, 'sessions'))
        .map((f) => JSON.parse(fs.readFileSync(path.join(s.bin, 'sessions', f), 'utf8')))
        .find((x) => path.basename(x.cwd) === c.cid)
        .messages.at(-1) as string;
    await c.ask('go on');
    expect(sent()).toContain('the person changed these files of your folder themselves');
    expect(sent()).toContain('"notes.txt", "src/a.ts"');
    await c.ask('and on');
    expect(sent()).not.toContain('the person changed');
    await s.api(c.at('/apply'), { files: ['src/a.ts', 'notes.txt'] });
    expect(fs.readFileSync(path.join(root, 'src/a.ts'), 'utf8')).toBe('a, by hand\n');
  });

  it('are only read while its AI works', async () => {
    const c = await s.conversation(pid);
    await c.ask('append two to notes.txt');
    const before = (await s.api(url('notes.txt', c.cid))).body;
    const { job } = (await c.start('take 3 seconds')).body;
    expect((await s.api(url('notes.txt', c.cid))).body.locked).toBe('busy');
    expect((await save({ ...before, conversation: c.cid, content: 'x' })).body.error).toBe('ai_busy');
    await s.app.jobs.wait(job);
    expect((await s.api(url('notes.txt', c.cid))).body.locked).toBeNull();
  });
});

describe('a conversation put away', () => {
  const list = async () => (await s.api(`/projects/${pid}/conversations`)).body as any[];
  const away = (cid: string, archived = true) => s.api(`/projects/${pid}/conversations/${cid}`, { archived }, 'PATCH');
  it('keeps its place and what waits in it, and is back when written in', async () => {
    const c = await s.conversation(pid);
    await c.ask('append two to notes.txt');
    const { updatedAt } = await c.read();
    expect((await away(c.cid)).status).toBe(200);
    expect(await c.read()).toMatchObject({ updatedAt, archived: expect.any(String), run: expect.any(String) });
    expect((await c.read()).review.changes.length).toBeGreaterThan(0);
    await c.ask('go on');
    expect((await list())[0].archived).toBeUndefined();
    await away(c.cid);
    await away(c.cid, false);
    expect((await list())[0].archived).toBeUndefined();
  });
  it('gives its copy back when nothing waits in it', async () => {
    const c = await s.conversation(pid);
    await c.ask('append two to notes.txt');
    const { run } = await c.read();
    const copy = s.app.ai.copyOf(run)!;
    // everything as it was
    fs.rmSync(path.join(copy, 'core'), { recursive: true });
    fs.writeFileSync(path.join(copy, 'notes.txt'), 'one\n');
    s.app.ai.edited(run);
    await away(c.cid);
    expect((await c.read()).run).toBeNull();
    expect(fs.existsSync(copy)).toBe(false);
  });
  it('is refused while its AI works, and does not hold its folder back', async () => {
    const c = await s.conversation(pid);
    const { job } = (await c.start('take 2 seconds')).body;
    expect((await away(c.cid)).body.error).toBe('ai_busy');
    await s.app.jobs.wait(job);
    const f = (await s.api(`/projects/${pid}/folders`, { name: 'Old' })).body;
    await s.api(`/projects/${pid}/conversations/${c.cid}`, { folder: f.id }, 'PATCH');
    expect((await s.api(`/projects/${pid}/folders/${f.id}`, undefined, 'DELETE')).body.error).toBe('folder_not_empty');
    await away(c.cid);
    expect((await s.api(`/projects/${pid}/folders/${f.id}`, undefined, 'DELETE')).status).toBe(200);
  });
});
