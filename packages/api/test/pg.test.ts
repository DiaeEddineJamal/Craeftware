import pg from 'pg';
import { expect, inject, it } from 'vitest';

it('reaches the test Postgres', async () => {
  const client = new pg.Client({ connectionString: inject('pgAdminUrl') });
  await client.connect();
  const r = await client.query('SHOW server_version');
  await client.end();
  expect(r.rows[0].server_version).toMatch(/^17\./);
});
