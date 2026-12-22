/* Room for the media: the limit holds for uploads sent together, and leaves nothing behind. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { configFromEnv } from '../src/index.js';
import { startApi } from './helpers.js';

const MB = 1024 * 1024;
const png = (size: number) =>
  Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'), crypto.randomBytes(size - 16)]);

let env: Awaited<ReturnType<typeof startApi>>;
let token: string;
beforeAll(async () => {
  env = await startApi({ options: { maxStorage: 3 * MB } });
  token = await env.login();
});
afterAll(() => env.close());

const upload = (...sizes: number[]) => {
  const form = new FormData();
  sizes.forEach((n, i) => form.append('files', new Blob([png(n)], { type: 'image/png' }), `p${i}.png`));
  return fetch(`${env.base}/api/admin/media`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'accept-language': 'fr' },
    body: form,
  });
};
const kept = () => fs.readdirSync(env.uploads).length;
const library = async () => (await env.req('GET', '/api/admin/media', { token })).body as { id: number }[];

describe('room for the media', () => {
  it('holds under uploads sent at the same time', async () => {
    const r = await Promise.all(Array.from({ length: 8 }, () => upload(0.9 * MB)));
    expect(r.filter((x) => x.status === 200)).toHaveLength(3);
    expect(r.filter((x) => x.status === 413)).toHaveLength(5);
    expect(await library()).toHaveLength(3);
    expect(kept()).toBe(3);
  });

  it('says how much is left, and keeps none of an upload that doesn’t fit', async () => {
    const r = await upload(0.1 * MB, 0.25 * MB);
    expect(r.status).toBe(413);
    expect((await r.json()).error).toContain('0 Mo libres sur 3 Mo');
    expect(kept()).toBe(3);
    expect((await env.req('GET', '/api/admin/stats', { token })).body.media.max).toBe(3 * MB);
  });

  it('refuses a file that can’t fit before receiving it', async () => {
    const status = await new Promise((done, failed) => {
      const q = http.request(
        `${env.base}/api/admin/media`,
        {
          method: 'POST',
          headers: {
            authorization: `Bearer ${token}`,
            'content-type': 'multipart/form-data; boundary=x',
            'content-length': 200 * MB,
          },
        },
        (res) => {
          done(res.statusCode);
          q.destroy();
        },
      );
      q.on('error', failed);
      q.write('--x\r\n');
    });
    expect(status).toBe(413);
  });

  it('gives the room back when a file is deleted', async () => {
    await env.req('DELETE', `/api/admin/media/${(await library())[0]!.id}`, { token });
    expect((await upload(0.9 * MB)).status).toBe(200);
  });

  it('has no limit unless the server sets one', () => {
    expect(configFromEnv({}).maxStorage).toBeUndefined();
    expect(configFromEnv({ UPLOAD_MAX_TOTAL_MB: '0' }).maxStorage).toBeUndefined();
    expect(configFromEnv({ UPLOAD_MAX_TOTAL_MB: '500' }).maxStorage).toBe(500 * MB);
  });
});
