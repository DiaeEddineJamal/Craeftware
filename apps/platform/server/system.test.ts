/* The onboarding's install commands (D114): fixed, per tool, install or upgrade; and which Java counts (D194). */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { installCommand, javaVersion } from './system.js';

describe.runIf(process.platform === 'win32')('installCommand on Windows', () => {
  it('uses winget for the system tools, npm for the AI command lines', () => {
    expect(installCommand('node', false)).toMatch(/^winget install --id OpenJS\.NodeJS\.LTS --exact /);
    expect(installCommand('npm', true)).toMatch(/^winget upgrade --id OpenJS\.NodeJS\.LTS /);
    expect(installCommand('git', false)).toContain('Git.Git');
    expect(installCommand('java', false)).toMatch(/^winget install --id EclipseAdoptium\.Temurin\.25\.JDK /);
    // an older Java is another package, which has no upgrade to 25
    expect(installCommand('java', true)).toBe(installCommand('java', false));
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

describe('javaVersion', () => {
  it('is none when JAVA_HOME has no Java, whatever PATH has: the project would not start', () => {
    expect(javaVersion({ ...process.env, JAVA_HOME: path.join(os.tmpdir(), 'no-java-here') })).toBeNull();
  });

  it.runIf(process.platform !== 'win32')('takes JAVA_HOME before PATH', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-java-'));
    const fake = (at: string, version: string) => {
      fs.mkdirSync(path.join(dir, at), { recursive: true });
      const text = `#!/bin/sh\necho 'openjdk version "${version}" 2025-09-16' >&2\n`;
      fs.writeFileSync(path.join(dir, at, 'java'), text, { mode: 0o755 });
    };
    fake('home/bin', '25');
    fake('onpath', '1.8.0_513');
    const PATH = `${path.join(dir, 'onpath')}:${process.env.PATH}`;
    expect(javaVersion({ PATH, JAVA_HOME: path.join(dir, 'home') })).toBe('25');
    expect(javaVersion({ PATH })).toBe('1.8.0');
    fs.rmSync(dir, { recursive: true });
  });
});
