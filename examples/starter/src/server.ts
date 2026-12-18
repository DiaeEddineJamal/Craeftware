/*
 * The starter's server: options from the environment (see .env.example), migrations, the first
 * administrator on an empty database, then listen. Stops cleanly on SIGTERM (Docker, PaaS).
 */
import { configFromEnv, createApi } from '@frescokit/api';
import { site } from './site.js';

const env = process.env;
const port = Number(env.PORT || 4100);
const api = createApi(site, configFromEnv(env));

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

const server = api.app.listen(port, () => console.log(`${site.name} API ready on http://localhost:${port}`));

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    server.close(() => {
      api.close().finally(() => process.exit(0));
    });
  });
}
