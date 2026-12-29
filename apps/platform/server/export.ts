/*
 * Exporting a project (D101, D108) and bringing one back. The export is one .zip with a folder named
 * after the project and three folders inside, each holding only its own part (Luzi, D108):
 *   backend/     the server: core/, custom/, package.json…, which serves the back office at /admin
 *   backoffice/  the back office: its built package (@craeftware/admin), the backend installs it from here
 *   frontend/    the site's front end: its files when the project has them (front/), else a README
 * The backend links to the back office by a relative path (`file:../backoffice/…`) in package.json,
 * its lock file and core/manifest.json, so `npm ci` and `npm run check` work in backend/ as it is.
 * Left out everywhere: what npm or a build recreates (node_modules, dist, target), git's own folder
 * and `.env` files, which hold secrets (`.env.example` stays). The zip writer and reader are small,
 * on Node's zlib (deflate, CRC-32), no dependency. `joinProject` turns such a zip (or a plain one of
 * a project) back into one project folder, for "Add an existing project" (D108).
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SKIP_DIRS = new Set(['node_modules', 'dist', 'target', '.git', '.turbo', '.next', 'coverage']);
const isSecret = (name: string) => name === '.env' || (name.startsWith('.env.') && name !== '.env.example');

export type Entry = { name: string; data: Buffer; mtime?: Date };

/** The files to export, as paths relative to the project, with forward slashes. */
export function exportedFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string, prefix: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) walk(path.join(dir, e.name), `${prefix}${e.name}/`);
      } else if (e.isFile() && !isSecret(e.name)) out.push(`${prefix}${e.name}`);
    }
  };
  walk(root, '');
  return out;
}

const ADMIN_TGZ = /^core\/vendor\/((?:craeftware|frescokit)-admin-[\w.-]+\.tgz)$/;
const FRONT = /^front\//;
const LINKED = ['package.json', 'package-lock.json', 'core/manifest.json'];

const BACKOFFICE_README = (name: string, file: string) => `# ${name}: the back office

\`${file}\` is the back office, built: Craeftware's @craeftware/admin package, with this client's
colours and texts applied at run time. The backend installs it from here (\`file:../backoffice/${file}\`
in backend/package.json) and serves it at \`/admin\`; it reads and writes through the backend's API.

Keep this folder next to backend/. An upgrade of Craeftware replaces this file.
`;

const FRONTEND_README = (name: string, kind: string) => `# ${name}: the front end

The site's front end${kind && kind !== 'by-hand' ? ` (${kind})` : ''} goes here. It reads the content from the
backend's public API: \`/api/public/bootstrap\` (the site, its pages and settings), \`/api/public/pages/:slug\`,
\`/api/public/collections/:name\`, and sends its forms to \`/api/public/submissions/:type\`, each with
\`?locale=fr|en|ar\`. The site definition (pages, collections, forms) lives in backend/custom/site.
`;

const BACKEND_NOTE = `
## Exported with its back office apart

This backend installs the back office from \`../backoffice\` (package.json, package-lock.json and
core/manifest.json point there), so keep the two folders side by side: \`npm ci\`, \`npm run check\`
and \`npm start\` work here as they are. To build the Docker image (core/Dockerfile reads
core/vendor/), copy the back office package back first: \`cp ../backoffice/*.tgz core/vendor/\`, and
point \`@craeftware/admin\` in package.json at \`file:core/vendor/…\` again.
`;

/** The project as the three folders of an export, under `<name>/` (D108). */
export function splitProject(root: string, name: string): Entry[] {
  const files = exportedFiles(root);
  const admin = files.map((f) => ADMIN_TGZ.exec(f)?.[1]).find(Boolean);
  const read = (rel: string) => fs.readFileSync(path.join(root, rel));
  const mtime = (rel: string) => fs.statSync(path.join(root, rel)).mtime;
  // the backend's own files point at the back office one folder up
  const relink = (text: string) => (admin ? text.split(`core/vendor/${admin}`).join(`../backoffice/${admin}`) : text);
  let kind = '';
  try {
    kind = JSON.parse(read('core/manifest.json').toString('utf8')).stacks?.frontend ?? '';
  } catch {
    /* no manifest: not a Craeftware core, exported as it is */
  }
  const out: Entry[] = [];
  let front = false;
  for (const rel of files) {
    if (admin && rel === `core/vendor/${admin}`) {
      out.push({ name: `${name}/backoffice/${admin}`, data: read(rel), mtime: mtime(rel) });
    } else if (FRONT.test(rel)) {
      front = true;
      out.push({ name: `${name}/frontend/${rel.slice('front/'.length)}`, data: read(rel), mtime: mtime(rel) });
    } else {
      let data = read(rel);
      if (admin && LINKED.includes(rel)) data = Buffer.from(relink(data.toString('utf8')));
      out.push({ name: `${name}/backend/${rel}`, data, mtime: mtime(rel) });
    }
  }
  if (admin) out.push({ name: `${name}/backoffice/README.md`, data: Buffer.from(BACKOFFICE_README(name, admin)) });
  if (!front) out.push({ name: `${name}/frontend/README.md`, data: Buffer.from(FRONTEND_README(name, kind)) });
  // the backend's README says how its back office is linked; one is written when the project has none
  if (admin) {
    const readme = out.find((e) => e.name === `${name}/backend/README.md`);
    if (readme) readme.data = Buffer.concat([readme.data, Buffer.from(BACKEND_NOTE)]);
    else out.push({ name: `${name}/backend/README.md`, data: Buffer.from(`# ${name}: the backend\n${BACKEND_NOTE}`) });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** The entries as they are, out of the one folder around everything, if there is one: the project's name. */
export function unwrapped(entries: Entry[]): { name: string | null; files: Entry[] } {
  const tops = new Set(entries.map((e) => e.name.split('/')[0]));
  const wrapped = tops.size === 1 && entries.every((e) => e.name.includes('/'));
  const name = wrapped ? [...tops][0]! : null;
  return { name, files: entries.map((e) => ({ ...e, name: wrapped ? e.name.slice(name!.length + 1) : e.name })) };
}

/**
 * Entries of an uploaded zip turned back into one project's files, relative to its folder (D108):
 * an export's three folders joined (the back office back in core/vendor, its links undone), or a
 * plain zip of a project, with or without one folder around it.
 */
export function joinProject(entries: Entry[]): { name: string | null; files: Entry[] } {
  const { name, files: inner } = unwrapped(entries);
  if (!inner.some((e) => e.name.startsWith('backend/'))) return { name, files: inner };

  const admin = inner
    .map((e) => /^backoffice\/((?:craeftware|frescokit)-admin-[\w.-]+\.tgz)$/.exec(e.name)?.[1])
    .find(Boolean);
  const unlink = (text: string) => (admin ? text.split(`../backoffice/${admin}`).join(`core/vendor/${admin}`) : text);
  const files: Entry[] = [];
  for (const e of inner) {
    if (e.name.startsWith('backend/')) {
      const rel = e.name.slice('backend/'.length);
      let data = e.data;
      if (admin && LINKED.includes(rel)) data = Buffer.from(unlink(data.toString('utf8')));
      if (rel === 'README.md') {
        // the note the export added goes again, and the README it wrote when there was none
        const text = data.toString('utf8').replace(BACKEND_NOTE, '');
        if (/^# .+: the backend\s*$/.test(text.trim())) continue;
        data = Buffer.from(text);
      }
      files.push({ ...e, name: rel, data });
    } else if (admin && e.name === `backoffice/${admin}`) files.push({ ...e, name: `core/vendor/${admin}` });
    else if (e.name.startsWith('frontend/') && e.name !== 'frontend/README.md')
      files.push({ ...e, name: `front/${e.name.slice('frontend/'.length)}` });
  }
  return { name, files };
}

/** DOS time and date for the zip headers. */
function dosTime(d: Date) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((Math.max(d.getFullYear(), 1980) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/** A .zip of the entries, deflated, with UTF-8 names. */
export function zip(entries: Entry[]): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const data = e.data;
    const packed = zlib.deflateRawSync(data);
    const name = Buffer.from(e.name, 'utf8');
    const crc = zlib.crc32(data);
    const { time, date } = dosTime(e.mtime ?? new Date());
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, name, packed);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4); // made by
    entry.writeUInt16LE(20, 6); // version needed
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt16LE(time, 12);
    entry.writeUInt16LE(date, 14);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, name);
    offset += local.length + name.length + packed.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}

export class ZipError extends Error {}

/**
 * Reads a .zip's files (stored or deflated). Refuses what could write outside the destination
 * (absolute paths, `..`), encrypted entries, and more than `maxBytes` once inflated (a zip bomb).
 */
export function unzip(buf: Buffer, maxBytes = 512 * 1024 * 1024): Entry[] {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0 || end + 22 > buf.length) throw new ZipError('not a zip');
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const out: Entry[] = [];
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) throw new ZipError('broken zip');
    const flags = buf.readUInt16LE(at + 8);
    const method = buf.readUInt16LE(at + 10);
    const packedSize = buf.readUInt32LE(at + 20);
    const size = buf.readUInt32LE(at + 24);
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const commentLen = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf
      .subarray(at + 46, at + 46 + nameLen)
      .toString('utf8')
      .replace(/\\/g, '/');
    at += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue; // a folder
    if (flags & 1) throw new ZipError('encrypted');
    if (name.startsWith('/') || /^[a-z]:/i.test(name) || name.split('/').includes('..'))
      throw new ZipError('unsafe path');
    total += size;
    if (total > maxBytes) throw new ZipError('too large');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + packedSize);
    const data =
      method === 0 ? Buffer.from(raw) : method === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: size + 1 }) : null;
    if (!data) throw new ZipError('unsupported compression');
    out.push({ name, data });
  }
  return out;
}

/** The export: the project split into its three folders, zipped under `<name>/`. */
export const zipProject = (root: string, name: string) => zip(splitProject(root, name));
