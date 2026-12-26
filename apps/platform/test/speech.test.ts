/* Speech to text on this computer (DECISIONS.md D193): the models' downloads through everything that can go wrong, and the words. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, test, vi } from 'vitest';
import { sizeOf, SPEECH_MODELS, type SpeechModel } from '../server/speech-models.js';
import { floats } from '../server/speech-sound.js';
import { serve } from './serve.js';

const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
const git = (b: Buffer) => crypto.createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex');
const BIG = crypto.randomBytes(400_000);
const SMALL = Buffer.from('a\nb\n');
const model = (id: string, kind: SpeechModel['kind'] = 'parakeet'): SpeechModel => ({
  ...SPEECH_MODELS[0]!,
  id,
  kind,
  name: id,
  files: [
    { name: 'big.onnx', size: BIG.length, sha256: sha(BIG) },
    { name: 'tokens.txt', size: SMALL.length, git: git(SMALL) },
  ],
});

type Ask = { file: string; range?: string };
const closing: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of closing.splice(0).reverse()) await c();
});

/** The platform with a file server of its own; `answer` may take a request over. */
async function open(answer?: (ask: Ask, n: number, res: http.ServerResponse) => boolean) {
  const asked: Ask[] = [];
  const hub = http.createServer((req, res) => {
    const ask = { file: path.basename(req.url!), range: req.headers.range };
    asked.push(ask);
    if (answer?.(ask, asked.length, res)) return;
    const body = ask.file === 'big.onnx' ? BIG : SMALL;
    const from = Number(/bytes=(\d+)-/.exec(ask.range ?? '')?.[1] ?? 0);
    res.writeHead(from ? 206 : 200).end(body.subarray(from));
  });
  await new Promise<void>((r) => hub.listen(0, '127.0.0.1', r));
  const port = (hub.address() as { port: number }).port;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-speech-'));
  closing.push(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const p = await serve(
    dir,
    {},
    {
      speech: {
        models: [model('one'), model('two', 'whisper')],
        address: (m: SpeechModel, f: { name: string }) => `http://127.0.0.1:${port}/${m.id}/${f.name}`,
        worker: fileURLToPath(new URL('./fake-speech.mjs', import.meta.url)),
        retryMs: [30],
        silentMs: 400,
      },
    },
  );
  closing.push(() => {
    hub.closeAllConnections();
    hub.close();
  }, p.close);
  const state = async () => (await p.api('/speech')).body;
  const hear = (samples: number) =>
    fetch(`${p.base}/speech/hear`, {
      method: 'POST',
      headers: { authorization: `Bearer ${p.token}`, 'content-type': 'application/octet-stream' },
      body: new Uint8Array(samples * 2),
    }).then(async (r) => ({ status: r.status, body: await r.json() }));
  const until = (check: (s: any) => boolean) =>
    vi.waitFor(async () => {
      const s = await state();
      if (!check(s)) throw new Error(JSON.stringify(s.fetching));
      return s;
    }, 8000);
  const at = (name: string) => path.join(p.home.dir, 'speech', name);
  return { ...p, asked, state, hear, until, dir: at };
}
const install = (p: Awaited<ReturnType<typeof open>>, id = 'one') => p.api('/speech/install', { id });
const half = (res: http.ServerResponse, from = 0) => {
  res.writeHead(from ? 206 : 200, { 'content-length': BIG.length - from });
  res.write(BIG.subarray(from, 200_000));
};

test('every published model has its files, sizes and checksums', () => {
  for (const m of SPEECH_MODELS) {
    expect(m.revision).toMatch(/^[0-9a-f]{40}$/);
    for (const f of m.files) expect(f.sha256 ?? f.git).toMatch(f.sha256 ? /^[0-9a-f]{64}$/ : /^[0-9a-f]{40}$/);
    expect(sizeOf(m)).toBeGreaterThan(50e6);
    expect(m.rating.overall).toBeLessThanOrEqual(5);
  }
  // one to take, whatever the app's language
  for (const l of ['fr', 'en', 'ar'] as const) {
    const take = SPEECH_MODELS.filter((m) => m.recommended?.includes(l));
    expect(take).toHaveLength(1);
    expect(take[0]!.knows).toContain(l);
  }
});

test('the sound is read right wherever it lies in a larger buffer', () => {
  const whole = Buffer.from([9, 0, 64, 0, 192, 9, 9]);
  // a view starting at an odd byte, as another process sends it
  expect([...floats(whole.subarray(1, 5))]).toEqual([0.5, -0.5]);
});

test('installs a model, uses it, hears, changes language, removes it', async () => {
  const p = await open();
  expect((await p.hear(10)).body.error).toBe('speech_missing');
  expect((await install(p)).body.fetching.id).toBe('one');
  let s = await p.until((x) => !x.fetching);
  expect([s.model, s.models[0].installed, s.models[1].installed]).toEqual(['one', true, false]);
  expect(await p.hear(1600)).toEqual({ status: 200, body: { text: 'parakeet auto 1600' } });
  expect((await p.api('/speech', { language: 'fr' }, 'PUT')).body.language).toBe('fr');
  expect((await p.hear(20)).body.text).toBe('parakeet fr 20');
  expect((await p.api('/speech', { language: 'xx' }, 'PUT')).status).toBe(400);
  expect((await p.api('/speech', { model: 'two' }, 'PUT')).body.error).toBe('speech_missing');
  // the engine fails, then falls over: told, and the next phrase is heard
  expect((await p.hear(3)).body.error).toBe('speech_failed');
  expect((await p.hear(2)).body.error).toBe('speech_failed');
  expect((await p.hear(20)).body.text).toBe('parakeet fr 20');
  await install(p, 'two');
  s = await p.until((x) => !x.fetching);
  expect(s.model).toBe('two');
  s = (await p.api('/speech/models/two', undefined, 'DELETE')).body;
  expect([s.model, fs.existsSync(p.dir('two'))]).toEqual(['one', false]);
  s = (await p.api('/speech/models/one', undefined, 'DELETE')).body;
  expect(s.model).toBeNull();
});

test('the connection is lost: it waits, then goes on by itself from where it was', async () => {
  let back = false;
  const p = await open((ask, n, res) => {
    if (n === 1) {
      half(res);
      setTimeout(() => res.destroy(), 50);
      return true;
    }
    if (back) return false;
    res.destroy();
    return true;
  });
  await install(p);
  const s = await p.until((x) => x.fetching?.state === 'waiting');
  expect(s.fetching.done).toBe(200_000);
  back = true;
  await p.until((x) => x.model === 'one');
  expect(p.asked.at(-2)).toEqual({ file: 'big.onnx', range: 'bytes=200000-' });
});

test('a connection that goes silent counts as lost', async () => {
  const p = await open((_ask, n, res) => {
    if (n > 1) return false;
    half(res);
    return true;
  });
  await install(p);
  await p.until((x) => x.model === 'one');
  expect(p.asked[1]!.range).toBe('bytes=200000-');
});

test('paused, then resumed; another model waits its turn; cancelled, nothing stays', async () => {
  let slow = true;
  const p = await open((ask, _n, res) => {
    if (!slow || ask.file !== 'big.onnx') return false;
    half(res);
    return true;
  });
  await install(p);
  await p.until((x) => x.fetching?.done === 200_000);
  expect((await install(p, 'two')).body.error).toBe('speech_busy');
  await p.api('/speech/pause', {});
  let s = await p.until((x) => x.fetching?.state === 'paused');
  expect(s.models[0].came).toBe(200_000);
  slow = false;
  await install(p);
  await p.until((x) => x.model === 'one');
  expect(p.asked.find((a) => a.range)?.range).toBe('bytes=200000-');
  slow = true;
  await install(p, 'two');
  await p.until((x) => x.fetching?.done === 200_000);
  s = (await p.api('/speech/cancel', { id: 'two' })).body;
  expect([s.fetching, s.models[1].came, fs.existsSync(p.dir('two.part'))]).toEqual([null, 0, false]);
  expect(s.model).toBe('one');
});

test('left half way by a closed app: offered again, and it goes on', async () => {
  const p = await open();
  fs.mkdirSync(p.dir('one.part'), { recursive: true });
  fs.writeFileSync(path.join(p.dir('one.part'), 'big.onnx'), BIG.subarray(0, 1000));
  const s = await p.state();
  expect([s.fetching, s.models[0].came, s.models[0].installed]).toEqual([null, 1000, false]);
  await install(p);
  await p.until((x) => x.model === 'one');
  expect(p.asked[0]!.range).toBe('bytes=1000-');
});

test('a damaged file is fetched again once, then told; a missing one is told at once', async () => {
  let bad = 1;
  const p = await open((ask, _n, res) => {
    if (ask.file !== 'big.onnx' || bad-- <= 0) return false;
    res.writeHead(200).end(Buffer.alloc(BIG.length));
    return true;
  });
  await install(p);
  await p.until((x) => x.model === 'one');
  bad = 2;
  await install(p, 'two');
  let s = await p.until((x) => x.fetching?.state === 'failed');
  expect(s.fetching.error).toBe('speech_broken');
  await install(p, 'two');
  s = await p.until((x) => !x.fetching);
  expect(s.model).toBe('two');

  const gone = await open((_ask, _n, res) => (res.writeHead(404).end(), true));
  await install(gone);
  expect((await gone.until((x) => x.fetching?.state === 'failed')).fetching.error).toBe('speech_gone');
});

test('a server that starts over, and a full disk', async () => {
  const p = await open((ask, _n, res) => {
    if (!ask.range) return false;
    res.writeHead(200).end(ask.file === 'big.onnx' ? BIG : SMALL);
    return true;
  });
  fs.mkdirSync(p.dir('one.part'), { recursive: true });
  fs.writeFileSync(path.join(p.dir('one.part'), 'big.onnx'), BIG.subarray(0, 1000));
  await install(p);
  await p.until((x) => x.model === 'one');
  const full = vi.spyOn(fs, 'statfsSync').mockReturnValue({ bavail: 1, bsize: 4096 } as fs.StatsFs);
  expect((await install(p, 'two')).body.error).toBe('speech_room');
  full.mockRestore();
});
