/*
 * The spec suite (DECISIONS.md D61) against the Express engine, in process: the reference the
 * other stacks are held to. The same suite runs against generated projects in
 * packages/cli/test/projects.test.ts.
 */
import { builderSuite, everyField, forEditors, specSuite, type SpecTarget } from '@craeftware/spec-tests';
import { withModules } from '@craeftware/schema';
import { afterAll, beforeAll, describe } from 'vitest';
import { startApi } from './helpers.js';
import { site } from './site.js';

const specs = [everyField('news'), forEditors];
let env: Awaited<ReturnType<typeof startApi>>;
let target: SpecTarget;

beforeAll(async () => {
  env = await startApi({ site: withModules(site, specs) });
  const adminToken = await env.login();
  target = { base: env.base, adminToken, editorToken: (await env.userWithRole('editor', adminToken)).token };
});
afterAll(() => env.close());

describe.each(specs)('Express: $name', (spec) => specSuite(spec, () => target));
describe('Express: pages and media', () => builderSuite(() => target));
