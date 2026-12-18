/*
 * Module code slots (DECISIONS.md D54): a project's hooks and its modules' slots run together;
 * a slot's routes answer under /api/custom/<module>/ with the engine's guards.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { composeHooks, composeRoutes, defineHooks, defineRoutes, defineSlot } from '../src/index.js';
import { startApi } from './helpers.js';

const calls: string[] = [];
const project = defineHooks({
  'entry.beforeSave': ({ data }) => ({ ...data, summary: { fr: 'projet' } }),
  'entry.afterSave': () => void calls.push('project'),
});
const slot = defineSlot({
  hooks: {
    // sees what the project's hook returned, and adds to it
    'entry.beforeSave': ({ data }) => ({ ...data, body: { fr: `${data.summary.fr} + module` } }),
    'entry.afterSave': () => {
      calls.push('module');
      throw new Error('the module’s CRM is down');
    },
  },
  routes: (r, { signedIn }) => {
    r.post('/callback', (req, res) => void res.json({ paid: req.body?.order }));
    r.get('/private', signedIn, (_req, res) => void res.json({ ok: true }));
  },
});
const own = defineRoutes((r) => r.get('/hello', (_req, res) => void res.json({ hello: 'project' })));

let env: Awaited<ReturnType<typeof startApi>>;
let token: string;
beforeAll(async () => {
  env = await startApi({
    options: {
      hooks: composeHooks(project, slot.hooks),
      routes: composeRoutes(own, [{ name: 'payments', routes: slot.routes }]),
    },
  });
  token = await env.login();
});
afterAll(() => env.close());

describe('module code slots', () => {
  it('chain before hooks, and run every after hook even when one fails', async () => {
    const r = await env.req('POST', '/api/admin/collections/news', { token, body: { title: { fr: 'Un' } } });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ summary: { fr: 'projet' }, body: { fr: 'projet + module' } });
    await env.api.flush();
    expect(calls).toEqual(['project', 'module']);
    expect(env.logs.some((line) => line.some((x) => x instanceof Error && /CRM is down/.test(x.message)))).toBe(true);
  });

  it('mount a slot’s routes under /api/custom/<module>/, beside the project’s own, with the guards', async () => {
    expect((await env.req('GET', '/api/custom/hello')).body).toEqual({ hello: 'project' });
    expect((await env.req('POST', '/api/custom/payments/callback', { body: { order: 'A-1' } })).body).toEqual({
      paid: 'A-1',
    });
    expect((await env.req('GET', '/api/custom/payments/private')).status).toBe(401);
    expect((await env.req('GET', '/api/custom/payments/private', { token })).body).toEqual({ ok: true });
  });

  it('leave a single set of hooks as it is', () => {
    expect(composeHooks(project, undefined)['entry.afterSave']).toBe(project['entry.afterSave']);
  });
});
