import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defaultClientConditions } from 'vite';
import { defineConfig } from 'vitest/config';

const here = path.dirname(fileURLToPath(import.meta.url));

/** The fonts' licences travel with them (OFL 1.1, condition 2): one file beside the built page. */
const fontLicences = {
  name: 'font-licences',
  generateBundle(this: { emitFile(f: { type: 'asset'; fileName: string; source: string }): void }) {
    const css = fs.readFileSync(path.join(here, 'src/fonts.css'), 'utf8');
    const packages = [...new Set([...css.matchAll(/url\('(@[\w-]+\/[\w-]+)/g)].map((m) => m[1]!))];
    const require = createRequire(import.meta.url);
    const text = packages.map(
      (p) =>
        `${p}\n\n${fs.readFileSync(path.join(path.dirname(require.resolve(`${p}/package.json`)), 'LICENSE'), 'utf8')}`,
    );
    this.emitFile({ type: 'asset', fileName: 'licences/fonts.txt', source: text.join('\n\n----------\n\n') });
  },
};

// The back office is served by the client's API at /admin (DECISIONS.md D27). In development,
// `npm run dev -w @frescokit/admin` proxies /api and /uploads to an API on port 4100.
export default defineConfig({
  base: '/admin/',
  plugins: [react(), tailwindcss(), fontLicences],
  resolve: {
    // @frescokit/ui is read from its sources and bundled in (DECISIONS.md D49)
    alias: { '@': path.join(here, 'src'), '@frescokit/ui': path.join(here, '../ui/src') },
    // workspace packages are read from their TypeScript sources
    conditions: ['source', ...defaultClientConditions],
  },
  server: {
    port: 3201,
    // the API sees this server's own address, as it does in a project (sessions answer one address only)
    proxy: Object.fromEntries(
      ['/api', '/uploads', '/assets'].map((p) => [p, { target: 'http://localhost:4100', changeOrigin: false }]),
    ),
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
    // fonts are always files, never inlined data: URLs, which the content security policy refuses
    // (font-src 'self'); Vite inlines small files, like some subsets of the Arabic font
    assetsInlineLimit: (file: string) => (/\.(woff2?|ttf|otf)$/.test(file) ? false : undefined),
  },
  test: {
    name: 'admin',
    environment: 'happy-dom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts'],
  },
});
