/* The onboarding's install commands (D114): fixed, per tool, install or upgrade. */
import { describe, expect, it } from 'vitest';
import { installCommand } from './system.js';

describe.runIf(process.platform === 'win32')('installCommand on Windows', () => {
  it('uses winget for the system tools, npm for the AI command lines', () => {
    expect(installCommand('node', false)).toMatch(/^winget install --id OpenJS\.NodeJS\.LTS --exact /);
    expect(installCommand('npm', true)).toMatch(/^winget upgrade --id OpenJS\.NodeJS\.LTS /);
    expect(installCommand('git', false)).toContain('Git.Git');
    expect(installCommand('java', false)).toContain('EclipseAdoptium.Temurin.21.JDK');
    expect(installCommand('claude', false)).toBe('npm install -g @anthropic-ai/claude-code');
    expect(installCommand('codex', false)).toBe('npm install -g @openai/codex');
    expect(installCommand('anything; del *', false)).toBeNull();
  });
});

describe.runIf(process.platform !== 'win32')('installCommand elsewhere', () => {
  it('has none: the onboarding shows the command to copy', () => {
    expect(installCommand('git', false)).toBeNull();
  });
});
