/*
 * Modules and roles (DECISIONS.md D52, D53): a module's permission goes to the built-in roles that
 * should have it, also when the module is added to a running project, never to editors when it
 * says so, and a permission a superadmin took away stays away.
 */
import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { f, withModules, type ModuleSpec } from '@craeftware/schema';
import { createApi } from '../src/index.js';
import { startApi } from './helpers.js';
import { site } from './site.js';

const spec = (name: string, editors: boolean): ModuleSpec => ({
  spec: 1,
  name,
  version: '1.0.0',
  label: name,
  singular: name,
  fields: [f.text('title', 'Title')],
  screen: { titleField: 'title' },
  access: { editors },
});

let env: Awaited<ReturnType<typeof startApi>>;
beforeAll(async () => {
  env = await startApi({ site: withModules(site, [spec('leads', false)]) });
});
afterAll(() => env.close());

const perms = async (role: string) =>
  (await env.api.db.one<{ permissions: string[] }>('SELECT permissions FROM roles WHERE key = $1', [role]))!
    .permissions as string[];

describe('module permissions', () => {
  it('go to admins, and to editors only when the module says so', async () => {
    expect(await perms('admin')).toContain('collection:leads');
    expect(await perms('editor')).not.toContain('collection:leads');
    expect(await perms('editor')).toContain('collection:news');
  });

  it('reach the built-in roles when a module is added later; a removed one stays removed', async () => {
    // a superadmin takes news away from editors
    await env.api.db.q(`UPDATE roles SET permissions = permissions - 'collection:news' WHERE key = 'editor'`);
    const later = createApi(withModules(site, [spec('leads', false), spec('dealers', true)]), {
      pool: env.api.db.pool,
      jwtSecret: crypto.randomBytes(48).toString('base64url'),
      otp: { enabled: false },
      logger: { log: () => {}, warn: () => {}, error: () => {} },
    });
    await later.migrate();
    expect(await perms('admin')).toContain('collection:dealers');
    expect(await perms('editor')).toContain('collection:dealers');
    expect(await perms('editor')).not.toContain('collection:news');
    expect(await perms('editor')).not.toContain('collection:leads');
    // the editor sees the new module's screen through its permission
    const owner = await env.login();
    const editor = await env.userWithRole('editor', owner);
    // listing is open to every signed-in user (reference pickers); creating needs the permission
    expect(
      (await env.req('POST', '/api/admin/collections/leads', { token: editor.token, body: { title: { fr: 'x' } } }))
        .status,
    ).toBe(403);
  });
});
