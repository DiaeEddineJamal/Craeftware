/*
 * Where uploaded media live. Legacy wrote to the server's own disk; here storage is an adapter
 * (BRIEF §3, Media library). Local disk ships now; S3 / R2 comes when a client deploys with it.
 *
 * TODO(craeftware): S3 / R2 adapter (S3-compatible API covers both).
 */
import fs from 'node:fs';
import path from 'node:path';
import express, { type RequestHandler, type Response } from 'express';
import { uploadHeaders } from './security/uploads.js';

export type StorageAdapter = {
  /** Store a file already checked and written to a temporary path; returns its public URL. */
  put(key: string, file: { tmpPath: string; contentType: string }): Promise<{ url: string }>;
  /** Remove a stored file. Missing files are not an error. */
  delete(key: string): Promise<void>;
  /** For adapters that serve their own files: the path to mount and the handler. */
  serve?: { mountPath: string; handler: RequestHandler };
};

/** Files on the local disk, served by the API at `/uploads` with safe headers. */
export function localDiskStorage(opts: { dir?: string; publicPath?: string } = {}): StorageAdapter {
  const dir = path.resolve(opts.dir ?? 'uploads');
  const publicPath = (opts.publicPath ?? '/uploads').replace(/\/+$/, '');
  fs.mkdirSync(dir, { recursive: true });
  const fileOf = (key: string) => path.join(dir, path.basename(key));
  return {
    async put(key, file) {
      await fs.promises.copyFile(file.tmpPath, fileOf(key));
      return { url: `${publicPath}/${path.basename(key)}` };
    },
    async delete(key) {
      await fs.promises.rm(fileOf(key), { force: true });
    },
    serve: {
      mountPath: publicPath,
      handler: express.static(dir, {
        maxAge: '7d',
        fallthrough: true,
        setHeaders: (res: Response, filePath: string) => uploadHeaders(res, filePath),
      }),
    },
  };
}
