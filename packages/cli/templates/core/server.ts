/*
 * Craeftware core: the server. Do not edit (CLAUDE.md): put the client's logic in custom/.
 *
 * Options from the environment (see .env.example), migrations, the first administrator on an
 * empty database, then listen. The client's site definition, hooks and routes come from custom/,
 * with its modules (custom/modules: specs merged into the site, code slots composed with the hooks
 * and routes, DECISIONS.md D52, D54).
 * Deletes what has been kept long enough at start and every day after (law 09-08). Stops cleanly
 * on SIGTERM (Docker, PaaS).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { adminDir } from '@craeftware/admin';
import { composeHooks, composeRoutes, configFromEnv, createApi } from '@craeftware/api';
import { withModules } from '@craeftware/schema';
import hooks from '../custom/hooks.js';
import { modules, slots } from '../custom/modules/index.js';
import routes from '../custom/routes.js';
import { site as baseSite } from '../custom/site/index.js';

const env = process.env;
const port = Number(env.PORT || 4100);
// the back office, at /admin on this address
const backOffice = fs.existsSync(path.join(adminDir, 'index.html')) ? { dir: adminDir } : undefined;
if (!backOffice) console.warn('The back office files are missing: /admin is off.');
// what is deployed, for /api/health (D84): this project's version and its core's Craeftware
const version = {
  app: String(JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version),
  craeftware: '{{craeftware}}',
};
const site = withModules(baseSite, modules);
const api = createApi(site, {
  ...configFromEnv(env),
  version,
  admin: backOffice,
  // the project's own files, like its logo, at /assets (D108)
  assets: { dir: fileURLToPath(new URL('../../custom/assets/', import.meta.url)) },
  // the client's identity, over the site definition's; set by our team, never from the back office
  brandFile: fileURLToPath(new URL('../../custom/brand.json', import.meta.url)),
  hooks: composeHooks(hooks, ...slots.map((s) => s.slot.hooks)),
  routes: composeRoutes(
    routes,
    slots.map((s) => ({ name: s.name, routes: s.slot.routes })),
  ),
});

await api.migrate();
if (env.ADMIN_EMAIL && env.ADMIN_PASSWORD) {
  const { admin, entries } = await api.seed({
    admin: { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD, name: env.ADMIN_NAME },
  });
  if (admin) console.log(`First administrator created: ${env.ADMIN_EMAIL}`);
  if (entries) console.log(`${entries} default entries created`);
} else {
  await api.seed();
}

/** Retention: several instances may each run it, it is safe to repeat. */
async function purge() {
  try {
    const r = await api.purge();
    if (r.deleted || r.anonymised || r.logsDeleted)
      console.log(
        `Retention: ${r.deleted} answers deleted, ${r.anonymised} kept for a legal hold, ${r.logsDeleted} log rows deleted`,
      );
  } catch (e) {
    console.error('Retention purge failed:', e);
  }
}
await purge();
const daily = setInterval(purge, 24 * 3_600_000);
daily.unref();

const server = api.app.listen(port, () => console.log(`${site.name} API ready on http://localhost:${port}`));

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    clearInterval(daily);
    server.close(() => {
      api.close().finally(() => process.exit(0));
    });
  });
}
