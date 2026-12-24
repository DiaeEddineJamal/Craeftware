/* What an AI has Sinopis do for it (D184): how a project is started, and the pull, on real repositories. */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { guessDev, pullLatest } from './project-tools.js';
import { createRunner, freePort, printed } from './runner.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-tools-'));
const runner = createRunner(path.join(dir, 'home'));
afterAll(async () => {
  await runner.closeAll();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});
vi.setConfig({ testTimeout: 60_000 });
const put = (root: string, files: Record<string, string>) => {
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), text);
  }
};

describe('how a project is started', () => {
  const guess = (files: Record<string, string>) => {
    const root = fs.mkdtempSync(path.join(dir, 'g-'));
    put(root, files);
    return guessDev(root);
  };
  it('reads its script, its package manager, and whether its packages are there', () => {
    const pkg = (scripts: object, more: object = { dependencies: { a: '1' } }) => JSON.stringify({ scripts, ...more });
    expect(guess({ 'package.json': pkg({ dev: 'vite', start: 'x' }), 'package-lock.json': '{}' })).toEqual({
      command: 'npm run dev',
      install: 'npm ci',
    });
    expect(
      guess({ 'package.json': pkg({ start: 'x' }), 'pnpm-lock.yaml': '', 'node_modules/.modules.yaml': '' }),
    ).toEqual({
      command: 'pnpm run start',
    });
    expect(guess({ 'package.json': pkg({ dev: 'x' }, {}) })).toEqual({ command: 'npm run dev' });
    expect(guess({ 'package.json': pkg({ build: 'x' }) })).toBeNull();
    expect(guess({ 'package.json': 'not json' })).toBeNull();
    expect(guess({ 'index.html': '' })).toBeNull();
  });

  it('finds the address a server prints, its local one first', () => {
    expect(
      printed([
        'API on http://localhost:3001',
        '  \x1b[32m➜\x1b[39m  \x1b[1mLocal\x1b[22m:   http://localhost:5174/app/',
        '  ➜  Network: http://192.168.1.4:5174/app/',
        'Listening on http://0.0.0.0:3001.',
      ]),
    ).toEqual([
      { url: 'http://localhost:5174/app/', local: true },
      { url: 'http://localhost:3001/', local: false },
    ]);
    // no address: the port it says, never one it says is taken, nor a debugger's
    expect(
      printed([
        'Port 5173 is in use, trying another one...',
        'Debugger listening on ws://127.0.0.1:9229/x',
        'Server listening on port 4100',
      ]),
    ).toEqual([{ url: 'http://localhost:4100/', local: false }]);
  });

  it('installs again when a pull brought other packages, or the last install did not end', () => {
    const files = {
      'package.json': JSON.stringify({ scripts: { dev: 'x' }, dependencies: { a: '1' } }),
      'package-lock.json': '{}',
      'node_modules/a/index.js': '',
    };
    const root = fs.mkdtempSync(path.join(dir, 'g-'));
    put(root, files);
    expect(guessDev(root)?.install).toBe('npm ci');
    put(root, { 'node_modules/.package-lock.json': '{}' });
    expect(guessDev(root)?.install).toBeUndefined();
    const later = new Date(Date.now() + 60_000);
    fs.utimesSync(path.join(root, 'package-lock.json'), later, later);
    expect(guessDev(root)?.install).toBe('npm install --no-save');
  });

  const site = (port: number, said: string, type = 'text/html') =>
    `require('http').createServer((q, s) => { s.setHeader('content-type', '${type}'); s.end('${port}'); }).listen(${port}, () => console.log('${said}'));\n`;
  it('takes the site, not the API started with it', async () => {
    const root = fs.mkdtempSync(path.join(dir, 'app-'));
    const [api, web] = [await freePort(), await freePort()];
    put(root, {
      'dev.js': `${site(api, `API on http://localhost:${api}`, 'application/json')}setTimeout(() => { ${site(web, `Local: http://localhost:${web}/`)} }, 2000)`,
    });
    await runner.startDev('d', root, 'node dev.js', null);
    expect(runner.status('d', 'app').port).toBe(web);
    runner.stop('d');
  });

  it('never takes another project’s server for its own, though it has the address', async () => {
    const [first, second] = ['one', 'two'].map(() => fs.mkdtempSync(path.join(dir, 'app-')));
    const [a, b] = [await freePort(), await freePort()];
    put(first!, { 'dev.js': site(a, `Local: http://localhost:${a}/`) });
    put(second!, { 'dev.js': site(b, `Local: http://localhost:${b}/`) });
    await runner.startDev('e', first!, 'node dev.js', null);
    await runner.startDev('f', second!, 'node dev.js', `http://localhost:${a}/`);
    expect(runner.status('f', 'app')).toMatchObject({ state: 'running', port: b });
    runner.stop('e');
    runner.stop('f');
  });

  it('installs, starts and follows the port the server took; says so when it ends', async () => {
    const root = fs.mkdtempSync(path.join(dir, 'app-'));
    const port = await freePort();
    put(root, {
      'install.js': `require('fs').writeFileSync('installed', '')`,
      'dev.js': `if (!require('fs').existsSync('installed')) process.exit(3);
        require('http').createServer((q, s) => s.end('hi')).listen(${port}, () => console.log('Local: http://localhost:${port}/x'))`,
    });
    await runner.startDev('a', root, 'node dev.js', null, process.env, 'node install.js');
    expect(runner.status('a', 'app')).toMatchObject({ state: 'running', port, url: `http://localhost:${port}/x` });
    runner.stop('a');
    await runner.startDev('b', root, 'node dev.js', null, process.env, 'node -e "process.exit(4)"');
    expect(runner.status('b', 'app')).toMatchObject({ state: 'failed', error: 'dev_exited', url: null });
    expect(runner.status('b', 'app').log.join('\n')).not.toContain('$ node dev.js');
  });

  it('follows a server that took another port than the one set', async () => {
    const root = fs.mkdtempSync(path.join(dir, 'app-'));
    const [set, took] = [await freePort(), await freePort()];
    put(root, {
      'dev.js': `require('http').createServer((q, s) => s.end('hi')).listen(${took}, () => console.log('http://localhost:${took}'))`,
    });
    await runner.startDev('c', root, 'node dev.js', `http://localhost:${set}/`);
    expect(runner.status('c', 'app')).toMatchObject({ state: 'running', port: took });
    runner.stop('c');
  });
});

describe('the pull', () => {
  const gh = { reader: async () => null, address: () => '' };
  let root: string;
  let other: string;
  const at = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const commit = (cwd: string, files: Record<string, string>, message: string) => {
    put(cwd, files);
    at(cwd, 'add', '-A');
    at(cwd, '-c', 'user.name=T', '-c', 'user.email=t@example.test', 'commit', '-qm', message);
  };
  beforeEach(() => {
    const base = fs.mkdtempSync(path.join(dir, 'pull-'));
    const hub = path.join(base, 'hub.git');
    [root, other] = [path.join(base, 'mine'), path.join(base, 'other')];
    at(base, 'init', '--quiet', '--bare', '-b', 'main', hub);
    at(base, 'clone', '--quiet', hub, other);
    at(other, 'checkout', '-qB', 'main');
    commit(other, { 'a.txt': 'a\n', 'b.txt': 'b\n' }, 'first');
    at(other, 'push', '-q', 'origin', 'main');
    at(base, 'clone', '--quiet', hub, root);
  });

  it('brings what is new, keeping what the person has not committed', async () => {
    expect(await pullLatest(gh, root)).toMatchObject({ ok: true, said: expect.stringContaining('already has') });
    commit(other, { 'a.txt': 'a2\n', 'package.json': '{}' }, 'second');
    at(other, 'push', '-q', 'origin', 'main');
    put(root, { 'b.txt': 'mine\n' });
    const r = await pullLatest(gh, root);
    expect(r.ok).toBe(true);
    expect(r.said).toMatch(
      /Pulled 1 commits into main from origin\/main: 2 files changed.*\n\w+ second\nIts packages changed/,
    );
    expect(at(root, 'log', '-1', '--format=%s')).toBe('second');
    expect(fs.readFileSync(path.join(root, 'b.txt'), 'utf8')).toBe('mine\n');
  });

  it('touches nothing when it cannot: a change in the way, branches apart, no remote, no such branch', async () => {
    commit(other, { 'a.txt': 'a2\n' }, 'second');
    at(other, 'push', '-q', 'origin', 'main');
    put(root, { 'a.txt': 'mine\n' });
    const blocked = await pullLatest(gh, root);
    expect(blocked).toMatchObject({ ok: false, said: expect.stringContaining('a.txt') });
    expect(fs.readFileSync(path.join(root, 'a.txt'), 'utf8')).toBe('mine\n');
    // even for someone whose git would put it aside, and back with marks in it
    at(root, 'config', 'merge.autoStash', 'true');
    expect(await pullLatest(gh, root)).toMatchObject({ ok: false });
    expect(fs.readFileSync(path.join(root, 'a.txt'), 'utf8')).toBe('mine\n');
    expect(at(root, 'stash', 'list')).toBe('');
    // stopped while it was fetching
    fs.writeFileSync(path.join(root, 'a.txt'), at(root, 'show', 'HEAD:a.txt') + '\n');
    expect((await pullLatest(gh, root, AbortSignal.abort())).said).toContain('Stopped');
    put(root, { 'a.txt': 'mine\n' });
    commit(root, {}, 'mine');
    const head = at(root, 'rev-parse', 'HEAD');
    expect(await pullLatest(gh, root)).toMatchObject({ ok: false, said: expect.stringContaining('separate ways') });
    expect(at(root, 'rev-parse', 'HEAD')).toBe(head);
    at(root, 'checkout', '-qb', 'alone');
    expect((await pullLatest(gh, root)).said).toBe('origin has no branch alone.');
    at(root, 'checkout', '-q', '--detach');
    expect((await pullLatest(gh, root)).said).toContain('not on a branch');
    at(root, 'checkout', '-q', 'main');
    at(root, 'remote', 'remove', 'origin');
    expect((await pullLatest(gh, root)).said).toContain('no remote');
  });
});
