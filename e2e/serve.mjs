/*
 * The server the end-to-end tests run against: the starter site (fr / en / ar) and the built back
 * office at /admin, on a fresh database. Sign-in codes are on; e-mails go to a file the tests read.
 * Locally the database is an embedded Postgres; CI passes E2E_DATABASE_URL (its Postgres service).
 * Run `npm run build` first.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { adminDir } from '@frescokit/admin';
import { createApi, localDiskStorage } from '@frescokit/api';
import { site } from '../examples/starter/dist/site.js';

const state = process.env.E2E_STATE ?? path.join(os.tmpdir(), 'frescokit-e2e');
fs.rmSync(state, { recursive: true, force: true });
fs.mkdirSync(state, { recursive: true });
const port = Number(process.env.E2E_PORT ?? 4300);

let embedded;
let adminUrl = process.env.E2E_DATABASE_URL;
if (!adminUrl) {
  const { default: EmbeddedPostgres } = await import('embedded-postgres');
  embedded = new EmbeddedPostgres({
    databaseDir: path.join(state, 'pg'),
    user: 'e2e',
    password: 'e2e',
    port: 55433,
    persistent: false,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    onLog: () => {},
    onError: () => {},
  });
  await embedded.initialise();
  await embedded.start();
  adminUrl = 'postgresql://e2e:e2e@127.0.0.1:55433/postgres';
}
const c = new pg.Client({ connectionString: adminUrl });
await c.connect();
await c.query('DROP DATABASE IF EXISTS fk_e2e WITH (FORCE)');
await c.query("CREATE DATABASE fk_e2e ENCODING 'UTF8' TEMPLATE template0");
await c.end();
const url = new URL(adminUrl);
url.pathname = '/fk_e2e';

// a test administrator made for this run only
const admin = { email: 'e2e@example.test', password: crypto.randomBytes(12).toString('base64url'), name: 'E2E' };
fs.writeFileSync(path.join(state, 'admin.json'), JSON.stringify(admin));
const mails = [];
const api = createApi(site, {
  databaseUrl: url.toString(),
  jwtSecret: crypto.randomBytes(48).toString('base64url'),
  mailer: {
    send: async (m) => {
      mails.push({ to: m.to, subject: m.subject, text: m.text });
      fs.writeFileSync(path.join(state, 'mail.json'), JSON.stringify(mails));
    },
  },
  storage: localDiskStorage({ dir: path.join(state, 'uploads') }),
  admin: { dir: adminDir },
  submissions: { perIp: 100, global: 1000, windowMs: 60_000 },
  logger: { log: () => {}, warn: console.warn, error: console.error },
});
await api.migrate();
await api.seed({ admin });
const server = api.app.listen(port, () => console.log(`e2e server on http://localhost:${port}`));
const stop = async () => {
  server.close();
  await api.close();
  await embedded?.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
