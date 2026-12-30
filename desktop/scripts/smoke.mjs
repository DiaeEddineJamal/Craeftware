/*
 * The installed app, tested as people get it (DECISIONS.md D111, D113): the real installer, installed
 * silently into a temporary folder, then
 *   1. the files an install must hold (the shell, Node.js, the platform, the engine packages);
 *   2. the app itself: craeftware.exe starts its server, which answers, starts it again when it dies, keeps a
 *      log, and closing it stops the server;
 *   3. the installed Node.js running the installed platform, through real work: the session, the
 *      tools check, the screens, a new project (packed engine, npm install, build), running it on the
 *      platform's own PostgreSQL until its back office answers, stopping it, and /api/quit;
 *   4. the uninstaller.
 * Everything happens in the temporary folder (its own home folder); nothing of yours is touched.
 *
 *   node desktop/scripts/smoke.mjs [installer.exe]   default: the newest in src-tauri/target/release/bundle/nsis
 */
import { execFileSync, execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'win32') {
  console.log('The installer smoke test runs on Windows.');
  process.exit(0);
}
const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bundle = path.join(desktop, 'src-tauri', 'target', 'release', 'bundle', 'nsis');
const installer =
  process.argv[2] ??
  fs
    .readdirSync(bundle)
    .filter((f) => f.endsWith('-setup.exe'))
    .map((f) => path.join(bundle, f))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
if (!installer || !fs.existsSync(installer)) throw new Error('No installer: run npm run desktop:build first.');

// its whole name, as Windows gives it for a running program: the temporary folder's can be a short one (RUNNER~1)
const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-smoke-')));
const dir = path.join(tmp, 'app');
const home = path.join(tmp, 'home');
fs.mkdirSync(home);
// settings kept from the app before: a new installation shows its onboarding all the same, with today's folder (D219)
fs.mkdirSync(path.join(home, '.craeftware'));
fs.writeFileSync(
  path.join(home, '.craeftware', 'platform.json'),
  JSON.stringify({ projectsDir: path.join(home, 'FrescoKit', 'clients'), projects: [], setupDone: '2026-12-26' }),
);
const env = { ...process.env, USERPROFILE: home, HOME: home, CRAEFTWARE_HOME: path.join(home, '.craeftware') };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let step = 0;
const ok = (text) => console.log(`  ok ${++step}  ${text}`);
const expect = (cond, text) => {
  if (!cond) throw new Error(text);
};
async function until(what, fn, ms = 60_000) {
  const end = Date.now() + ms;
  for (;;) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) {
      if (e?.fatal) throw e; // a failure, not a wait
    }
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await sleep(500);
  }
}
const freePort = () =>
  new Promise((resolve) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
const listening = (port) =>
  new Promise((resolve) => {
    const c = net.connect(port, '127.0.0.1');
    c.once('connect', () => (c.destroy(), resolve(true)));
    c.once('error', () => resolve(false));
  });

console.log(`Installer: ${installer}\nInto:      ${dir}`);
// PostgreSQL refuses to run with administrator rights: say when this test runs elevated
let elevated = false;
try {
  execFileSync('net', ['session'], { stdio: 'ignore' });
  elevated = true;
} catch {
  /* a normal user */
}
console.log(`Rights:    ${elevated ? 'administrator (elevated)' : 'normal user'}`);
try {
  // 1. install, silently, for this user
  execFileSync(installer, ['/S', `/D=${dir}`], { stdio: 'inherit' });
  await until('the installer to finish', () => fs.existsSync(path.join(dir, 'uninstall.exe')), 120_000);
  for (const f of [
    'craeftware.exe',
    'node.exe',
    'runtime/apps/platform/dist/server/main.js',
    'runtime/apps/platform/dist/ui/index.html',
    'runtime/packages/cli/dist/index.js',
    'runtime/packages/admin/dist/index.html',
    'runtime/node_modules/@craeftware/cli/index.js',
    'runtime/node_modules/@craeftware/api/index.js',
    'runtime/node_modules/@craeftware/schema/index.js',
    'runtime/node_modules/@craeftware/admin/index.js',
    'runtime/examples/starter/src/site.ts',
  ])
    expect(fs.existsSync(path.join(dir, f)), `missing after install: ${f}`);
  ok('installed: the shell, Node.js, the platform and the engine packages are there');
  const mark = () => fs.statSync(path.join(dir, 'installed.txt')).mtimeMs;
  const marked = mark();
  execFileSync(installer, ['/S', '/UPDATE', `/D=${dir}`], { stdio: 'inherit' });
  expect(mark() === marked, 'an update counts as a new installation');
  execFileSync(installer, ['/S', `/D=${dir}`], { stdio: 'inherit' });
  expect(mark() !== marked, 'an installation made by hand does not count as a new one');
  ok('an update leaves the mark of the installation alone, and installing by hand makes a new one');

  // 2. the app as people open it
  if (await listening(4472))
    console.log('  (port 4472 is busy: the app takes another; step 2 checks its process only)');
  const app = spawn(path.join(dir, 'craeftware.exe'), [], { env, detached: false, stdio: 'ignore' });
  // the process and the port of the server this app started, once it listens
  const appServer = () => {
    const out = execFileSync('powershell', [
      '-NoProfile',
      '-Command',
      `Get-CimInstance Win32_Process -Filter "ParentProcessId=${app.pid} AND Name='node.exe'" | ForEach-Object { $id = $_.ProcessId; Get-NetTCPConnection -OwningProcess $id -State Listen -ErrorAction SilentlyContinue | ForEach-Object { "$id $($_.LocalPort)" } }`,
    ])
      .toString()
      .trim();
    const [pid, port] = out.split(/\s+/).map(Number);
    return port ? { pid, port } : null;
  };
  const first = await until('the app to start its server', appServer);
  const appPort = first.port;
  const page = await fetch(`http://localhost:${appPort}/`);
  expect(page.ok && (await page.text()).includes('<div id="app">'), 'the app’s server does not serve the screens');
  expect((await fetch(`http://localhost:${appPort}/api/session`)).status === 401, 'the session must need the token');
  ok(`the app starts its server (port ${appPort}) and serves the platform`);
  // the server dies (D205): the app starts another by itself, on the same port
  process.kill(first.pid);
  await until('the app to start its server again', () => {
    const now = appServer();
    return now && now.pid !== first.pid && now.port === appPort;
  });
  // asked again when it fails: fetch may first use the line it kept to the server that died
  await until(
    'the server started again to serve the screens',
    async () => (await fetch(`http://localhost:${appPort}/`)).ok,
  );
  const log = await until('the log to tell of both starts', () => {
    const text = fs.readFileSync(path.join(env.CRAEFTWARE_HOME, 'logs', 'server.log'), 'utf8');
    return text.split(`ready on port ${appPort}`).length === 3 && text;
  });
  expect(!/token=(?!\*\*\*)/.test(log), 'the log holds a token');
  ok('a server that dies is started again, and the log says so, without the token');
  execFileSync('taskkill', ['/PID', String(app.pid)], { stdio: 'ignore' }); // a normal close, as the window's ×
  await until('the app to stop its server', async () => !(await listening(appPort)), 30_000);
  ok('closing the app stops its server');

  // 3. the installed platform, through real work
  const port = await freePort();
  const server = spawn(path.join(dir, 'node.exe'), [path.join(dir, 'runtime/apps/platform/dist/server/main.js')], {
    cwd: path.join(dir, 'runtime'),
    env: { ...env, PLATFORM_PORT: String(port), CRAEFTWARE_DESKTOP: '1', FORCE_COLOR: '0' },
  });
  let output = '';
  server.stdout.on('data', (d) => (output += d));
  server.stderr.on('data', (d) => (output += d));
  const exited = new Promise((r) => server.on('exit', r));
  const token = await until('the platform’s address', () => output.match(/\?token=([\w-]+)/)?.[1], 30_000).catch(() => {
    throw new Error(`the platform did not start:\n${output}`);
  });
  const base = `http://localhost:${port}/api`;
  const api = async (p, init = {}) => {
    const r = await fetch(base + p, {
      ...init,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...init.headers },
    });
    const body = await r.json().catch(() => null);
    if (!r.ok) throw new Error(`${init.method ?? 'GET'} ${p}: ${r.status} ${JSON.stringify(body)}`);
    return body;
  };
  const session = await api('/session');
  expect(session.desktop === true, 'the server does not know it is the app’s');
  // a fresh install opens on the first-launch onboarding (D114)
  expect(session.setup === false, 'a fresh install does not open on the onboarding');
  expect(session.projectsDir === path.join(home, 'Craeftware', 'clients'), `it suggests ${session.projectsDir}`);
  await api('/setup', { method: 'POST' });
  expect((await api('/session')).setup === true, 'the onboarding comes back once finished');
  const tools = await api('/system');
  expect(tools.find((t) => t.name === 'node')?.ok, 'Node.js 22+ not found on this computer');
  expect(Array.isArray(await api('/library')), 'the module library does not answer');
  expect(typeof (await api('/system/installer')).winget === 'boolean', 'the installer check does not answer');
  ok('the session (onboarding due), the tools and installer checks and the module library answer');

  const created = await api('/projects/new', {
    method: 'POST',
    body: JSON.stringify({
      site: {
        name: 'Smoke Motors',
        locales: ['fr', 'en', 'ar'],
        defaultLocale: 'fr',
        modules: ['news', 'contact'],
        brand: { primary: '#b4532a' },
        privacy: { address: '1 rue Test, Casablanca', email: 'privacy@smoke.test' },
      },
      backend: 'express',
      frontend: 'by-hand',
    }),
  });
  const events = await (
    await fetch(`${base}/jobs/${created.job}/events`, { headers: { authorization: `Bearer ${token}` } })
  ).text();
  const end = events
    .split('\n')
    .filter((l) => l.startsWith('data: '))
    .map((l) => JSON.parse(l.slice(6)))
    .find((e) => e.type !== 'line');
  expect(end?.type === 'done', `creating the project failed: ${JSON.stringify(end)}\n${events.slice(-2000)}`);
  const project = end.result;
  expect(
    fs.existsSync(path.join(project.path, 'core')) && fs.existsSync(path.join(project.path, 'node_modules')),
    'the project has no core or dependencies',
  );
  ok('a new project is created from the installed engine, with its dependencies');

  execSync('npm run build', { cwd: project.path, env, stdio: 'pipe' });
  ok('the new project builds');

  await api(`/projects/${project.id}/run`, { method: 'POST' });
  const running = await until(
    'the project to run on the platform’s PostgreSQL',
    async () => {
      const s = await api(`/projects/${project.id}/run`);
      if (s.state === 'failed')
        throw Object.assign(new Error(`the run failed: ${s.error}\n${s.log.slice(-20).join('\n')}`), { fatal: true });
      return s.state === 'running' && s.url ? s : null;
    },
    240_000,
  ).catch(async (e) => {
    const s = await api(`/projects/${project.id}/run`).catch(() => null);
    throw new Error(`${e.message}\n${s ? s.log.slice(-30).join('\n') : ''}`);
  });
  const health = await fetch(`${running.url}/api/health`);
  expect(health.ok, `the running project’s health answers ${health.status}`);
  const admin = await fetch(`${running.url}/admin/`);
  expect(admin.ok, `the running project’s back office answers ${admin.status}`);
  ok(`the project runs (${running.url}): its API and back office answer`);
  await api(`/projects/${project.id}/run/stop`, { method: 'POST' });
  await until(
    'the project to stop',
    async () => (await api(`/projects/${project.id}/run`)).state === 'stopped',
    60_000,
  );
  ok('the project stops');

  await api('/quit', { method: 'POST' });
  const code = await Promise.race([exited, sleep(30_000).then(() => 'still running')]);
  expect(code === 0, `the platform did not quit (${code})`);
  ok('the platform quits');

  // 4. uninstall
  execFileSync(path.join(dir, 'uninstall.exe'), ['/S'], { stdio: 'inherit' });
  await until('the uninstaller to finish', () => !fs.existsSync(path.join(dir, 'craeftware.exe')), 120_000);
  ok('the uninstaller removes the app');
  console.log(`\nThe installed app works: ${step} checks passed.`);
} catch (e) {
  // told here: cleaning up can fail too, and would hide it
  console.error(e);
  process.exitCode = 1;
  try {
    const log = fs.readFileSync(path.join(env.CRAEFTWARE_HOME, 'logs', 'server.log'), 'utf8');
    console.error(`server.log:\n${log.split('\n').slice(-60).join('\n')}`);
    console.error(
      execFileSync('powershell', [
        '-NoProfile',
        '-Command',
        `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '${tmp}*' } | ForEach-Object { "$($_.ProcessId) of $($_.ParentProcessId) $($_.Name) ports $((Get-NetTCPConnection -OwningProcess $_.ProcessId -State Listen -ErrorAction SilentlyContinue).LocalPort)" }`,
      ]).toString(),
    );
  } catch (e) {
    console.error(`no more to tell: ${e.message}`);
  }
} finally {
  // the run's PostgreSQL and the app, if a step failed half-way
  try {
    execFileSync('powershell', [
      '-NoProfile',
      '-Command',
      `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '${tmp}*' -or $_.CommandLine -like '*${tmp}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`,
    ]);
  } catch {
    /* nothing left */
  }
  await sleep(1000);
  try {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  } catch (e) {
    console.error(`left behind: ${tmp} (${e.message})`);
  }
}
