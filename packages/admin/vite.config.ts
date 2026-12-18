import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defaultClientConditions } from 'vite';
import { defineConfig } from 'vitest/config';

const here = path.dirname(fileURLToPath(import.meta.url));

// The back office is served by the client's API at /admin (DECISIONS.md D27). In development,
// `npm run dev -w @frescokit/admin` proxies /api and /uploads to an API on port 4100.
export default defineConfig({
  base: '/admin/',
  plugins: [react(), tailwindcss()],
  resolve: {
    // @frescokit/ui is read from its sources and bundled in (DECISIONS.md D49)
    alias: { '@': path.join(here, 'src'), '@frescokit/ui': path.join(here, '../ui/src') },
    // workspace packages are read from their TypeScript sources
    conditions: ['source', ...defaultClientConditions],
  },
  server: {
    port: 3201,
    proxy: { '/api': 'http://localhost:4100', '/uploads': 'http://localhost:4100' },
  },
  build: { outDir: 'dist', emptyOutDir: true, sourcemap: true },
  test: {
    name: 'admin',
    environment: 'happy-dom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts'],
  },
});
