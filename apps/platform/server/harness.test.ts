/* The Atelier's choices (D115): models and efforts checked, skills read from their SKILL.md. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { aiModels, aiSkills, checkedChoice } from './harness.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frescokit-harness-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
const env = { ...process.env, CLAUDE_CONFIG_DIR: path.join(dir, 'claude'), CODEX_HOME: path.join(dir, 'codex') };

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
