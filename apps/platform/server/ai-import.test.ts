/*
 * Reading a project's Claude Code and Codex sessions (D127), from fixture homes in a temporary folder:
 * never the person's own ~/.claude or ~/.codex.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createUsage } from './usage.js';
import { afterAll, describe, expect, it } from 'vitest';
import {
  asConversation,
  claudeFolderName,
  claudeSessionsFor,
  historyFolders,
  codexSessionsFor,
  importedId,
  instructionFiles,
  mask,
  otherApps,
  projectSkills,
  readSession,
  samePlace,
} from './ai-import.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-ai-import-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const root = path.join(dir, 'work', 'Neru');
fs.mkdirSync(root, { recursive: true });
const env = { CLAUDE_CONFIG_DIR: path.join(dir, 'claude'), CODEX_HOME: path.join(dir, 'codex'), HOME: dir };
const jsonl = (records: unknown[]) =>
  records.map((r) => (typeof r === 'string' ? r : JSON.stringify(r))).join('\n') + '\n';

/** A Claude Code session file, where Claude Code puts it. */
function claudeSession(cwd: string, id: string, records: unknown[], folder = claudeFolderName(cwd)) {
  const f = path.join(env.CLAUDE_CONFIG_DIR, 'projects', folder, `${id}.jsonl`);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, jsonl(records));
  return f;
}
const user = (cwd: string, content: unknown, extra: object = {}) => ({
  type: 'user',
  cwd,
  timestamp: '2026-12-01T10:00:00.000Z',
  isSidechain: false,
  message: { role: 'user', content },
  ...extra,
});
const assistant = (content: unknown[], extra: object = {}) => ({
  type: 'assistant',
  isSidechain: false,
  message: { model: 'claude-opus-5-5', content },
  ...extra,
});

/** A Codex rollout file, plain or zstd. */
function codexSession(cwd: string, id: string, records: unknown[], zst = false) {
  const f = path.join(env.CODEX_HOME, 'sessions', '2026', '12', '01', `rollout-2026-12-01T10-00-00-${id}.jsonl`);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const text = jsonl([
    { type: 'session_meta', payload: { id, cwd, base_instructions: 'x'.repeat(40_000) } },
    ...records,
  ]);
  if (zst) fs.writeFileSync(f + '.zst', zlib.zstdCompressSync(Buffer.from(text)));
  else fs.writeFileSync(f, text);
  return zst ? f + '.zst' : f;
}
const codexUser = (text: string) => ({
  type: 'response_item',
  timestamp: '2026-12-02T10:00:00.000Z',
  payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] },
});
const codexSaid = (text: string) => ({
  type: 'response_item',
  payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] },
});

describe('where a session ran', () => {
  it('names folders as Claude Code does', () => {
    expect(claudeFolderName('C:\\Users\\diae\\Desktop\\Winston Landing Page Wireframes (Copy)')).toBe(
      'C--Users-diae-Desktop-Winston-Landing-Page-Wireframes--Copy-',
    );
    expect(claudeFolderName('D:\\Neru')).toBe('D--Neru');
  });

  it('matches the folder and what is inside it, never a sibling with the same start', () => {
    expect(samePlace('D:\\Neru', 'd:\\neru', true)).toBe(true);
    expect(samePlace('D:\\Neru', '\\\\?\\D:\\Neru\\src', true)).toBe(true);
    expect(samePlace('D:\\Neru', 'D:\\Neru\\.claude\\worktrees\\x', true)).toBe(true);
    expect(samePlace('D:\\Neru', 'D:\\Neru-old', true)).toBe(false);
    expect(samePlace('D:\\Neru', 'D:\\Neru.bak', true)).toBe(false);
    expect(samePlace('D:\\Neru', 'D:\\', true)).toBe(false);
    expect(samePlace('D:\\Neru', '/d/Neru', true)).toBe(false);
    expect(samePlace('D:\\Neru', undefined, true)).toBe(false);
    expect(samePlace('/home/a/neru', '/home/a/neru/src', false)).toBe(true);
    expect(samePlace('/home/a/neru', '/home/a/Neru', false)).toBe(false);
  });
});

describe('Claude Code sessions', () => {
  const tree = path.join(root, '.claude', 'worktrees', 'brave');
  const main = claudeSession(root, '11111111-1111-1111-1111-111111111111', [
    { type: 'queue-operation' },
    user(root, '<command-name>/clear</command-name>'),
    user(root, 'Add a login page with key sk-ant-api03-abcdefghijklmnopqrstuvwxyz and Bearer abcdef123456789'),
    assistant([{ type: 'thinking', thinking: 'secret thoughts' }]),
    assistant([{ type: 'text', text: 'I will add it.' }]),
    assistant([{ type: 'tool_use', name: 'Read', input: { file_path: path.join(root, 'src', 'app.ts') } }]),
    user(root, [{ type: 'tool_result', content: 'file contents' }]),
    assistant([{ type: 'tool_use', name: 'Edit', input: { file_path: path.join(root, 'src', 'login.ts') } }]),
    assistant([
      {
        type: 'tool_use',
        name: 'Bash',
        input: { command: 'export GH=ghp_abcdefghijklmnopqrstuvwxyz0123 && npm test' },
      },
    ]),
    user(root, 'a side question', { isSidechain: true }),
    assistant([{ type: 'text', text: 'sidechain answer' }], { isSidechain: true }),
    user(root, [{ type: 'text', text: '<system-reminder>be nice</system-reminder>' }]),
    'not json {',
    user(root, [
      { type: 'text', text: 'Now the logout' },
      { type: 'image', source: {} },
    ]),
    assistant([{ type: 'text', text: 'Done.' }]),
    { type: 'api-request-blob' },
  ]);
  fs.mkdirSync(path.join(path.dirname(main), '11111111-1111-1111-1111-111111111111'), { recursive: true });
  fs.writeFileSync(
    path.join(path.dirname(main), '11111111-1111-1111-1111-111111111111', 'custom-title.json'),
    JSON.stringify({ customTitle: 'Login work' }),
  );
  claudeSession(tree, '22222222-2222-2222-2222-222222222222', [user(tree, 'Fix the header in the worktree')]);
  // the same name start, another folder
  claudeSession(root + '-old', '33333333-3333-3333-3333-333333333333', [user(root + '-old', 'Old project')]);
  // a folder with a dot becomes the same name as one with a dash: the cwd inside tells them apart
  claudeSession(
    root + '.bak',
    '44444444-4444-4444-4444-444444444444',
    [user(root + '.bak', 'Backup project')],
    claudeFolderName(root) + '-bak',
  );
  // only wrappers: no real request
  claudeSession(root, '55555555-5555-5555-5555-555555555555', [
    user(root, '<local-command-stdout>x</local-command-stdout>'),
  ]);

  it('finds the folder’s sessions and its worktrees, and nothing else', async () => {
    const found = await claudeSessionsFor(root, env);
    expect(found.map((s) => [s.id.slice(0, 1), s.title, s.worktree]).sort()).toEqual([
      ['1', 'Login work', false],
      ['2', 'Fix the header in the worktree', true],
    ]);
    expect(found[0]).toMatchObject({ cli: 'claude', readable: true });
  });

  it('reads requests, answers, tool lines and changed files, masking secrets', async () => {
    const turns = await readSession({ cli: 'claude', file: main }, root);
    expect(turns).toHaveLength(2);
    const [a, b] = turns;
    expect(a!.prompt).toBe('Add a login page with key [hidden] and Bearer [hidden]');
    expect(a!.said).toEqual(['I will add it.']);
    expect(a!.actions).toEqual(['Read src/app.ts', 'Edit src/login.ts', 'Bash export GH=[hidden] && npm test']);
    expect(a!.files).toEqual([{ path: 'src/login.ts', kind: 'changed' }]);
    expect(a!.outcome).toBe('imported');
    expect(a!.model).toBe('claude-opus-5-5');
    expect(JSON.stringify(turns)).not.toMatch(/secret thoughts|sidechain|file contents|be nice/);
    expect(b!.prompt).toBe('Now the logout\n[image]');
    expect(b!.said).toEqual(['Done.']);
  });

  it('keeps the newest 200 turns', async () => {
    const records: unknown[] = [];
    for (let i = 0; i < 1000; i++)
      records.push(user(root, `request ${i}`), assistant([{ type: 'text', text: `answer ${i}` }]));
    const f = claudeSession(path.join(dir, 'big'), '66666666-6666-6666-6666-666666666666', records);
    const turns = await readSession({ cli: 'claude', file: f }, path.join(dir, 'big'));
    expect(turns).toHaveLength(200);
    expect(turns[0]!.prompt).toBe('request 800');
    expect(turns.at(-1)!.prompt).toBe('request 999');
  });

  it('cuts long requests and answers', async () => {
    const f = claudeSession(path.join(dir, 'long'), '77777777-7777-7777-7777-777777777777', [
      user(path.join(dir, 'long'), 'p'.repeat(9000)),
      assistant([{ type: 'text', text: 's'.repeat(9000) }]),
    ]);
    const [t] = await readSession({ cli: 'claude', file: f }, path.join(dir, 'long'));
    expect(t!.prompt.length).toBe(4000);
    expect(t!.said.join('').length).toBe(3000);
  });
});

describe('what is not a request, and keys in titles', () => {
  const place = path.join(dir, 'work', 'Compact');
  const key = 'sk-proj-abcdefghijklmnopqrstuv';
  // Claude Code writes a compaction's summary as a user record
  const compacted = claudeSession(place, '88888888-8888-8888-8888-888888888888', [
    user(place, 'This session is being continued from a previous conversation that ran out of context.', {
      isCompactSummary: true,
      isVisibleInTranscriptOnly: true,
    }),
    user(place, `Use ${key} for the API`),
    assistant([{ type: 'text', text: 'Noted.' }]),
    user(place, 'This session is being continued from a previous conversation, again.', { isCompactSummary: true }),
    assistant([{ type: 'text', text: 'Carrying on.' }]),
  ]);
  codexSession(place, 'dddd-key', [codexUser(`Use ${key} now`)]);

  it('never takes a compaction summary for a request, nor for the title', async () => {
    const [found] = await claudeSessionsFor(place, env);
    expect(found!.title).not.toMatch(/continued/);
    const turns = await readSession({ cli: 'claude', file: compacted }, place);
    expect(turns.map((t) => t.prompt)).toEqual(['Use [hidden] for the API']);
    expect(turns[0]!.said).toEqual(['Noted.', 'Carrying on.']);
  });

  it('masks keys in the titles of both CLIs’ sessions', async () => {
    expect((await claudeSessionsFor(place, env)).map((s) => s.title)).toEqual(['Use [hidden] for the API']);
    expect((await codexSessionsFor(place, env)).map((s) => s.title)).toEqual(['Use [hidden] now']);
  });
});

describe('Codex sessions', () => {
  const plain = codexSession(root, 'aaaa-plain', [
    { type: 'turn_context', payload: { cwd: root, model: 'gpt-5.5', effort: 'high' } },
    codexUser('# AGENTS.md instructions for D:\\Neru <INSTRUCTIONS>...'),
    codexUser('<environment_context>x</environment_context>'),
    codexUser('Add a contact form'),
    { type: 'response_item', payload: { type: 'reasoning', encrypted_content: 'zzz' } },
    codexSaid('Adding it.'),
    {
      type: 'response_item',
      payload: { type: 'function_call', name: 'shell', arguments: JSON.stringify({ command: ['npm', 'test'] }) },
    },
    {
      type: 'response_item',
      payload: {
        type: 'custom_tool_call',
        name: 'apply_patch',
        input: '*** Begin Patch\n*** Add File: src/contact.ts\n+x\n*** Update File: src/app.ts\n*** End Patch',
      },
    },
    { type: 'event_msg', payload: { type: 'task_complete' } },
  ]);
  codexSession(path.join(root, 'sub'), 'bbbb-zst', [codexUser('Packed request')], true);
  codexSession(root + '-old', 'cccc-other', [codexUser('Elsewhere')]);
  fs.writeFileSync(
    path.join(env.CODEX_HOME, 'session_index.jsonl'),
    jsonl([{ id: 'aaaa-plain', thread_name: 'Contact form', updated_at: '2026-12-02' }, 'broken']),
  );

  it('finds plain and zstd sessions run in the folder, titled from Codex’s index', async () => {
    const found = await codexSessionsFor(root, env);
    expect(found.map((s) => [s.id, s.title]).sort()).toEqual([
      ['aaaa-plain', 'Contact form'],
      ['bbbb-zst', 'Packed request'],
    ]);
  });

  it('reads requests, answers, commands and patched files, never reasoning', async () => {
    const [t, ...rest] = await readSession({ cli: 'codex', file: plain }, root);
    expect(rest).toEqual([]);
    expect(t).toMatchObject({
      cli: 'codex',
      prompt: 'Add a contact form',
      said: ['Adding it.'],
      actions: ['Bash npm test', 'add src/contact.ts', 'edit src/app.ts'],
      files: [
        { path: 'src/contact.ts', kind: 'added' },
        { path: 'src/app.ts', kind: 'changed' },
      ],
      model: 'gpt-5.5',
      effort: 'high',
    });
    const zst = (await codexSessionsFor(root, env)).find((s) => s.id === 'bbbb-zst')!;
    expect((await readSession(zst, root)).map((x) => x.prompt)).toEqual(['Packed request']);
  });
});

describe('the rest of what is brought in', () => {
  it('masks the usual key shapes', () => {
    expect(mask('AKIAABCDEFGHIJKLMNOP xoxb-1234567890-abc github_pat_abcdefghijklmnopqrstuvwxyz')).toBe(
      '[hidden] [hidden] [hidden]',
    );
    expect(mask('-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY----- after')).toBe('[hidden] after');
  });

  it('gives each session one conversation id, marked as imported', () => {
    expect(importedId('claude', 'x')).toMatch(/^[0-9a-f]{12}$/);
    expect(importedId('claude', 'x')).not.toBe(importedId('codex', 'x'));
    const c = asConversation({ cli: 'codex', id: 'x', title: 'T', at: '2026-12-01T00:00:00.000Z' }, []);
    expect(c).toMatchObject({ id: importedId('codex', 'x'), run: null, imported: { cli: 'codex', session: 'x' } });
  });

  it('lists the instruction files, which CLI reads each by itself, and the folder’s own skills', () => {
    const p = path.join(dir, 'files');
    fs.mkdirSync(path.join(p, '.cursor', 'rules'), { recursive: true });
    fs.writeFileSync(path.join(p, 'CLAUDE.md'), '# Rules\n');
    fs.writeFileSync(path.join(p, 'AGENTS.md'), 'Use tabs.\n');
    fs.writeFileSync(path.join(p, 'GEMINI.md'), '   \n');
    fs.writeFileSync(path.join(p, '.cursor', 'rules', 'style.mdc'), 'Short names.\n');
    fs.writeFileSync(path.join(p, '.cursor', 'rules', 'notes.txt'), 'not a rule\n');
    const files = instructionFiles(p);
    expect(files.map((f) => [f.file, f.readBy])).toEqual([
      ['CLAUDE.md', ['claude']],
      ['AGENTS.md', ['codex']],
      ['.cursor/rules/style.mdc', []],
    ]);
    expect(files[1]!.size).toBe('## From AGENTS.md\n\nUse tabs.'.length + 2);
    fs.mkdirSync(path.join(p, '.claude', 'skills', 'deploy'), { recursive: true });
    fs.writeFileSync(
      path.join(p, '.claude', 'skills', 'deploy', 'SKILL.md'),
      '---\nname: deploy\ndescription: Ship it\n---\n',
    );
    expect(projectSkills(p)).toEqual({ claude: [{ name: 'deploy', description: 'Ship it' }], codex: [] });
  });

  it('says whether Cursor and Windsurf are on this computer', () => {
    const home = path.join(dir, 'apps-home');
    fs.mkdirSync(path.join(home, '.codeium', 'windsurf'), { recursive: true });
    expect(otherApps({ HOME: home, APPDATA: path.join(home, 'nothing') })).toEqual({ cursor: false, windsurf: true });
  });
});

describe('the folders with sessions (D181)', () => {
  it('lists each once with what it holds, its worktrees counted in, what is gone or ours left out', async () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-folders-'));
    const own = { CLAUDE_CONFIG_DIR: path.join(base, 'claude'), CODEX_HOME: path.join(base, 'codex') };
    const [shop, ours] = [path.join(base, 'shop'), path.join(base, 'platform', 'worktrees', 'c1')];
    for (const d of [shop, ours]) fs.mkdirSync(d, { recursive: true });
    const claude = (cwd: string, id: string, more: object, text = 'Do it') => {
      const d = path.join(own.CLAUDE_CONFIG_DIR, 'projects', claudeFolderName(cwd));
      fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(path.join(d, `${id}.jsonl`), JSON.stringify({ ...user(cwd, text), ...more }) + '\n');
    };
    claude(shop, 'a', { entrypoint: 'claude-desktop' });
    claude(path.join(shop, '.claude', 'worktrees', 'brave-fox'), 'b', { entrypoint: 'cli' });
    claude(shop, 'c', {}, '<command-name>/clear</command-name>'); // nothing asked
    claude(path.join(base, 'gone'), 'd', {});
    claude(ours, 'e', { entrypoint: 'sdk-cli' });
    const day = path.join(own.CODEX_HOME, 'sessions', '2026', '12', '02');
    fs.mkdirSync(day, { recursive: true });
    const meta = { type: 'session_meta', payload: { id: 'x', cwd: shop, originator: 'Codex Desktop' } };
    fs.writeFileSync(
      path.join(day, 'rollout-x.jsonl'),
      [meta, codexUser('Go')].map((r) => JSON.stringify(r)).join('\n'),
    );
    fs.writeFileSync(path.join(day, 'rollout-y.jsonl'), 'broken {');
    expect(await historyFolders(own, [path.join(base, 'platform')])).toEqual([
      { path: shop, claude: 2, codex: 1, desktop: 2, at: expect.any(String) },
    ]);
    expect(
      await historyFolders({ CLAUDE_CONFIG_DIR: path.join(base, 'none'), CODEX_HOME: path.join(base, 'none') }),
    ).toEqual([]);
    fs.rmSync(base, { recursive: true, force: true });
  });
});

it('counts the sessions Codex compressed in Usage, each once (D205)', async () => {
  const at = new Date().toISOString();
  const used = [
    { type: 'turn_context', timestamp: at, payload: { model: 'gpt-x' } },
    {
      type: 'event_msg',
      timestamp: at,
      payload: { type: 'token_count', info: { last_token_usage: { input_tokens: 100, output_tokens: 10 } } },
    },
  ];
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-usage-'));
  const own = { ...env, CODEX_HOME: path.join(home, 'codex'), CLAUDE_CONFIG_DIR: path.join(home, 'claude') };
  const write = (id: string, zst: boolean) => {
    const f = path.join(own.CODEX_HOME, 'sessions', '2026', `${id}.jsonl${zst ? '.zst' : ''}`);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const text = Buffer.from(used.map((x) => JSON.stringify(x)).join('\n'));
    fs.writeFileSync(f, zst ? zlib.zstdCompressSync(text) : text);
    return f;
  };
  write('plain', false);
  write('both', false);
  write('both', true);
  write('old', true);
  fs.writeFileSync(write('broken', true), 'not one');
  const report = await createUsage(home, own).report(30);
  expect(JSON.stringify(report)).toContain('gpt-x');
  const sums = JSON.parse(fs.readFileSync(path.join(home, 'usage-cache.json'), 'utf8')) as Record<
    string,
    { session: string; rows: { input: number }[] }
  >;
  const rows = Object.values(sums);
  expect(rows.map((x) => x.session).sort()).toEqual(['codex:both', 'codex:old', 'codex:plain']);
  expect(rows.flatMap((x) => x.rows).reduce((n, r) => n + r.input, 0)).toBe(300);
  fs.rmSync(home, { recursive: true, force: true });
});
