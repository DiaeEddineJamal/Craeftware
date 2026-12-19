/*
 * FrescoKit core. Do not edit (CLAUDE.md).
 * Builds the Spring Boot side (core/spring) into dist/spring/app.jar with the Maven wrapper, so a
 * JDK is all a developer needs (DECISIONS.md D74). Run by `npm run build`.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'spring');
const windows = process.platform === 'win32';
// the wrapper by its full path: Windows may not look in the current folder for commands
const wrapper = path.join(dir, windows ? 'mvnw.cmd' : 'mvnw');
const r = spawnSync(windows ? `"${wrapper}"` : wrapper, ['-q', '-B', 'package', '-DskipTests'], {
  cwd: dir,
  stdio: 'inherit',
  shell: windows,
});
if (r.error) console.error(r.error.message);
process.exit(r.status ?? 1);
