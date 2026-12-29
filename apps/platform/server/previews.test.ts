/* The Atelier's browser proxy (D115): pages framed with the overlay, other files untouched. */
import http from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { afterAll, describe, expect, it } from 'vitest';
import { createPreviews, withLog } from './previews.js';

const site = http.createServer((req, res) => {
  if (req.url === '/cookies') return res.end(req.headers.cookie ?? 'none');
  if (req.url === '/app.js') {
    res.writeHead(200, { 'content-type': 'text/javascript' });
    return res.end('console.log(1)');
  }
  res.writeHead(200, {
    'content-type': 'text/html',
    'x-frame-options': 'DENY',
    'content-security-policy': "frame-ancestors 'none'",
  });
  res.end('<html><head><title>Site</title></head><body>Hello</body></html>');
});
const previews = createPreviews();
afterAll(() => {
  previews.closeAll();
  site.close();
});

describe('a preview', () => {
  it('frames the page with the overlay, and passes other files as they are', async () => {
    await new Promise<void>((r) => site.listen(0, '127.0.0.1', () => r()));
    const target = (site.address() as AddressInfo).port;
    const port = await previews.open(target);
    expect(await previews.open(target)).toBe(port);
    const page = await fetch(`http://localhost:${port}/`);
    expect(page.headers.get('x-frame-options')).toBeNull();
    expect(page.headers.get('content-security-policy')).toBeNull();
    expect(await page.text()).toContain('<script src="/__craeftware/overlay.js"></script></head>');
    // its errors are heard from the first script on (D153)
    expect(await (await fetch(`http://localhost:${port}/`)).text()).toContain(
      '<head><script src="/__craeftware/log.js"></script>',
    );
    expect(await (await fetch(`http://localhost:${port}/app.js`)).text()).toBe('console.log(1)');
    expect(await (await fetch(`http://localhost:${port}/__craeftware/overlay.js`)).text()).toContain(
      'craeftware-overlay',
    );
  });

  it('finds a server that listens on the other local address only', async (t) => {
    const other = http.createServer((_req, res) => res.end('from ::1'));
    const listens = await new Promise((r) => other.once('error', () => r(false)).listen(0, '::1', () => r(true)));
    if (!listens) return t.skip();
    const port = await previews.open((other.address() as AddressInfo).port);
    expect(await (await fetch(`http://localhost:${port}/`)).text()).toBe('from ::1');
    other.close();
  });

  it('goes on when the server it shows is stopped, between two answers or in the middle of one', async () => {
    const other = http.createServer((req, res) => {
      if (req.url === '/') return res.end('hi');
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.write('half');
    });
    await new Promise<void>((r) => other.listen(0, '127.0.0.1', () => r()));
    const sockets = new Set<Socket>();
    other.on('connection', (s) => sockets.add(s));
    const port = await previews.open((other.address() as AddressInfo).port);
    const get = (p: string) => fetch(`http://localhost:${port}${p}`);
    await Promise.all([get('/'), get('/')].map(async (r) => (await r).text()));
    const half = await get('/half');
    for (const s of sockets) s.resetAndDestroy();
    await expect(half.text()).rejects.toThrow();
    other.close();
    // an error nobody hears would have ended this process by now
    await new Promise((r) => setTimeout(r, 200));
    expect((await get('/')).status).toBe(502);
  });

  it('keeps the platform’s session from the page’s own server', async () => {
    const port = await previews.open((site.address() as AddressInfo).port);
    const sent = async (cookie: string) =>
      (await fetch(`http://localhost:${port}/cookies`, { headers: { cookie } })).text();
    expect(await sent('a=1; fk_platform=secret; b=2')).toBe('a=1; b=2');
    expect(await sent('fk_platform=secret')).toBe('none');
  });

  it('hears the errors of a page that leaves its head out, as HTML allows', () => {
    const log = '<script src="/__craeftware/log.js"></script>';
    expect(withLog('<!doctype html><title>x</title><h1>Hi</h1>')).toBe(
      `<!doctype html>${log}<title>x</title><h1>Hi</h1>`,
    );
    expect(withLog('<html lang="fr"><body><header>Hi</header></body></html>')).toBe(
      `<html lang="fr">${log}<body><header>Hi</header></body></html>`,
    );
    expect(withLog('<p>Hi')).toBe(`${log}<p>Hi`);
  });
});
