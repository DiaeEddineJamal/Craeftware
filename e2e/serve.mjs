/*
 * The server the end-to-end tests run against: the starter site (fr / en / ar) and the built back
 * office at /admin, on a fresh database, and a stand-in for the client's public site, which shows the
 * drafts it is asked for (docs/preview-protocol.md). The same back office is served a second time with a
 * client's identity (custom/brand.json), on E2E_BRAND_PORT. Sign-in codes are on; e-mails go to a file the tests read.
 * Locally the database is an embedded Postgres; CI passes E2E_DATABASE_URL (its Postgres service).
 * Run `npm run build` first.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { adminDir } from '@craeftware/admin';
import { createApi, localDiskStorage } from '@craeftware/api';
import { site } from '../examples/starter/dist/site.js';

const state = process.env.E2E_STATE ?? path.join(os.tmpdir(), 'craeftware-e2e');
fs.rmSync(state, { recursive: true, force: true });
fs.mkdirSync(state, { recursive: true });
const port = Number(process.env.E2E_PORT ?? 4300);
const sitePort = Number(process.env.E2E_SITE_PORT ?? 4305);
const brandPort = Number(process.env.E2E_BRAND_PORT ?? 4306);
const siteUrl = `http://localhost:${sitePort}`;
const pgPort = Number(process.env.E2E_PG_PORT ?? 55433);

let embedded;
let adminUrl = process.env.E2E_DATABASE_URL;
if (!adminUrl) {
  const { default: EmbeddedPostgres } = await import('embedded-postgres');
  embedded = new EmbeddedPostgres({
    databaseDir: path.join(state, 'pg'),
    user: 'e2e',
    password: 'e2e',
    port: pgPort,
    persistent: false,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    onLog: () => {},
    onError: () => {},
  });
  await embedded.initialise();
  await embedded.start();
  adminUrl = `postgresql://e2e:e2e@127.0.0.1:${pgPort}/postgres`;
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
const options = {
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
  adminUrl: `http://localhost:${port}/admin`,
  siteUrl,
  submissions: { perIp: 100, global: 1000, windowMs: 60_000 },
  logger: { log: () => {}, warn: console.warn, error: console.error },
};
const api = createApi(site, options);
// a client's identity: a dark teal café with a serif font, its own logo and words
const custom = path.join(state, 'custom');
fs.mkdirSync(path.join(custom, 'assets'), { recursive: true });
fs.writeFileSync(
  path.join(custom, 'assets', 'logo.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="32" viewBox="0 0 120 32"><path fill="#2dd4bf" d="M4 16 16 4l12 12-12 12z"/><path fill="#99f6e4" d="M36 12h76v8H36z"/></svg>`,
);
fs.writeFileSync(
  path.join(custom, 'brand.json'),
  JSON.stringify({
    name: 'Café Zellige',
    logo: '/assets/logo.svg',
    colors: { primary: '#0f4c4a' },
    font: 'lora',
    radius: 4,
    theme: 'dark',
    signIn: {
      title: { fr: 'La maison du thé', ar: 'بيت الشاي' },
      text: { fr: 'À Fès depuis 1962.', ar: 'في فاس منذ 1962.' },
    },
  }),
);
const brandedApi = createApi(site, {
  ...options,
  brandFile: path.join(custom, 'brand.json'),
  assets: { dir: path.join(custom, 'assets') },
});
await api.migrate();
await api.seed({ admin });
const server = api.app.listen(port, () => console.log(`e2e server on http://localhost:${port}`));
const brandedServer = brandedApi.app.listen(brandPort);
// the client's site: its menu and the page's title, from the public API, with the draft it is given
const text = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const publicSite = http.createServer(async (req, res) => {
  const u = new URL(req.url, siteUrl);
  const draft = u.searchParams.get('fk-draft');
  const read = async (p) => {
    const r = await fetch(`http://localhost:${port}/api/public/${p}${draft ? `?draft=${draft}` : ''}`);
    return r.ok ? r.json() : null;
  };
  const [boot, page] = await Promise.all([
    read('bootstrap'),
    read(u.pathname === '/preview' ? `custom-pages/preview/${u.searchParams.get('t')}` : 'pages/home'),
  ]);
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end(`<!doctype html><html lang="${text(boot?.locale)}" dir="${text(boot?.dir)}"><title>Site</title>
<nav>${(boot?.settings.header.nav ?? []).map((l) => `<a href="#">${text(l.label)}</a>`).join(' ')}</nav>
<h1>${text(page?.data?.hero.title ?? page?.title)}</h1></html>`);
});
publicSite.listen(sitePort, '127.0.0.1');
const stop = async () => {
  server.close();
  brandedServer.close();
  publicSite.close();
  await brandedApi.close();
  await api.close();
  await embedded?.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
