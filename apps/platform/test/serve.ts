/** Serves a platform on its own home folder with the fake CLIs, for the tests of a conversation's routes. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { createPlatform } from '../server/app.js';
import type { GithubOptions } from '../server/github.js';
import { createHome } from '../server/home.js';
import type { WatchTimes } from '../server/pull-watch.js';
import type { SpeechOptions } from '../server/speech.js';
// @ts-expect-error: a plain .mjs helper, shared with the e2e platform
import { fakeAiEnv } from './fake-cli/bin.mjs';

const TOKEN = crypto.randomBytes(16).toString('hex');

export async function serve(
  dir: string,
  env: NodeJS.ProcessEnv = {},
  options: {
    home?: string;
    limitMargin?: number;
    gh?: GithubOptions;
    watchTimes?: Partial<WatchTimes>;
    speech?: SpeechOptions;
  } = {},
) {
  const { home: homeDir = fs.mkdtempSync(path.join(dir, 'home-')), ...rest } = options;
  const home = createHome(homeDir);
  const fake = fakeAiEnv();
  const app = createPlatform({ home, token: TOKEN, aiEnv: { ...fake.env, ...env }, ...rest });
  const server: Server = app.listen(0, '127.0.0.1');
  // the tests share the server's thread: its long git calls must not end a connection about to be used again
  server.keepAliveTimeout = 120_000;
  await new Promise((r) => server.once('listening', r));
  const base = `http://localhost:${(server.address() as AddressInfo).port}/api`;
  const api = async (p: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') => {
    const r = await fetch(base + p, {
      method,
      headers: { authorization: `Bearer ${TOKEN}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, body: (await r.json().catch(() => null)) as any };
  };
  /** A conversation of a project: its routes, and a request followed to its end. */
  const conversation = async (pid: string) => {
    const cid = (await api(`/projects/${pid}/conversations`, {})).body.id as string;
    const at = (route = '') => `/projects/${pid}/conversations/${cid}${route}`;
    return {
      cid,
      at,
      read: async () => (await api(at())).body,
      start: async (prompt: string, more: object = {}) => api(at('/turns'), { cli: 'claude', prompt, ...more }),
      ask: async (prompt: string, more: object = {}) => {
        const r = await api(at('/turns'), { cli: 'claude', prompt, ...more });
        if (r.status !== 200) throw new Error(JSON.stringify(r.body));
        return app.jobs.wait(r.body.job);
      },
    };
  };
  const scratch = async (folder: string, name = 'App') =>
    (await api('/projects/scratch', { name, path: folder })).body.id as string;
  const close = async () => {
    app.terminals.closeAll?.();
    app.watcher.closeAll();
    app.ai.closeAll();
    app.speech.closeAll();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  };
  return { app, home, bin: fake.bin as string, api, base, token: TOKEN, conversation, scratch, close };
}
