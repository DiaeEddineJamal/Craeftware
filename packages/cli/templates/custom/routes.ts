/*
 * The client's own endpoints, under /api/custom/ (see core/HOOKS.md). Without `signedIn` (and
 * `need(permission)`) a route is public.
 */
import { defineRoutes } from '@craeftware/api';

export default defineRoutes(() => {
  // r.get('/hello', (_req, res) => void res.json({ hello: 'world' }));
});
