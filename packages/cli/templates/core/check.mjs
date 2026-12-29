#!/usr/bin/env node
/*
 * Craeftware core: the core check. Do not edit (CLAUDE.md).
 *
 * Compares every file listed in core/manifest.json with its fingerprint (sha256). Fails when a
 * core file was changed, is missing, or when a file that Craeftware did not put there appears in
 * core/. Run by the pre-commit hook (.githooks/pre-commit) and in CI. No dependencies.
 *
 * Text files are compared with Unix line endings, so a checkout that converts them still passes.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MESSAGE =
  'This file belongs to Craeftware core. Put your change in custom/ using a hook, or upgrade the module in Craeftware.';

const BINARY = /\.(tgz|gz|zip|png|jpe?g|gif|webp|ico|woff2?)$/i;

/** The fingerprint of one file: sha256 of its bytes, line endings made Unix for text files. */
export function fingerprint(file) {
  const bytes = fs.readFileSync(file);
  const data = BINARY.test(file) ? bytes : Buffer.from(bytes.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
  return crypto.createHash('sha256').update(data).digest('hex');
}

const walk = (dir) =>
  fs.existsSync(dir)
    ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const p = path.join(dir, e.name);
        return e.isDirectory() ? walk(p) : [p];
      })
    : [];

/** Problems with the core of the project in `root`: an empty list when it is intact. */
export function checkCore(root) {
  const manifestFile = path.join(root, 'core', 'manifest.json');
  if (!fs.existsSync(manifestFile)) return [{ file: 'core/manifest.json', problem: 'missing' }];
  const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  const problems = [];
  for (const [file, hash] of Object.entries(manifest.files)) {
    const abs = path.join(root, file);
    if (!fs.existsSync(abs)) problems.push({ file, problem: 'missing' });
    else if (fingerprint(abs) !== hash) problems.push({ file, problem: 'changed' });
  }
  for (const abs of walk(path.join(root, 'core'))) {
    const file = path.relative(root, abs).split(path.sep).join('/');
    if (file !== 'core/manifest.json' && !(file in manifest.files)) problems.push({ file, problem: 'added' });
  }
  return problems;
}

const WHAT = { changed: 'changed', missing: 'missing', added: 'not part of Craeftware core' };

/** Run as a command: print the problems and exit 1, or say the core is intact. */
export function main(root = process.cwd()) {
  const problems = checkCore(root);
  if (!problems.length) {
    console.log('Craeftware core: intact.');
    return 0;
  }
  console.error('Craeftware core check failed:');
  for (const p of problems) console.error(`  ${p.file}: ${WHAT[p.problem]}`);
  console.error(`\n${MESSAGE}`);
  return 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  process.exit(main(path.resolve(here, '..')));
}
