/*
 * Media library (lifted from Legacy's server.ts). Uploads are received in a temporary folder,
 * checked (security/uploads.ts), then handed to the storage adapter.
 *
 * With a limit on the whole library (`maxStorage`), the room left is counted under a lock as the files
 * are recorded: uploads sent together can't each take the same room.
 *
 * Listing and uploading are open to every signed-in user (the image pickers of every form need
 * them); changing alt text and deleting
 * need `media`.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { slugify } from '@craeftware/schema';
import { body, fail, need, param, sendError, type Ctx } from '../http.js';
import { checkUploadedFile, extFor, isAllowedMime } from '../security/uploads.js';

export function mediaRoutes(ctx: Ctx): Router {
  const r = Router();
  const { db, audit, storage } = ctx;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-upload-'));

  const upload = multer({
    storage: multer.diskStorage({
      destination: tmp,
      // the extension comes from the (allowed) type, never from the uploaded name
      filename: (_req, file, cb) => {
        const base = slugify(path.basename(file.originalname, path.extname(file.originalname)), 40) || 'file';
        cb(null, `${base}-${crypto.randomBytes(4).toString('hex')}${extFor(file.mimetype)}`);
      },
    }),
    // browsers send file names in UTF-8 (the default, latin1, garbles accents: "Café" → "CafÃ©")
    defParamCharset: 'utf8',
    limits: { fileSize: 250 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => cb(null, isAllowedMime(file.mimetype)),
  });
  const MB = 1024 * 1024;
  const roomLeft = async (q: { query: Ctx['db']['pool']['query'] }) => {
    const { rows } = await q.query('SELECT coalesce(sum(size), 0)::float8 AS size FROM media');
    return ctx.maxStorage! - rows[0].size;
  };
  const full = (left: number): never =>
    fail(413, 'upload_full', { left: Math.max(0, Math.floor(left / MB)), max: Math.floor(ctx.maxStorage! / MB) });
  /** Refused before it is received when it can't fit: the form around the files takes a few KB. */
  const checkRoom = async (req: Request, _res: Response, next: NextFunction) => {
    if (!ctx.maxStorage) return next();
    const left = await roomLeft(db.pool);
    if (left > 0 && Number(req.headers['content-length'] ?? 0) - 64 * 1024 <= left) return next();
    req.resume(); // read and dropped, so that the browser gets the answer
    full(left);
  };
  /** A malformed multipart body (not a multer limit) is the client's fault: 400. */
  const receiveFiles = (req: Request, res: Response, next: NextFunction) =>
    upload.array('files', 30)(req, res, (err: any) => {
      if (!err || err instanceof multer.MulterError) return next(err);
      ctx.log.warn('upload refused:', err?.message ?? err);
      sendError(ctx, req, res, 400, 'upload_invalid');
    });
  const removeTmp = (files: Express.Multer.File[]) => {
    for (const f of files) fs.rm(f.path, { force: true }, () => {});
  };
  const mediaId = (req: Request) => Number(param(req, 'id')) || 0;

  r.get('/media', async (req, res) => {
    const kind = String(req.query.kind ?? '');
    const where =
      kind === 'image'
        ? "WHERE mime LIKE 'image/%'"
        : kind === 'video'
          ? "WHERE mime LIKE 'video/%'"
          : kind === 'file'
            ? "WHERE mime NOT LIKE 'image/%' AND mime NOT LIKE 'video/%'"
            : '';
    res.json(await db.q(`SELECT * FROM media ${where} ORDER BY created_at DESC, id DESC`));
  });

  r.post('/media', checkRoom, receiveFiles, async (req, res) => {
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (!files.length) fail(400, 'upload_none');
    try {
      // the content must really be what the type says: otherwise nothing of this upload is kept
      for (const file of files) {
        const problem = checkUploadedFile(file);
        if (problem) {
          audit(req, req.admin, {
            action: 'media.rejected',
            section: 'media',
            targetLabel: files
              .map((f) => f.originalname)
              .join(', ')
              .slice(0, 140),
            details: { reason: problem },
          });
          fail(400, problem, { name: file.originalname });
        }
      }
      const stored: string[] = [];
      const out = await db
        .tx(async (q) => {
          if (ctx.maxStorage) {
            await q.query("SELECT pg_advisory_xact_lock(hashtext('craeftware media'))");
            const left = await roomLeft(q);
            if (files.reduce((n, f) => n + f.size, 0) > left) full(left);
          }
          const rows = [];
          for (const file of files) {
            const { url } = await storage.put(file.filename, { tmpPath: file.path, contentType: file.mimetype });
            stored.push(file.filename);
            const { rows: added } = await q.query(
              'INSERT INTO media (storage_key, filename, original_name, mime, size, url) VALUES ($1, $1, $2, $3, $4, $5) RETURNING *',
              [file.filename, file.originalname, file.mimetype, file.size, url],
            );
            rows.push(added[0]);
          }
          return rows;
        })
        .catch(async (e) => {
          // nothing of this upload is in the library: nothing of it stays on the disk either
          for (const key of stored) await storage.delete(key).catch(() => {});
          throw e;
        });
      audit(req, req.admin, {
        action: 'media.upload',
        section: 'media',
        targetLabel: files.length === 1 ? files[0]!.originalname : `${files.length} files`,
        details: { files: files.map((f) => f.originalname).slice(0, 30) },
      });
      res.json(out);
    } finally {
      removeTmp(files);
    }
  });

  r.put('/media/:id', need(ctx, 'media'), async (req, res) => {
    const prev = (await db.one<any>('SELECT alt FROM media WHERE id = $1', [mediaId(req)])) ?? fail(404, 'not_found');
    const m = await db.one<any>('UPDATE media SET alt = $1 WHERE id = $2 RETURNING *', [
      String(body(req).alt ?? '').slice(0, 300),
      mediaId(req),
    ]);
    if (prev.alt !== m.alt)
      audit(req, req.admin, {
        action: 'media.update',
        section: 'media',
        targetId: m.id,
        targetLabel: m.original_name || m.filename,
        details: { from: prev.alt, to: m.alt },
      });
    res.json(m);
  });

  r.delete('/media/:id', need(ctx, 'media'), async (req, res) => {
    const m = await db.one<any>('SELECT * FROM media WHERE id = $1', [mediaId(req)]);
    if (m) {
      await db.q('DELETE FROM media WHERE id = $1', [m.id]);
      await storage.delete(m.storage_key).catch((e) => ctx.log.warn('media file not removed:', e?.message ?? e));
      audit(req, req.admin, {
        action: 'media.delete',
        section: 'media',
        targetId: m.id,
        targetLabel: m.original_name || m.filename,
        details: { url: m.url },
      });
    }
    res.json({ ok: true });
  });

  return r;
}
