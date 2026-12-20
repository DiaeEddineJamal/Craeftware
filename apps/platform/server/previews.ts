/*
 * The Atelier's browser (DECISIONS.md D115): a local address (a project's back office, a dev server)
 * shown through a small proxy of the platform's, so the Atelier can frame it and point at its parts.
 * The proxy, on its own port, forwards everything to the address (WebSockets too, for live reload),
 * drops what forbids framing, and adds one script to its pages: the overlay, which picks an element
 * or marks a region and tells the Atelier by postMessage. Only this computer's own addresses.
 */
import http from 'node:http';
import net from 'node:net';

type Preview = { target: number; port: number; server: http.Server };

const OVERLAY_PATH = '/__frescokit/overlay.js';

/** The overlay, run inside the previewed page: hover outlines, a click picks, a drag marks a region. */
const OVERLAY = String.raw`(() => {
  if (window.__frescokit) return;
  window.__frescokit = true;
  let mode = 'off';
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #b4532a;background:rgba(180,83,42,.08);border-radius:3px;display:none;transition:all 60ms ease-out';
  const area = document.createElement('div');
  area.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647;border:2px dashed #b4532a;background:rgba(180,83,42,.10);display:none';
  document.documentElement.append(box, area);
  const post = (m) => parent.postMessage({ source: 'frescokit-overlay', ...m }, '*');
  const selector = (el) => {
    if (el.id) return '#' + CSS.escape(el.id);
    const parts = [];
    for (let e = el; e && e.nodeType === 1 && parts.length < 5; e = e.parentElement) {
      let p = e.tagName.toLowerCase();
      const cls = [...e.classList].filter((c) => !/^(hover|focus|active)/.test(c)).slice(0, 2);
      if (cls.length) p += '.' + cls.map((c) => CSS.escape(c)).join('.');
      const sib = e.parentElement ? [...e.parentElement.children].filter((c) => c.tagName === e.tagName) : [];
      if (sib.length > 1) p += ':nth-of-type(' + (sib.indexOf(e) + 1) + ')';
      parts.unshift(p);
      if (e.id) break;
    }
    return parts.join(' > ');
  };
  const describe = (el) => ({
    selector: selector(el),
    tag: el.tagName.toLowerCase(),
    text: (el.innerText || '').trim().slice(0, 200),
    html: el.outerHTML.slice(0, 1200),
  });
  const show = (el) => {
    const r = el.getBoundingClientRect();
    Object.assign(box.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  };
  let start = null;
  addEventListener('mousemove', (e) => {
    if (mode === 'select' && e.target !== box) show(e.target);
    if (mode === 'annotate' && start) {
      const x = Math.min(start.x, e.clientX), y = Math.min(start.y, e.clientY);
      Object.assign(area.style, { display: 'block', left: x + 'px', top: y + 'px', width: Math.abs(e.clientX - start.x) + 'px', height: Math.abs(e.clientY - start.y) + 'px' });
    }
  }, true);
  addEventListener('mousedown', (e) => {
    if (mode === 'annotate') { start = { x: e.clientX, y: e.clientY }; e.preventDefault(); e.stopPropagation(); }
  }, true);
  addEventListener('mouseup', (e) => {
    if (mode !== 'annotate' || !start) return;
    const rect = { x: Math.min(start.x, e.clientX), y: Math.min(start.y, e.clientY), width: Math.abs(e.clientX - start.x), height: Math.abs(e.clientY - start.y) };
    start = null;
    const inside = [...document.querySelectorAll('body *')].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width && r.height && r.left >= rect.x - 2 && r.top >= rect.y - 2 && r.right <= rect.x + rect.width + 2 && r.bottom <= rect.y + rect.height + 2;
    });
    const top = inside.filter((el) => !inside.includes(el.parentElement)).slice(0, 6);
    post({ type: 'region', page: location.pathname + location.search, rect, elements: top.map(describe) });
    e.preventDefault(); e.stopPropagation();
  }, true);
  addEventListener('click', (e) => {
    if (mode === 'select') {
      e.preventDefault(); e.stopPropagation();
      post({ type: 'element', page: location.pathname + location.search, element: describe(e.target) });
    } else if (mode === 'annotate') { e.preventDefault(); e.stopPropagation(); }
  }, true);
  addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.source !== 'frescokit-atelier') return;
    if (m.type === 'mode') { mode = m.mode; box.style.display = 'none'; area.style.display = 'none'; document.documentElement.style.cursor = mode === 'off' ? '' : 'crosshair'; }
    if (m.type === 'command') run(m).then((data) => post({ type: 'result', id: m.id, ok: true, data }), (e) => post({ type: 'result', id: m.id, ok: false, error: String(e && e.message || e) }));
    if (m.type === 'back') history.back();
    if (m.type === 'forward') history.forward();
  });
  // the AI's cursor: an arrow and its name, moving to what it acts on (D116)
  const cursor = document.createElement('div');
  cursor.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;left:50%;top:40%;transition:left 380ms cubic-bezier(.2,.8,.2,1),top 380ms cubic-bezier(.2,.8,.2,1),opacity 200ms;opacity:0;display:flex;align-items:flex-start;gap:2px';
  cursor.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24"><path d="M4 2l16 9-7 2-3 7z" fill="#b4532a" stroke="white" stroke-width="1.5" stroke-linejoin="round"/></svg><span style="margin-top:12px;font:500 11px/1 system-ui,sans-serif;color:white;background:#b4532a;border-radius:999px;padding:3px 7px;box-shadow:0 1px 3px rgba(0,0,0,.3)"></span>';
  document.documentElement.append(cursor);
  let hide = 0;
  const point = (el, agent) => new Promise((resolve) => {
    cursor.querySelector('span').textContent = agent || 'AI';
    // each AI its own colour (D116): Claude's clay, Codex's blue
    const tone = agent === 'Codex' ? '#2f6fde' : '#c96442';
    cursor.querySelector('path').setAttribute('fill', tone);
    cursor.querySelector('span').style.background = tone;
    cursor.style.opacity = '1';
    const r = el ? el.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 };
    cursor.style.left = (r.left + Math.min(r.width / 2, 40)) + 'px';
    cursor.style.top = (r.top + Math.min(r.height / 2, 20)) + 'px';
    clearTimeout(hide);
    hide = setTimeout(() => { cursor.style.opacity = '0'; }, 4000);
    setTimeout(resolve, 420);
  });
  const refs = new Map();
  const visible = (el) => { const r = el.getBoundingClientRect(); const st = getComputedStyle(el); return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none'; };
  const snapshot = () => {
    refs.clear();
    const items = [];
    let n = 0;
    for (const el of document.querySelectorAll('a[href],button,input,select,textarea,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[contenteditable=true],h1,h2,h3')) {
      if (!visible(el) || n >= 200) continue;
      const ref = 'e' + (++n);
      refs.set(ref, el);
      const tag = el.tagName.toLowerCase();
      const label = (el.getAttribute('aria-label') || el.innerText || el.value || el.placeholder || el.title || '').trim().replace(/\s+/g, ' ').slice(0, 80);
      const kind = el.getAttribute('role') || (tag === 'input' ? 'input:' + (el.type || 'text') : tag);
      items.push('[' + ref + '] ' + kind + (label ? ' "' + label + '"' : '') + (el.disabled ? ' (disabled)' : ''));
    }
    const text = (document.body.innerText || '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 4000);
    return 'Page: ' + location.pathname + location.search + '\nTitle: ' + document.title + '\n\nElements:\n' + items.join('\n') + '\n\nText:\n' + text;
  };
  const find = (ref) => { const el = refs.get(String(ref)); if (!el || !el.isConnected) throw new Error('No element ' + ref + ': take a new browser_snapshot.'); return el; };
  const keyEvent = (el, key) => { for (const t of ['keydown', 'keypress', 'keyup']) el.dispatchEvent(new KeyboardEvent(t, { key, bubbles: true })); };
  const run = async (m) => {
    const a = m.args || {};
    if (m.action === 'snapshot') { await point(null, m.agent); return snapshot(); }
    if (m.action === 'click') { const el = find(a.ref); el.scrollIntoView({ block: 'center' }); await point(el, m.agent); el.focus && el.focus(); el.click(); return 'Clicked ' + a.ref + '.'; }
    if (m.action === 'type') {
      const el = find(a.ref); el.scrollIntoView({ block: 'center' }); await point(el, m.agent); el.focus();
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value');
      if (setter && setter.set) setter.set.call(el, String(a.text)); else el.textContent = String(a.text);
      el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
      if (a.submit) { keyEvent(el, 'Enter'); if (el.form) el.form.requestSubmit ? el.form.requestSubmit() : el.form.submit(); }
      return 'Typed into ' + a.ref + '.';
    }
    if (m.action === 'press') { const el = document.activeElement || document.body; await point(el, m.agent); keyEvent(el, String(a.key)); return 'Pressed ' + a.key + '.'; }
    if (m.action === 'scroll') { await point(null, m.agent); scrollBy({ top: (a.direction === 'up' ? -1 : 1) * innerHeight * 0.8, behavior: 'smooth' }); return 'Scrolled ' + a.direction + '.'; }
    if (m.action === 'navigate') { await point(null, m.agent); location.href = String(a.path); return 'Going to ' + a.path + '.'; }
    if (m.action === 'back') { history.back(); return 'Went back.'; }
    if (m.action === 'forward') { history.forward(); return 'Went forward.'; }
    throw new Error('Unknown action ' + m.action);
  };
  const where = () => post({ type: 'location', page: location.pathname + location.search + location.hash, title: document.title });
  addEventListener('popstate', where);
  const push = history.pushState;
  history.pushState = function (...a) { const r = push.apply(this, a); where(); return r; };
  where();
})();`;

const loopback = (port: number) => Number.isInteger(port) && port > 0 && port < 65536;

export function createPreviews() {
  const previews = new Map<number, Preview>();

  /** A proxy for a local port; the same one again while it runs. */
  async function open(target: number): Promise<number> {
    if (!loopback(target)) throw new Error('preview_port');
    const known = previews.get(target);
    if (known) return known.port;
    const server = http.createServer((req, res) => {
      if (req.url === OVERLAY_PATH) {
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(OVERLAY);
      }
      const upstream = http.request(
        {
          host: '127.0.0.1',
          port: target,
          method: req.method,
          path: req.url,
          // pages come back uncompressed, so the overlay can be added
          headers: { ...req.headers, host: `localhost:${target}`, 'accept-encoding': 'identity' },
        },
        (up) => {
          const headers = { ...up.headers };
          // framed by the Atelier: nothing may forbid it
          delete headers['x-frame-options'];
          delete headers['content-security-policy'];
          delete headers['content-security-policy-report-only'];
          const html = String(headers['content-type'] ?? '').includes('text/html');
          if (!html) {
            res.writeHead(up.statusCode ?? 502, headers);
            return up.pipe(res);
          }
          const chunks: Buffer[] = [];
          up.on('data', (c: Buffer) => chunks.push(c));
          up.on('end', () => {
            const tag = `<script src="${OVERLAY_PATH}"></script>`;
            let body = Buffer.concat(chunks).toString('utf8');
            body = /<\/head>/i.test(body) ? body.replace(/<\/head>/i, `${tag}</head>`) : body + tag;
            delete headers['content-length'];
            res.writeHead(up.statusCode ?? 200, headers);
            res.end(body);
          });
        },
      );
      upstream.on('error', () => {
        res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
        res.end(`Nothing answers at localhost:${target} yet.`);
      });
      req.pipe(upstream);
    });
    // live reload: WebSockets go straight through
    server.on('upgrade', (req, socket, head) => {
      const up = net.connect(target, '127.0.0.1', () => {
        up.write(
          `${req.method} ${req.url} HTTP/1.1\r\n` +
            Object.entries({ ...req.headers, host: `localhost:${target}` })
              .map(([k, v]) => `${k}: ${v}`)
              .join('\r\n') +
            '\r\n\r\n',
        );
        if (head.length) up.write(head);
        socket.pipe(up).pipe(socket);
      });
      up.on('error', () => socket.destroy());
      socket.on('error', () => up.destroy());
    });
    const port = await new Promise<number>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => resolve((server.address() as net.AddressInfo).port));
    });
    previews.set(target, { target, port, server });
    return port;
  }

  return {
    open,
    closeAll() {
      for (const p of previews.values()) p.server.close();
      previews.clear();
    },
  };
}
export type Previews = ReturnType<typeof createPreviews>;
