import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defaultClientConditions } from 'vite';
import { defineConfig } from 'vitest/config';

const here = path.dirname(fileURLToPath(import.meta.url));

// The platform's UI, served by its local server (server/, DECISIONS.md D44). In development,
// `npm run dev -w @frescokit/platform` proxies /api to a server started with `npm run platform`.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    // @frescokit/ui is read from its sources and bundled in (DECISIONS.md D49)
    alias: { '@': path.join(here, 'src'), '@frescokit/ui': path.join(here, '../../packages/ui/src') },
    conditions: ['source', ...defaultClientConditions],
  },
  server: { port: 4401, proxy: { '/api': 'http://localhost:4400' } },
  build: { outDir: 'dist/ui', emptyOutDir: true, sourcemap: true },
  test: {
    name: 'platform-ui',
    environment: 'happy-dom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts'],
  },
});
