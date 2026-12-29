/*
 * The hand-off (DECISIONS.md D83): core/deploy.json and core/DEPLOY.md describe what a project
 * needs to run, from Craeftware's .env.example and the project's stack, and never hold a secret.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TEMPLATES } from '../src/core.js';
import { deployGuide, deployManifest, parseEnvExample } from '../src/deploy.js';

const envExample = fs.readFileSync(path.join(TEMPLATES, 'root', 'env.example'), 'utf8');

describe('the hand-off file', () => {
  it('reads every variable of .env.example, with its comment, and which ones are required or secret', () => {
    const vars = parseEnvExample(envExample);
    const byName = Object.fromEntries(vars.map((v) => [v.name, v]));
    expect(Object.keys(byName)).toEqual(
      expect.arrayContaining(['PORT', 'DATABASE_URL', 'JWT_SECRET', 'SMTP_PASSWORD']),
    );
    expect(byName.PORT).toMatchObject({ required: false, secret: false, default: '4100' });
    expect(byName.JWT_SECRET).toMatchObject({ required: true, secret: true, default: null });
    expect(byName.JWT_SECRET!.description).toMatch(/32 random characters/);
    // the example database address carries a password: never a default, always a secret
    expect(byName.DATABASE_URL).toMatchObject({ required: true, secret: true, default: null });
    expect(byName.ADMIN_PASSWORD!.secret).toBe(true);
    expect(byName.SMTP_PASSWORD!.secret).toBe(true);
    expect(byName.SMTP_HOST!.secret).toBe(false);
  });

  it('describes the stack: Spring Boot gets its own variables and a longer start', () => {
    const express = deployManifest({ name: 'acme', craeftware: '0.4.0', backend: 'express', envExample });
    const spring = deployManifest({ name: 'acme', craeftware: '0.4.0', backend: 'spring', envExample });
    expect(express.health).toEqual({ path: '/api/health', okStatus: 200, downStatus: 503, startPeriodSeconds: 20 });
    expect(spring.health.startPeriodSeconds).toBe(60);
    expect(express.env.map((v) => v.name)).not.toContain('SPRING_PORT');
    expect(spring.env.map((v) => v.name)).toEqual(expect.arrayContaining(['SPRING_PORT', 'JAVA_HOME']));
    expect(spring.volumes).toEqual([
      { path: '/app/uploads', env: 'UPLOAD_DIR', purpose: 'uploaded media (keep across deploys)' },
    ]);
  });

  it('writes the same for a person, with every variable', () => {
    const m = deployManifest({ name: 'acme', craeftware: '0.4.0', backend: 'spring', envExample });
    const guide = deployGuide(m);
    expect(guide).toContain('docker build -f core/Dockerfile -t acme .');
    expect(guide).toContain('java -jar dist/spring/app.jar');
    for (const v of m.env) expect(guide).toContain(`| \`${v.name}\` |`);
  });
});
