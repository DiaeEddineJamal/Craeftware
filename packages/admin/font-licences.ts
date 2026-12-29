/* A Vite plugin for whatever is built with this folder's fonts.css: the back office, and the platform's preview of it. */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** The fonts' licences travel with them (OFL 1.1, condition 2): one file beside the built page. */
export const licencesOf = (packages: () => string[]) => ({
  name: 'font-licences',
  generateBundle(this: { emitFile(f: { type: 'asset'; fileName: string; source: string }): void }) {
    const require = createRequire(import.meta.url);
    const text = packages().map(
      (p) =>
        `${p}\n\n${fs.readFileSync(path.join(path.dirname(require.resolve(`${p}/package.json`)), 'LICENSE'), 'utf8')}`,
    );
    this.emitFile({ type: 'asset', fileName: 'licences/fonts.txt', source: text.join('\n\n----------\n\n') });
  },
});

export const fontLicences = licencesOf(() => {
  const css = fs.readFileSync(path.join(here, 'src/fonts.css'), 'utf8');
  return [...new Set([...css.matchAll(/url\('(@[\w-]+\/[\w-]+)/g)].map((m) => m[1]!))];
});
