/*
 * The Docker images, proven (DECISIONS.md D86): the starter is generated on each back-end stack,
 * its image built from core/Dockerfile as a client would, run against Postgres, and its health
 * check read. Run in CI, which has Docker; Craeftware must be built first (`npm run build`).
 *
 *   DOCKER_DATABASE_URL=postgresql://user:pass@localhost:5432/postgres node e2e/docker-smoke.mjs [express|nest|spring]
 *
 * The user in DOCKER_DATABASE_URL creates a database per stack. Containers use the host's network.
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { create, craeftwareVersion } from '../packages/cli/dist/index.js';

const admin = process.env.DOCKER_DATABASE_URL;
if (!admin) throw new Error('DOCKER_DATABASE_URL is needed (a Postgres user that can create databases).');
const stacks = process.argv[2] ? [process.argv[2]] : ['express', 'nest', 'spring'];

const run = (cmd, args, cwd) => {
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed (${r.status})`);
};

async function database(name) {
  const c = new pg.Client({ connectionString: admin });
  await c.connect();
  await c.query(`DROP DATABASE IF EXISTS ${name}`);
  await c.query(`CREATE DATABASE ${name} ENCODING 'UTF8' TEMPLATE template0`);
  await c.end();
  const u = new URL(admin);
  u.pathname = `/${name}`;
  return u.toString();
}

async function healthy(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let last = 'no answer';
  while (Date.now() < deadline) {
    try {
      const r = await fetch(url);
      const body = await r.json();
      if (r.ok) return body;
      last = `${r.status} ${JSON.stringify(body)}`;
    } catch (e) {
      last = e.message;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`not healthy after ${timeoutMs / 1000} s: ${last}`);
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-docker-'));
let failed = false;
for (const [i, backend] of stacks.entries()) {
  const name = `smoke-${backend}`;
  const port = 4400 + i;
  console.log(`\n== ${backend}: generate, build the image, run it`);
  try {
    const { root } = await create(path.join(dir, name), {
      from: 'starter',
      stacks: { backend, frontend: 'by-hand' },
      git: false,
    });
    run('docker', ['build', '-f', 'core/Dockerfile', '-t', `craeftware-${name}`, '.'], root);
    const databaseUrl = await database(name.replace('-', '_'));
    run('docker', [
      'run',
      '-d',
      '--name',
      name,
      '--network',
      'host',
      '-e',
      `PORT=${port}`,
      '-e',
      `DATABASE_URL=${databaseUrl}`,
      '-e',
      `JWT_SECRET=${crypto.randomBytes(48).toString('base64url')}`,
      '-e',
      'OTP_ENABLED=false',
      `craeftware-${name}`,
    ]);
    const body = await healthy(`http://127.0.0.1:${port}/api/health`, 180_000);
    const expected = {
      ok: true,
      db: true,
      ...(backend === 'spring' ? { modules: true } : {}),
      version: { app: '0.1.0', craeftware: craeftwareVersion() },
    };
    if (JSON.stringify(body) !== JSON.stringify(expected))
      throw new Error(`unexpected health: ${JSON.stringify(body)}, expected ${JSON.stringify(expected)}`);
    // the back office is in the image
    const office = await fetch(`http://127.0.0.1:${port}/admin/`);
    if (office.status !== 200) throw new Error(`/admin/ answered ${office.status}`);
    // the image's own HEALTHCHECK command runs inside it
    run('docker', ['exec', name, 'sh', '-c', healthcheckCommand(backend, port)]);
    console.log(`== ${backend}: healthy (${JSON.stringify(body)})`);
  } catch (e) {
    failed = true;
    console.error(`== ${backend}: FAILED: ${e.message}`);
    spawnSync('docker', ['logs', name], { stdio: 'inherit' });
  } finally {
    spawnSync('docker', ['rm', '-f', name], { stdio: 'ignore' });
  }
}
fs.rmSync(dir, { recursive: true, force: true });
process.exit(failed ? 1 : 0);

/** What the image's HEALTHCHECK runs, with this run's port. */
function healthcheckCommand(backend, port) {
  return backend === 'spring'
    ? `PORT=${port} node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"`
    : `PORT=${port} wget -qO- http://127.0.0.1:${port}/api/health`;
}
