/* Forge's settings (D134): what the run takes from them, and the environment variables that still win. */
import { describe, expect, it } from 'vitest';
import {
  applyValues,
  COMMAND_DEFAULTS,
  devOf,
  effectiveFor,
  FORGE_DEFAULTS,
  idleLimitFor,
  maxRunsFor,
  withHomes,
} from './forge-settings.js';

describe("Forge's settings", () => {
  it('take the limits from the settings, unless the environment fixes them (tests)', () => {
    expect(idleLimitFor({}, {})).toBe(15 * 60_000);
    expect(idleLimitFor({}, { idleMinutes: 30 })).toBe(30 * 60_000);
    expect(idleLimitFor({ CRAEFTWARE_AI_IDLE_MS: '2500' }, { idleMinutes: 30 })).toBe(2500);
    expect(maxRunsFor({}, {})).toBe(3);
    expect(maxRunsFor({}, { maxRuns: 6 })).toBe(6);
    expect(maxRunsFor({ CRAEFTWARE_AI_MAX_RUNS: '1' }, { maxRuns: 6 })).toBe(1);
  });

  it('give the CLIs their data folders when set, and the environment’s otherwise', () => {
    const env = { CODEX_HOME: '/env/codex', PATH: '/bin' };
    expect(withHomes(env, {})).toEqual(env);
    expect(withHomes(env, { claudeHome: '/c', codexHome: '/x' })).toEqual({
      CODEX_HOME: '/x',
      CLAUDE_CONFIG_DIR: '/c',
      PATH: '/bin',
    });
  });

  it('let a project override what a conversation starts with, and nothing of the computer', () => {
    const data = {
      projectsDir: '/p',
      projects: [],
      forge: { permission: 'auto' as const, maxRuns: 5 },
    };
    const entry = { path: '/p/a', forge: { permission: 'read' as const, web: false, connectors: ['pinger'] } };
    expect(effectiveFor(data)).toEqual({
      ...FORGE_DEFAULTS,
      ...COMMAND_DEFAULTS,
      permission: 'auto',
      maxRuns: 5,
      connectors: null,
    });
    expect(effectiveFor(data, entry)).toMatchObject({
      permission: 'read',
      web: false,
      maxRuns: 5,
      connectors: ['pinger'],
    });
    // a computer setting written into a project by hand is ignored
    expect(effectiveFor(data, { path: '/p/b', forge: { maxRuns: 8 } as never }).maxRuns).toBe(5);
  });

  it('give a project its own commands, none by default, and a dev server only with both its parts (D135)', () => {
    const data = { projectsDir: '/p', projects: [] };
    expect(effectiveFor(data)).toMatchObject({ exclude: [], setupCommand: '', devCommand: '', devUrl: '' });
    const e = effectiveFor(data, {
      path: '/p/a',
      forge: { exclude: ['coverage/'], setupCommand: 'npm ci', devCommand: 'npm run dev' },
    });
    expect(e).toMatchObject({ exclude: ['coverage/'], setupCommand: 'npm ci', checkCommand: '' });
    expect(devOf(e)).toBeNull();
    expect(devOf({ ...e, devUrl: 'http://localhost:5173/' })).toEqual({
      command: 'npm run dev',
      url: 'http://localhost:5173/',
    });
  });

  it('remove a value given as null, and the whole object once empty', () => {
    expect(applyValues({ web: false, permission: 'read' }, { web: null })).toEqual({ permission: 'read' });
    expect(applyValues({ web: false }, { web: null })).toBeUndefined();
    expect(applyValues(undefined, { sounds: false })).toEqual({ sounds: false });
  });
});
