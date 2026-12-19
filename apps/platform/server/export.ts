/*
 * Exporting a project (D101): the whole project as one .zip, what a developer needs to run it
 * elsewhere (it builds with plain npm, BRIEF §2.1). Left out: what npm or the build recreates
 * (node_modules, dist, target), git's own folder, and `.env` files, which hold secrets
 * (`.env.example` stays). A small zip writer on Node's zlib (deflate, CRC-32), no dependency.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SKIP_DIRS = new Set(['node_modules', 'dist', 'target', '.git', '.turbo', '.next', 'coverage']);
const isSecret = (name: string) => name === '.env' || (name.startsWith('.env.') && name !== '.env.example');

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

/** DOS time and date for the zip headers. */
function dosTime(d: Date) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/** A .zip of the project, its files under one folder named after it. */
export function zipProject(root: string, folder: string): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const rel of exportedFiles(root)) {
    const full = path.join(root, rel);
    const data = fs.readFileSync(full);
    const packed = zlib.deflateRawSync(data);
    const name = Buffer.from(`${folder}/${rel}`, 'utf8');
    const crc = zlib.crc32(data);
    const { time, date } = dosTime(fs.statSync(full).mtime);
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
  end.writeUInt16LE(central.length / 2, 8);
  end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}
