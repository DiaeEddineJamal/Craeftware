/* The Atelier's choices (D115): models and efforts checked, skills read from their SKILL.md. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  aiModels,
  aiSkills,
  checkedChoice,
  claudeModelLabel,
  handoffsIn,
  nextIn,
  titleIn,
  noteClaudeVersion,
} from './harness.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-harness-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
const env = { ...process.env, CLAUDE_CONFIG_DIR: path.join(dir, 'claude'), CODEX_HOME: path.join(dir, 'codex') };

describe('the choice a reply ends with (D180)', () => {
  it('is taken out of the reply, with its question and two answers', () => {
    expect(nextIn('Done.\n\nNEXT: Which page first? | The contact page | The menu')).toEqual({
      rest: 'Done.',
      next: { ask: 'Which page first?', answers: ['The contact page', 'The menu'] },
    });
    // markdown around it, and another language
    expect(nextIn('**NEXT:** ماذا بعد؟ | **القائمة** | "الصفحة"').next).toEqual({
      ...{ ask: 'ماذا بعد؟', answers: ['القائمة', 'الصفحة'] },
    });
  });
  it('is dropped, line included, when it is not a whole one', () => {
    for (const l of [
      'NEXT: Go on?',
      'NEXT: Go on? | Yes',
      'NEXT: | a | b',
      'NEXT: x? | same | same',
      `NEXT: x? | ${'y'.repeat(61)} | b`,
      'NEXT: x? | a | b | c',
    ])
      expect(nextIn(`Done.\n${l}`)).toEqual({ rest: 'Done.' });
    expect(nextIn('What NEXT: is not a line of its own')).toEqual({ rest: 'What NEXT: is not a line of its own' });
  });
});

describe('the Atelier’s choices', () => {
  it('offers Codex’s own models with their efforts, and checks what is picked', () => {
    fs.mkdirSync(env.CODEX_HOME, { recursive: true });
    fs.writeFileSync(
      path.join(env.CODEX_HOME, 'models_cache.json'),
      JSON.stringify({
        models: [
          {
            slug: 'gpt-x',
            display_name: 'GPT-X',
            visibility: 'list',
            supported_reasoning_levels: [{ effort: 'low' }, { effort: 'high' }],
          },
          { slug: 'gpt-hidden', visibility: 'hide' },
          { slug: 'bad; rm', visibility: 'list' },
        ],
      }),
    );
    expect(aiModels(env).codex).toEqual([
      { id: 'gpt-x', label: 'GPT-X', efforts: ['low', 'high'], defaultEffort: null },
    ]);
    expect(checkedChoice('codex', 'gpt-x', 'high', env)).toEqual({ model: 'gpt-x', effort: 'high' });
    expect(checkedChoice('codex', 'gpt-x', 'max', env)).toEqual({ model: 'gpt-x' });
    expect(checkedChoice('codex', 'gpt-hidden', 'low', env)).toEqual({ effort: 'low' });
    expect(checkedChoice('claude', 'opus', 'xhigh', env)).toEqual({ model: 'opus', effort: 'xhigh' });
    expect(checkedChoice('claude', 'haiku', 'high', env)).toEqual({ model: 'haiku' });
  });

  it('takes Fast only for a model with a fast tier, and a known permission (D116)', () => {
    fs.mkdirSync(env.CODEX_HOME, { recursive: true });
    fs.writeFileSync(
      path.join(env.CODEX_HOME, 'models_cache.json'),
      JSON.stringify({
        models: [
          { slug: 'gpt-quick', visibility: 'list', service_tiers: [{ id: 'priority', name: 'Fast' }] },
          { slug: 'gpt-slow', visibility: 'list' },
        ],
      }),
    );
    expect(aiModels(env).codex.map((m) => [m.id, !!m.fast])).toEqual([
      ['gpt-quick', true],
      ['gpt-slow', false],
    ]);
    expect(checkedChoice('codex', 'gpt-quick', undefined, env, { speed: 'fast' })).toEqual({
      model: 'gpt-quick',
      speed: 'fast',
    });
    expect(checkedChoice('codex', 'gpt-slow', undefined, env, { speed: 'fast' })).toEqual({ model: 'gpt-slow' });
    expect(checkedChoice('claude', 'opus', undefined, env, { speed: 'fast', permission: 'full' })).toEqual({
      model: 'opus',
      speed: 'fast',
      permission: 'full',
    });
    // "edit" is the default, so it is not passed; anything unknown is dropped
    expect(checkedChoice('claude', 'haiku', undefined, env, { speed: 'fast', permission: 'edit' })).toEqual({
      model: 'haiku',
    });
    expect(checkedChoice('claude', undefined, undefined, env, { permission: 'root; rm' })).toEqual({});
  });

  it('takes ultracode only as a real true, with any effort (D120)', () => {
    expect(checkedChoice('claude', 'opus', 'medium', env, { ultracode: true })).toEqual({
      model: 'opus',
      effort: 'medium',
      ultracode: true,
    });
    expect(checkedChoice('codex', undefined, 'low', env, { ultracode: true })).toEqual({
      effort: 'low',
      ultracode: true,
    });
    for (const v of ['true', 1, false, null, {}, undefined])
      expect(checkedChoice('claude', 'opus', undefined, env, { ultracode: v })).toEqual({ model: 'opus' });
  });

  it('names Claude’s model ids as people say them (D119)', () => {
    expect(claudeModelLabel('claude-opus-5-5')).toBe('Opus 5.5');
    expect(claudeModelLabel('claude-fable-5-2')).toBe('Fable 5.2');
    expect(claudeModelLabel('claude-fable-5')).toBe('Fable 5');
    expect(claudeModelLabel('claude-haiku-4-5-20251001')).toBe('Haiku 4.5');
    expect(claudeModelLabel('opus')).toBeNull();
    expect(claudeModelLabel('claude-opus-5-5; rm')).toBeNull();
  });

  it('offers the versions Claude Code caches, each family’s newest first, and accepts only those (D119, D175)', () => {
    const cost = { inputTokens: 5, outputTokens: 25 };
    fs.mkdirSync(env.CLAUDE_CONFIG_DIR, { recursive: true });
    fs.writeFileSync(
      path.join(env.CLAUDE_CONFIG_DIR, '.claude.json'),
      JSON.stringify({
        additionalModelCostsCache: {
          'claude-sonnet-5-5': cost,
          'claude-haiku-4-5-20251001': cost,
          'claude-opus-4-5-20251101': cost,
          'claude-opus-5-6': cost,
          'claude-opus-5-5': { ...cost, fast: cost },
          'claude-fable-5-2': { ...cost, fast: cost },
          'claude-fable-5': cost,
          'claude-haiku-5-5': cost,
          'claude-secret-9': cost,
          'not-a-claude-id': cost,
        },
        additionalModelOptionsCache: [
          { value: 'claude-sonnet-5-6', label: 'Sonnet 5.6' },
          {
            value: 'cc-update-required-1',
            label: 'Opus 5.6 (disabled)',
            description: 'Update to 2.1.354+ to use Opus 5.6',
            disabled: true,
          },
          { value: 'claude-orchid', label: 'Orchid' },
        ],
        modelAccessCache: [{ model: 'claude-secret-9', allowed: false }],
        oauthAccount: { emailAddress: 'never read' },
      }),
    );
    const claude = aiModels(env).claude;
    expect(claude.map((m) => m.label)).toEqual([
      'Fable 5.2',
      'Opus 5.5',
      'Sonnet 5.6',
      'Haiku 5.5',
      'Fable 5',
      'Opus 4.5',
      'Sonnet 5.5',
      'Haiku 4.5',
      // a new one whose id says no version, by its name
      'Orchid',
      // out, but for a newer Claude Code: shown last, with what it needs (D176)
      'Opus 5.6',
    ]);
    expect(claude.at(-1)).toMatchObject({ id: 'claude-opus-5-6', needs: '2.1.354' });
    // a pick saved by its alias is the family's newest version
    expect(checkedChoice('claude', 'opus', undefined, env)).toEqual({ model: 'claude-opus-5-5' });
    // one that needs a newer Claude Code never runs, until the one here is that new
    expect(checkedChoice('claude', 'claude-opus-5-6', undefined, env)).toEqual({});
    noteClaudeVersion(env, '2.1.353');
    expect(checkedChoice('claude', 'claude-opus-5-6', undefined, env)).toEqual({});
    noteClaudeVersion(env, '2.2.0');
    expect(checkedChoice('claude', 'claude-opus-5-6', undefined, env)).toEqual({ model: 'claude-opus-5-6' });
    expect(checkedChoice('claude', 'opus', undefined, env)).toEqual({ model: 'claude-opus-5-6' });
    expect(aiModels(env).claude.some((m) => m.needs)).toBe(false);
    noteClaudeVersion(env, '2.1.353');
    expect(claude.find((m) => m.id === 'claude-opus-5-5')).toEqual({
      id: 'claude-opus-5-5',
      label: 'Opus 5.5',
      efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
      defaultEffort: null,
      fast: true,
      alias: 'opus',
    });
    expect(claude.find((m) => m.id === 'claude-haiku-5-5')?.efforts).toEqual([]);
    expect(checkedChoice('claude', 'claude-opus-5-5', 'max', env, { speed: 'fast' })).toEqual({
      model: 'claude-opus-5-5',
      effort: 'max',
      speed: 'fast',
    });
    expect(checkedChoice('claude', 'claude-haiku-4-5-20251001', 'high', env)).toEqual({
      model: 'claude-haiku-4-5-20251001',
    });
    // not offered (unknown, denied by the access cache, or not cached at all): never on a command line
    expect(checkedChoice('claude', 'claude-secret-9', undefined, env)).toEqual({});
    expect(checkedChoice('claude', 'claude-opus-9-9', undefined, env)).toEqual({});
    expect(checkedChoice('claude', 'not-a-claude-id', undefined, env)).toEqual({});
    fs.rmSync(path.join(env.CLAUDE_CONFIG_DIR, '.claude.json'));
    expect(aiModels(env).claude.map((m) => m.id)).toEqual(['fable', 'opus', 'sonnet', 'haiku']);
  });

  it('reads skills, with folded descriptions', () => {
    const skill = path.join(env.CLAUDE_CONFIG_DIR, 'skills', 'tidy');
    fs.mkdirSync(skill, { recursive: true });
    fs.writeFileSync(
      path.join(skill, 'SKILL.md'),
      '---\nname: tidy\ndescription: >\n  Tidies the code\n  and the docs.\n---\nBody.\n',
    );
    expect(aiSkills(dir, env).claude).toEqual([{ name: 'tidy', description: 'Tidies the code and the docs.' }]);
  });
});

describe('hand-overs in a reply (D121)', () => {
  it('takes the whole prompt, over several lines, up to the end of the reply', () => {
    expect(handoffsIn('Done.\nHANDOFF @Codex: Cinematic image:\n- a lighthouse\n- 35 mm\n', 'claude')).toEqual([
      { cli: 'codex', prompt: 'Cinematic image:\n- a lighthouse\n- 35 mm' },
    ]);
  });

  it('tolerates markdown around the marker and a prompt starting on the next line', () => {
    expect(handoffsIn('**HANDOFF @Codex:** add a route', 'claude')).toEqual([{ cli: 'codex', prompt: 'add a route' }]);
    expect(handoffsIn('`HANDOFF @codex`: add a route', 'claude')).toEqual([{ cli: 'codex', prompt: 'add a route' }]);
    expect(handoffsIn('> - HANDOFF @Claude:\n\nadd a hook\nthen test it', 'codex')).toEqual([
      { cli: 'claude', prompt: 'add a hook\nthen test it' },
    ]);
    expect(handoffsIn('```\nHANDOFF @Codex: add a route\nand a test\n```', 'claude')).toEqual([
      { cli: 'codex', prompt: 'add a route\nand a test' },
    ]);
    expect(handoffsIn('HANDOFF @Codex:\n```text\nA cinematic image\n```', 'claude')).toEqual([
      { cli: 'codex', prompt: 'A cinematic image' },
    ]);
  });

  it('ends a prompt at the next marker, and leaves out empty ones, ones to itself and mentions in prose', () => {
    expect(handoffsIn('HANDOFF @Codex: one\nHANDOFF @Claude: me\nHANDOFF @Codex: two', 'claude')).toEqual([
      { cli: 'codex', prompt: 'one' },
      { cli: 'codex', prompt: 'two' },
    ]);
    expect(handoffsIn('HANDOFF @Codex:   \n', 'claude')).toEqual([]);
    expect(handoffsIn('I could write HANDOFF @Codex: later.', 'claude')).toEqual([]);
  });
});

it('takes the name an AI gives its conversation out of the reply (D207)', () => {
  expect(titleIn('**CONVERSATION TITLE:** "Bakery opening hours".\n\nHere they are.')).toEqual({
    ...{ rest: 'Here they are.', title: 'Bakery opening hours' },
  });
  expect(titleIn('أهلًا\nCONVERSATION TITLE: مواعيد المخبز').title).toBe('مواعيد المخبز');
  // too long for a name: out of the reply all the same
  expect(titleIn(`CONVERSATION TITLE: ${'x'.repeat(81)}\nYes`)).toEqual({ rest: 'Yes' });
  // a title an answer may really hold
  expect(titleIn('TITLE: The storm')).toEqual({ rest: 'TITLE: The storm' });
});
