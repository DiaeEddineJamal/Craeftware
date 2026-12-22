/*
 * Looks for the page crash seen on 2026-12-22 (Edge, "Page crashed" between Apply and Commit): repeats write a
 * request, note a diff line, send, apply, commit, all in one long-lived page with a Playwright trace on, and
 * prints per round whether it crashed (with its code), free memory, and the page's heap, nodes and listeners.
 *
 *   npm run build
 *   E2E_PLATFORM_STATE=<state> E2E_PLATFORM_PORT=4412 node e2e/platform-serve.mjs
 *   node e2e/tools/crash-scenario.mjs <this checkout> 4412 <state> msedge|chrome|<path of a browser> <rounds> [light|dark]
 *
 * <state> is an empty folder of its own, as an absolute path: the server empties it when it starts. It uses the
 * fake AI programs, so no account and no tokens. A round that ends with a time limit says nothing about the crash.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
const [, , clone, port, state, which, times, theme = 'light'] = process.argv;
const req = createRequire(clone + '/package.json');
const { chromium } = req('@playwright/test');
const Axe = req('@axe-core/playwright').default;
const token = fs.readFileSync(state + '/token', 'utf8');
const base = 'http://localhost:' + port;
const label = path.basename(clone) + '/' + path.basename(which).replace('.exe', '') + '/' + theme;
const api = async (p, b, m = b ? 'POST' : 'GET') =>
  (
    await fetch(base + '/api' + p, {
      method: m,
      headers: {
        authorization: 'Bearer ' + token,
        connection: 'close',
        ...(b ? { 'content-type': 'application/json' } : {}),
      },
      body: b ? JSON.stringify(b) : undefined,
    })
  ).json();
const now = () => new Date().toTimeString().slice(0, 8);
const o = /[\\/]/.test(which) ? { executablePath: which } : { channel: which };
const dumps = `${state}/dumps`;
fs.mkdirSync(dumps, { recursive: true });
const b = await chromium.launch({
  ...o,
  ignoreDefaultArgs: ['--disable-breakpad'],
  args: ['--enable-crash-reporter', '--crash-dumps-dir=' + dumps.replace(/\//g, '\\')],
});
let seen = [];
let crash = null,
  step = 'open',
  poll = true,
  end;
const top = await b.newBrowserCDPSession();
await top.send('Target.setDiscoverTargets', { discover: true });
top.on('Target.targetCrashed', (e) => {
  crash = { ...e, step, at: now(), freeMB: Math.round(os.freemem() / 1e6) };
});
const ctx = await b.newContext({ locale: 'fr-FR', viewport: { width: 1280, height: 720 } });
await ctx.addInitScript((th) => {
  localStorage.setItem('fk-platform-locale', 'fr');
  localStorage.setItem('fk-platform-theme', th);
}, theme);
await ctx.tracing.start({ screenshots: true, snapshots: true, sources: true });
const page = await ctx.newPage();
page.setDefaultTimeout(150000);
page.on('crash', () => {
  crash ??= { status: 'page crash', step, at: now(), freeMB: Math.round(os.freemem() / 1e6) };
});
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
const cdp = await ctx.newCDPSession(page);
await cdp.send('Performance.enable');
void (async () => {
  while (poll && !crash) {
    try {
      const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
      seen.push([
        step,
        Math.round(m.JSHeapUsedSize / 1e6),
        m.Nodes,
        m.JSEventListeners,
        m.LayoutCount,
        m.RecalcStyleCount,
        +m.TaskDuration.toFixed(1),
      ]);
    } catch {
      break;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
})();
const axe = async () => {
  await new Axe({ page }).analyze();
};
for (let n = 1; n <= Number(times); n++) {
  const root = `${state}/r-${Date.now()}`;
  fs.mkdirSync(root);
  const git = (...a) => execFileSync('git', a, { cwd: root });
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'E2E');
  git('config', 'user.email', 'e2e@example.com');
  fs.writeFileSync(root + '/a.txt', 'a\n');
  git('add', '-A');
  git('commit', '-qm', 'start');
  const { id } = await api('/projects/scratch', { name: 'R' + Date.now(), path: root });
  end = 'ok';
  try {
    await page.goto(`${base}/?token=${token}`);
    const c = await api(`/projects/${id}/conversations`, {});
    await page.goto(`${base}/atelier/${id}/${c.id}`);
    const main = page.getByRole('main').last();
    step = 'ask';
    await main.getByLabel('Ce que vous voulez').fill('write into notes.txt');
    await main.getByRole('button', { name: 'Lancer' }).click();
    await main.getByRole('button', { name: 'Relire les changements' }).click();
    step = 'review';
    await main.getByRole('button', { name: 'notes.txt', exact: true }).click();
    await main
      .getByRole('button', { name: /from the AI/ })
      .first()
      .focus();
    await page.keyboard.press('Enter');
    await main.getByLabel('Note sur ces lignes').fill('dis-le en français');
    await page.keyboard.press('Enter');
    await main.getByText('dis-le en français').waitFor();
    step = 'axe';
    await axe();
    step = 'send';
    await main.getByRole('button', { name: 'Envoyer les notes' }).click();
    for (let i = 0; i < 300; i++) {
      const d = await api(`/projects/${id}/conversations/${c.id}`);
      if (d.turns.length > 1 && d.turns.at(-1).outcome !== 'working') break;
      await page.waitForTimeout(300);
    }
    await main.getByRole('button', { name: 'Relire les changements' }).last().click();
    step = 'review2';
    const ap = main.getByRole('button', { name: /^Appliquer \(\d+\)/ });
    await ap.waitFor();
    await page.waitForTimeout(1500);
    step = 'apply';
    await ap.click();
    await main.getByRole('button', { name: 'Commiter', exact: true }).click();
    step = 'dialog';
    const d = page.getByRole('dialog', { name: 'Commiter les fichiers appliqués' });
    await d.getByLabel('Message').fill('Ajoute les notes');
    await axe();
    await d.getByRole('button', { name: 'Commiter', exact: true }).click();
    step = 'committed';
    await main.getByText(/^Commité : [0-9a-f]+ sur /).waitFor();
    await page.waitForTimeout(3000);
  } catch (e) {
    end = String(e.message).split('\n').slice(0, 4).join(' | ');
    await page.screenshot({ path: state + '/fail-' + n + '.png' }).catch(() => {});
    console.log(
      (
        await page
          .getByRole('main')
          .last()
          .innerText()
          .catch(() => '')
      ).slice(0, 900),
    );
  }
  await fetch(base + '/api/projects/' + id, {
    method: 'DELETE',
    headers: { authorization: 'Bearer ' + token, connection: 'close' },
  });
  const last = {};
  for (const s of seen) last[s[0]] = s.slice(1);
  console.log(
    `${now()} SAME ${label} #${n} ${crash ? 'CRASH ' + JSON.stringify(crash) : end} free ${Math.round(os.freemem() / 1e6)} MB`,
  );
  console.log(
    '  ',
    Object.entries(last)
      .map(([k, v]) => k + ' ' + v.join('/'))
      .join(' | '),
  );
  seen = [];
  step = 'open';
  if (crash) break;
}
poll = false;
await b.close().catch(() => {});
const f = fs.readdirSync(state + '/dumps', { recursive: true }).filter((x) => /\.dmp$/.test(x));
console.log(label, 'dumps', f.length, f.join(' '));
process.exit(0);
