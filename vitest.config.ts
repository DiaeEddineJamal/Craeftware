import { defaultClientConditions, defaultServerConditions } from 'vite';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Workspace packages export a `source` condition pointing at their TypeScript sources, so tests run
// against `src/` without a build. `tsc -b` (typecheck, build) resolves the same packages to `dist/`.
export default defineConfig({
  resolve: { conditions: ['source', ...defaultClientConditions] },
  ssr: { resolve: { conditions: ['source', ...defaultServerConditions] } },
  test: {
    passWithNoTests: true,
    testTimeout: 30_000,
    hookTimeout: 120_000,
    projects: [
      // the back office: browser code, its own Vite config (packages/admin/vite.config.ts)
      'packages/admin',
      // the platform's screens: browser code, its own Vite config (apps/platform/vite.config.ts)
      'apps/platform',
      // the shared UI layer's pure helpers (brand colours)
      {
        extends: true,
        // the package's own imports, as the apps map them (D49)
        resolve: { alias: { '@frescokit/ui': fileURLToPath(new URL('packages/ui/src', import.meta.url)) } },
        test: { name: 'ui', include: ['packages/ui/src/**/*.test.{ts,tsx}'], environment: 'happy-dom' },
      },
      {
        extends: true,
        test: { name: 'schema', include: ['packages/schema/src/**/*.test.ts', 'clients/*/test/site.test.ts'] },
      },
      // the platform's local server, against generated projects
      { extends: true, test: { name: 'platform', include: ['apps/platform/{server,test}/**/*.test.ts'] } },
      // the CLI: generates projects into temporary folders (packs the built engine)
      {
        extends: true,
        test: {
          name: 'cli',
          include: ['packages/cli/test/**/*.test.ts'],
          exclude: ['packages/cli/test/projects.test.ts', 'packages/cli/test/import.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'api',
          include: [
            'packages/api/{src,test}/**/*.test.ts',
            'examples/*/test/**/*.test.ts',
            'clients/*/test/{api,compare}.test.ts',
            // two generated client projects, run on this Postgres (DECISIONS.md D41)
            'packages/cli/test/projects.test.ts',
            // a Legacy-engine site imported into a project, with its data (D93)
            'packages/cli/test/import.test.ts',
          ],
          // a real Postgres for the run: embedded locally, the CI service when TEST_DATABASE_URL is set
          globalSetup: ['packages/api/test/global-setup.ts'],
        },
      },
    ],
  },
});
