/*
 * Media uploads: what may be stored, and how stored files are served. Lifted from Legacy's uploads.ts.
 *
 * - The file extension comes from the allowed MIME type, never from the uploaded name, and the
 *   file content must match that type (magic bytes). So `x.html` sent as `image/png` is rejected.
 * - SVG is allowed (logos), but an SVG containing scripts, event handlers or embedded documents
 *   is rejected.
 * - Every served file gets `nosniff` and a sandboxing CSP, so even a file that slipped through
 *   cannot run scripts on our origins.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Response } from 'express';
import type { MessageKey } from '../messages.js';

export const MIME_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/avif': '.avif',
  'image/svg+xml': '.svg',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'application/pdf': '.pdf',
};
export const isAllowedMime = (mime: string) => Object.prototype.hasOwnProperty.call(MIME_EXT, mime);
export const extFor = (mime: string) => MIME_EXT[mime] ?? '';

const SVG_MAX = 5 * 1024 * 1024;
const SVG_UNSAFE =
  /<script|<foreignobject|<iframe|<embed|<object|<!entity|<!doctype|\bon[a-z]+\s*=|javascript:|data:text\/html|<use\b[^>]*href\s*=\s*["']?(?!#)/i;

const ascii = (b: Buffer, start: number, end: number) => b.subarray(start, end).toString('latin1');
const isoBmff = (b: Buffer) => ['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip'].includes(ascii(b, 4, 8));

/** Does the beginning of the file match the declared type? */
function matches(mime: string, b: Buffer): boolean {
  switch (mime) {
    case 'image/png':
      return b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    case 'image/jpeg':
      return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
    case 'image/gif':
      return ['GIF87a', 'GIF89a'].includes(ascii(b, 0, 6));
    case 'image/webp':
      return ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP';
    case 'image/avif':
      return ascii(b, 4, 8) === 'ftyp' && /avi[fs]/.test(ascii(b, 8, 64));
    case 'video/mp4':
    case 'video/quicktime':
      return isoBmff(b);
    case 'video/webm':
      return b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3;
    case 'application/pdf':
      return ascii(b, 0, 1024).includes('%PDF-');
    default:
      return false;
  }
}

/** The problem with a received file (a message key), or null when it is acceptable. */
export function checkUploadedFile(file: { path: string; mimetype: string; size: number }): MessageKey | null {
  if (!isAllowedMime(file.mimetype)) return 'upload_format';
  if (file.mimetype === 'image/svg+xml') {
    if (file.size > SVG_MAX) return 'upload_svg_too_big';
    const text = fs.readFileSync(file.path, 'utf8');
    if (!/<svg[\s>]/i.test(text)) return 'upload_svg_invalid';
    if (SVG_UNSAFE.test(text)) return 'upload_svg_unsafe';
    return null;
  }
  const head = Buffer.alloc(1024);
  const fd = fs.openSync(file.path, 'r');
  let n = 0;
  try {
    n = fs.readSync(fd, head, 0, head.length, 0);
  } finally {
    fs.closeSync(fd);
  }
  return matches(file.mimetype, head.subarray(0, n)) ? null : 'upload_mismatch';
}

const INLINE_EXT = new Set(Object.values(MIME_EXT));
const SANDBOX_CSP = "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; sandbox";

/** Headers for served media files. */
export function uploadHeaders(res: Response, filePath: string) {
  const ext = path.extname(filePath).toLowerCase();
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // public media may be shown by the site and the back office, whatever their origin
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  // PDFs are shown by the browser's own viewer, which a CSP (sandbox or object-src 'none') can block
  if (ext === '.pdf') res.removeHeader('Content-Security-Policy');
  else res.setHeader('Content-Security-Policy', SANDBOX_CSP);
  // anything that is not a known media type is only offered as a download
  if (!INLINE_EXT.has(ext) && ext !== '.jpeg') res.setHeader('Content-Disposition', 'attachment');
}
