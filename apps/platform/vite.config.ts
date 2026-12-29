import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defaultClientConditions } from 'vite';
import { defineConfig } from 'vitest/config';
import { licencesOf } from '../../packages/admin/font-licences';

const here = path.dirname(fileURLToPath(import.meta.url));

// The platform's UI, served by its local server (server/, DECISIONS.md D44). In development,
// `npm run dev -w @craeftware/platform` proxies /api and the built preview of the
// back office (vite.preview.config.ts) to a server started with `npm run platform`.
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    licencesOf(() => [
      '@fontsource-variable/texturina',
      '@fontsource-variable/geist-mono',
      '@fontsource/ibm-plex-sans-arabic',
    ]),
  ],
  resolve: {
    // @craeftware/ui is read from its sources and bundled in (DECISIONS.md D49)
    alias: { '@': path.join(here, 'src'), '@craeftware/ui': path.join(here, '../../packages/ui/src') },
    conditions: ['source', ...defaultClientConditions],
  },
  server: {
    port: 4401,
    proxy: {
      // the page's own address goes along: the platform answers its own pages only (D171)
      '/api': { target: 'http://localhost:4400', changeOrigin: false },
      '/brand-preview': { target: 'http://localhost:4400', changeOrigin: false },
    },
  },
  build: {
    outDir: 'dist/ui',
    emptyOutDir: true,
    sourcemap: true,
    // fonts are always files, never inlined data: URLs, which the content security policy refuses
    // (font-src 'self'); Vite inlines small files, like some subsets of the Arabic font
    assetsInlineLimit: (file: string) => (/\.(woff2?|ttf|otf)$/.test(file) ? false : undefined),
  },
  test: {
    name: 'platform-ui',
    environment: 'happy-dom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts'],
  },
});
