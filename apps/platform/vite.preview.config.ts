import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defaultClientConditions, defineConfig } from 'vite';
import { fontLicences } from '../../packages/admin/font-licences.ts';

const here = path.dirname(fileURLToPath(import.meta.url));

// The Brand tab's preview (preview/, DECISIONS.md D167): the back office's own screens, from its sources, on a
// page of their own that the platform shows in a frame. Built beside the platform's UI, after it: that build
// empties the folder.
export default defineConfig({
  root: path.join(here, 'preview'),
  base: '/brand-preview/',
  plugins: [react(), tailwindcss(), fontLicences],
  resolve: {
    // "@" is the back office here: its files import each other that way
    alias: {
      '@': path.join(here, '../../packages/admin/src'),
      '@craeftware/ui': path.join(here, '../../packages/ui/src'),
    },
    conditions: ['source', ...defaultClientConditions],
  },
  build: {
    outDir: path.join(here, 'dist/ui/brand-preview'),
    emptyOutDir: true,
    // fonts are files, never data: addresses (the page's policy), as in the back office
    assetsInlineLimit: (file: string) => (/\.(woff2?|ttf|otf)$/.test(file) ? false : undefined),
  },
});
