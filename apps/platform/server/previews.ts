/*
 * The Atelier's browser (DECISIONS.md D115): a local address (a project's back office, a dev server)
 * shown through a small proxy of the platform's, so the Atelier can frame it and point at its parts.
 * The proxy, on its own port, forwards everything to the address (WebSockets too, for live reload),
 * drops what forbids framing, and adds one script to its pages: the overlay, which draws the annotation
 * layer and runs the AI's browser commands, and tells the Atelier by postMessage. Only this computer's own
 * addresses.
 * Annotating (D124): a layer over the page with marks drawn by the person (pen, shapes, text) and elements
 * picked, then "Add to chat" sends the visible page with the drawing as a PNG, with what was picked.
 */
import http from 'node:http';
import net from 'node:net';

type Preview = { target: number; port: number; server: http.Server };

const OVERLAY_PATH = '/__craeftware/overlay.js';
const LOG_PATH = '/__craeftware/log.js';
/** The log's script first in the page: in its head, or, as HTML lets a page leave that out, after what opens it. */
export function withLog(page: string) {
  const at = [/<head(\s[^>]*)?>/i, /<html(\s[^>]*)?>/i, /<!doctype[^>]*>/i].map((r) => r.exec(page)).find(Boolean);
  const end = at ? at.index + at[0].length : 0;
  return `${page.slice(0, end)}<script src="${LOG_PATH}"></script>${page.slice(end)}`;
}

/**
 * First in the page (D153): its console errors and failed requests, the last 50, for browser_logs. They stay
 * in the page and go nowhere else unless the AI asks.
 */
export const PAGE_LOG = String.raw`(() => {
  if (window.__craeftwareLog) return;
  const log = (window.__craeftwareLog = []);
  const add = (line) => { log.push(String(line).slice(0, 400)); if (log.length > 50) log.shift(); };
  const word = (x) => { try { return x instanceof Error ? x.message : typeof x === 'string' ? x : JSON.stringify(x); } catch { return String(x); } };
  const error = console.error;
  console.error = (...a) => { add('error: ' + a.map(word).join(' ')); error.apply(console, a); };
  // a page's own files that did not load are events too, which do not bubble
  addEventListener('error', (e) => add(e.target && e.target !== window ? 'failed: ' + (e.target.src || e.target.href || e.target.tagName) : 'error: ' + (e.message || word(e.error))), true);
  addEventListener('unhandledrejection', (e) => add('error: ' + word(e.reason)));
  const failed = (method, url, why) => add('failed: ' + method + ' ' + String(url).split('?')[0] + ' ' + why);
  const get = window.fetch;
  if (get) window.fetch = function (...a) {
    const url = a[0] && a[0].url || a[0], method = (a[1] && a[1].method) || (a[0] && a[0].method) || 'GET';
    return get.apply(this, a).then((r) => { if (r.status >= 400) failed(method, url, r.status); return r; }, (e) => { if (!e || e.name !== 'AbortError') failed(method, url, word(e)); throw e; });
  };
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.addEventListener('loadend', () => { if (this.status >= 400 || this.status === 0) failed(method, url, this.status || 'no answer'); });
    return open.call(this, method, url, ...rest);
  };
})();`;

/** The overlay, run inside the previewed page: the annotation layer (D124) and the AI's hands (D116). */
export const OVERLAY = String.raw`(() => {
  if (window.__craeftware) return;
  window.__craeftware = true;
  let mode = 'off';
  // only the Atelier that frames the page is answered, once it has spoken (D124)
  let parentOrigin = '*';
  const NS = 'http://www.w3.org/2000/svg';
  const ACCENT = '#b4532a';
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ours = (n) => { n.setAttribute('data-craeftware', ''); return n; };
  const box = ours(document.createElement('div'));
  box.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #b4532a;background:rgba(180,83,42,.08);border-radius:3px;display:none' + (still ? '' : ';transition:all 60ms ease-out');
  // the annotation layer (D124): over the whole page while annotating, drawn in an SVG
  const layer = ours(document.createElement('div'));
  layer.style.cssText = 'position:fixed;inset:0;z-index:2147483646;display:none;cursor:default;touch-action:none';
  const svg = document.createElementNS(NS, 'svg');
  svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;overflow:visible';
  layer.append(svg);
  const sheet = ours(document.createElement('style'));
  sheet.textContent = '[data-craeftware-text]:empty::before{content:attr(data-placeholder);opacity:.55}';
  document.documentElement.append(box, layer, sheet);
  const post = (m, origin) => parent.postMessage({ source: 'craeftware-overlay', ...m }, origin || parentOrigin);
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
    text: (el.innerText || el.textContent || '').trim().slice(0, 200),
    html: el.outerHTML.slice(0, 1200),
  });
  const show = (el) => {
    const r = el.getBoundingClientRect();
    Object.assign(box.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  };
  // what was drawn and picked, in page coordinates (they stay on the page as it scrolls), and its history
  const TOOLS = ['select', 'pen', 'rect', 'ellipse', 'arrow', 'text'];
  let tool = 'select', color = '#e5383b', width = 4, labels = {};
  let shapes = [], picks = [], past = [], future = [], selected = -1, draft = null, drag = null, editing = null;
  const snap = () => ({ shapes: shapes.slice(), picks: picks.slice() });
  // the picks still on the page, numbered alike on the picture, in the count and in the list for the AI;
  // at most 12, as many as the list takes (review fix D128)
  const MAX_PICKS = 12;
  const live = () => picks.filter((p) => p.isConnected);
  const state = () => post({ type: 'annotation', canUndo: past.length > 0, canRedo: future.length > 0, count: shapes.length + live().length, selected: selected >= 0 });
  const changed = () => { render(); state(); };
  const commit = (next) => {
    past.push(snap());
    if (past.length > 100) past.shift();
    future = [];
    shapes = next.shapes;
    picks = next.picks;
    changed();
  };
  const act = (cmd) => {
    if (cmd === 'undo' && past.length) { future.push(snap()); const s = past.pop(); shapes = s.shapes; picks = s.picks; selected = -1; changed(); }
    else if (cmd === 'redo' && future.length) { past.push(snap()); const s = future.pop(); shapes = s.shapes; picks = s.picks; selected = -1; changed(); }
    else if (cmd === 'delete') {
      if (selected >= 0) { const i = selected; selected = -1; commit({ shapes: shapes.filter((_, j) => j !== i), picks }); }
      else if (shapes.length || picks.length) commit({ shapes: [], picks: [] });
    }
  };
  const reset = () => {
    if (editing) editing.input.remove();
    shapes = []; picks = []; past = []; future = []; selected = -1; draft = null; drag = null; editing = null; writeAt = null;
    render();
  };
  const shift = (s, dx, dy) =>
    s.kind === 'pen' ? { ...s, pts: s.pts.map((p) => [p[0] + dx, p[1] + dy]) }
    : s.kind === 'text' ? { ...s, x: s.x + dx, y: s.y + dy }
    : { ...s, x1: s.x1 + dx, y1: s.y1 + dy, x2: s.x2 + dx, y2: s.y2 + dy };
  const node = (tag, attrs, into) => {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, String(attrs[k]));
    (into || svg).append(n);
    return n;
  };
  // one shape: as drawn, as a halo when selected, or as a wide invisible stroke that takes the pointer
  const draw = (s, g, i, as) => {
    const halo = as === 'halo', hit = as === 'hit';
    const stroke = hit ? 'rgba(0,0,0,0)' : halo ? ACCENT : s.color;
    const sw = hit ? Math.max(14, s.width + 10) : halo ? s.width + 6 : s.width;
    const base = { stroke, 'stroke-width': sw, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'data-i': i };
    if (halo) base.opacity = 0.35;
    if (hit) base['data-hit'] = '';
    if (s.kind === 'pen') return node('polyline', { ...base, points: s.pts.map((p) => p.join(',')).join(' ') }, g);
    if (s.kind === 'rect') return node('rect', { ...base, x: Math.min(s.x1, s.x2), y: Math.min(s.y1, s.y2), width: Math.abs(s.x2 - s.x1), height: Math.abs(s.y2 - s.y1), rx: 3 }, g);
    if (s.kind === 'ellipse') return node('ellipse', { ...base, cx: (s.x1 + s.x2) / 2, cy: (s.y1 + s.y2) / 2, rx: Math.abs(s.x2 - s.x1) / 2, ry: Math.abs(s.y2 - s.y1) / 2 }, g);
    if (s.kind === 'arrow') {
      const a = Math.atan2(s.y2 - s.y1, s.x2 - s.x1), head = 10 + s.width * 2;
      const d = 'M' + s.x1 + ' ' + s.y1 + 'L' + s.x2 + ' ' + s.y2 +
        'M' + (s.x2 - head * Math.cos(a - 0.5)) + ' ' + (s.y2 - head * Math.sin(a - 0.5)) + 'L' + s.x2 + ' ' + s.y2 +
        'L' + (s.x2 - head * Math.cos(a + 0.5)) + ' ' + (s.y2 - head * Math.sin(a + 0.5));
      return node('path', { ...base, d }, g);
    }
    const t = node('text', { x: s.x, y: s.y, 'font-size': s.size, 'font-family': 'system-ui, sans-serif', 'font-weight': 600, 'dominant-baseline': 'hanging', 'data-i': i,
      fill: hit ? 'rgba(0,0,0,0)' : halo ? 'none' : s.color, stroke: halo ? ACCENT : hit ? 'rgba(0,0,0,0)' : 'none', 'stroke-width': halo ? 6 : hit ? 10 : 0, opacity: halo ? 0.35 : 1 }, g);
    if (hit) t.setAttribute('data-hit', '');
    s.text.split('\n').forEach((line, k) => { const span = node('tspan', { x: s.x, dy: k ? '1.2em' : 0 }, t); span.textContent = line; });
    return t;
  };
  const render = () => {
    svg.replaceChildren();
    if (mode === 'off') return;
    const g = node('g', { transform: 'translate(' + -scrollX + ' ' + -scrollY + ')' });
    shapes.forEach((s0, i) => {
      const s = drag && drag.moved && drag.i === i ? shift(s0, drag.dx, drag.dy) : s0;
      if (i === selected) draw(s, g, i, 'halo');
      draw(s, g, i);
      draw(s, g, i, 'hit');
    });
    if (draft) draw(draft, g, -1);
    // the picked elements: outlined and numbered, as they are listed for the AI
    live().forEach((p, i) => {
      const r = p.getBoundingClientRect();
      node('rect', { x: r.left, y: r.top, width: r.width, height: r.height, rx: 3, fill: 'rgba(180,83,42,.08)', stroke: ACCENT, 'stroke-width': 2, 'pointer-events': 'none', 'data-pick': i + 1 });
      const cx = Math.max(10, r.left), cy = Math.max(10, r.top);
      node('circle', { cx, cy, r: 9, fill: ACCENT, stroke: 'white', 'stroke-width': 1.5, 'pointer-events': 'none' });
      const n = node('text', { x: cx, y: cy, fill: 'white', 'font-size': 11, 'font-weight': 600, 'font-family': 'system-ui, sans-serif', 'text-anchor': 'middle', 'dominant-baseline': 'central', 'pointer-events': 'none' });
      n.textContent = String(i + 1);
    });
  };
  /** The page's own element under a point, past the layer. */
  const under = (x, y) => {
    for (const n of document.elementsFromPoint ? document.elementsFromPoint(x, y) : []) {
      if (n.closest('[data-craeftware]') || n === document.documentElement || n === document.body) continue;
      return n;
    }
    return null;
  };
  const startText = (x, y) => {
    const input = ours(document.createElement('div'));
    const size = 12 + width * 2, c = color;
    input.contentEditable = 'true';
    input.setAttribute('data-craeftware-text', '');
    input.setAttribute('role', 'textbox');
    input.setAttribute('aria-label', labels.text || '');
    input.setAttribute('data-placeholder', labels.text || '');
    input.style.cssText = 'position:fixed;z-index:2147483647;min-width:4ch;outline:1px dashed ' + ACCENT + ';outline-offset:2px;padding:0;margin:0;background:transparent;white-space:pre;cursor:text;font:600 ' + size + 'px/1.2 system-ui,sans-serif;color:' + c + ';left:' + (x - scrollX) + 'px;top:' + (y - scrollY) + 'px';
    layer.append(input);
    editing = { input, done: (keep) => done(keep) };
    const done = (keep) => {
      if (!editing || editing.input !== input) return;
      editing = null;
      const text = (input.innerText || input.textContent || '').replace(/\s+$/, '');
      input.remove();
      if (keep && text.trim()) { selected = -1; commit({ shapes: shapes.concat([{ kind: 'text', x, y, text, color: c, size, width }]), picks }); }
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); done(false); }
      else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); done(true); }
    });
    input.addEventListener('blur', () => done(true));
    input.addEventListener('pointerdown', (e) => e.stopPropagation());
    setTimeout(() => input.focus(), 0);
  };
  const at = (e) => [e.clientX + scrollX, e.clientY + scrollY];
  // a click on the layer never takes the focus from the text being written
  layer.addEventListener('mousedown', (e) => e.preventDefault());
  let writeAt = null;
  layer.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    // a click elsewhere ends the text being written
    if (editing) return editing.done(true);
    e.preventDefault();
    try { layer.setPointerCapture(e.pointerId); } catch (err) { /* a synthetic pointer */ }
    const [x, y] = at(e);
    if (tool === 'select') {
      const hit = e.target && e.target.closest ? e.target.closest('[data-i]') : null;
      const i = hit ? Number(hit.getAttribute('data-i')) : -1;
      drag = { x, y, i, dx: 0, dy: 0, moved: false };
      if (i >= 0 && i !== selected) { selected = i; changed(); }
      return;
    }
    // the text box opens once the click is over, so the click cannot take its focus away
    if (tool === 'text') { writeAt = [x, y]; return; }
    draft = tool === 'pen' ? { kind: 'pen', pts: [[x, y]], color, width } : { kind: tool, x1: x, y1: y, x2: x, y2: y, color, width };
    render();
  });
  layer.addEventListener('pointermove', (e) => {
    const [x, y] = at(e);
    if (draft) {
      if (draft.kind === 'pen') draft.pts.push([x, y]);
      else { draft.x2 = x; draft.y2 = y; }
      return render();
    }
    if (drag) {
      if (drag.i >= 0 && (drag.moved || Math.abs(x - drag.x) + Math.abs(y - drag.y) > 3)) {
        drag.moved = true; drag.dx = x - drag.x; drag.dy = y - drag.y; render();
      }
      return;
    }
    if (tool === 'select') {
      const t = under(e.clientX, e.clientY);
      if (t) show(t); else box.style.display = 'none';
    }
  });
  layer.addEventListener('pointerleave', () => { box.style.display = 'none'; });
  layer.addEventListener('pointercancel', () => { draft = null; drag = null; writeAt = null; render(); });
  layer.addEventListener('pointerup', (e) => {
    if (writeAt) { const [x, y] = writeAt; writeAt = null; return startText(x, y); }
    if (draft) {
      const d = draft;
      draft = null;
      const big = d.kind === 'pen' ? d.pts.length > 1 : Math.abs(d.x2 - d.x1) + Math.abs(d.y2 - d.y1) > 4;
      if (big) { selected = -1; commit({ shapes: shapes.concat([d]), picks }); } else render();
      return;
    }
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.i >= 0) {
      if (d.moved) { const next = shapes.slice(); next[d.i] = shift(shapes[d.i], d.dx, d.dy); commit({ shapes: next, picks }); }
      return;
    }
    // a click on the page itself: pick the element there, or let it go if it was picked
    const t = under(e.clientX, e.clientY);
    selected = -1;
    if (!t) return changed();
    if (picks.includes(t)) return commit({ shapes, picks: picks.filter((p) => p !== t) });
    if (live().length >= MAX_PICKS) return changed();
    commit({ shapes, picks: live().concat([t]) });
  });
  addEventListener('scroll', () => { if (mode !== 'off') render(); }, true);
  addEventListener('resize', () => { if (mode !== 'off') render(); });
  addEventListener('keydown', (e) => {
    if (mode === 'off' || editing) return;
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    // Escape lets a selected mark go first, and closes only when nothing is selected; the keys delete
    // only the mark selected: clearing everything is the toolbar's button alone (review fix D128)
    if (k === 'escape') { if (selected >= 0) { selected = -1; changed(); } else post({ type: 'close' }); }
    else if (mod && k === 'z' && !e.shiftKey) act('undo');
    else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) act('redo');
    else if (k === 'delete' || k === 'backspace') { if (selected >= 0) act('delete'); }
    else return;
    e.preventDefault();
    e.stopPropagation();
  }, true);
  // "Add to chat": the visible page with the drawing on it, as a PNG, with what was picked and written (D124)
  const asData = (blob) => new Promise((resolve) => { const f = new FileReader(); f.onload = () => resolve(f.result); f.onerror = () => resolve(null); f.readAsDataURL(blob); });
  const fetched = async (url) => {
    try {
      const r = await fetch(url, { credentials: 'same-origin' });
      if (!r.ok) return null;
      const b = await r.blob();
      return b.size > 4e6 ? null : await asData(b);
    } catch (err) { return null; }
  };
  const loadImage = (src) => new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error('image')); i.src = src; });
  /** The page's styles, their images and fonts inlined: an SVG picture may load nothing from outside. */
  const cssText = async () => {
    let out = '';
    for (const sh of [...document.styleSheets]) {
      let rules;
      try { rules = sh.cssRules; } catch (err) { continue; }
      if (sh === sheet.sheet || (sh.ownerNode && sh.ownerNode.closest && sh.ownerNode.closest('[data-craeftware]'))) continue;
      let text = [...rules].map((r) => r.cssText).join('\n');
      const base = sh.href || location.href;
      const urls = [...new Set([...text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)].map((x) => x[1]).filter((u) => !/^(data|blob):/.test(u)))].slice(0, 40);
      for (const u of urls) { const d = await fetched(new URL(u, base).href); if (d) text = text.split(u).join(d); }
      out += text + '\n';
    }
    return out;
  };
  /** The page as it shows, drawn into the canvas through an SVG foreignObject. */
  const drawPage = async (ctx, w, h) => {
    const css = await cssText();
    const clone = document.documentElement.cloneNode(true);
    const pairs = (sel) => { const a = [...document.querySelectorAll(sel)].filter((n) => !n.closest('[data-craeftware]')); const b = [...clone.querySelectorAll(sel)].filter((n) => !n.closest('[data-craeftware]')); return a.map((n, i) => [n, b[i]]).filter((p) => p[1]); };
    for (const [img, copy] of pairs('img')) {
      const src = img.currentSrc || img.src;
      const d = src ? (src.startsWith('data:') ? src : await fetched(src)) : null;
      copy.removeAttribute('srcset');
      copy.removeAttribute('loading');
      if (d) copy.setAttribute('src', d); else copy.removeAttribute('src');
    }
    for (const [f, copy] of pairs('input,textarea,select')) {
      if (f.type === 'checkbox' || f.type === 'radio') { if (f.checked) copy.setAttribute('checked', ''); else copy.removeAttribute('checked'); }
      else if (f.tagName === 'TEXTAREA') copy.textContent = f.value;
      else if (f.tagName === 'SELECT') [...copy.options].forEach((o, j) => { if (f.options[j] && f.options[j].selected) o.setAttribute('selected', ''); else o.removeAttribute('selected'); });
      else if (f.type !== 'password' && f.type !== 'file') copy.setAttribute('value', f.value);
    }
    for (const [cv, copy] of pairs('canvas')) {
      try { const im = document.createElement('img'); im.setAttribute('src', cv.toDataURL()); im.setAttribute('style', cv.getAttribute('style') || ''); im.setAttribute('class', cv.getAttribute('class') || ''); im.width = cv.clientWidth; im.height = cv.clientHeight; copy.replaceWith(im); } catch (err) { /* a canvas it may not read */ }
    }
    // the clone keeps no scroll state: a pane scrolled inside the page has its content shifted by as much,
    // and what sticks (a top bar) is moved from where it would sit unstuck to where it shows now (D128)
    const shiftBy = (n, x, y) => n.setAttribute('style', (n.getAttribute('style') || '') + ';translate:' + x + 'px ' + y + 'px');
    for (const [el, copy] of pairs('body *')) {
      if (el.scrollTop || el.scrollLeft) for (const kid of copy.children) shiftBy(kid, -el.scrollLeft, -el.scrollTop);
      if (getComputedStyle(el).position !== 'sticky') continue;
      const now = el.getBoundingClientRect();
      const was = el.style.getPropertyValue('position'), pri = el.style.getPropertyPriority('position');
      el.style.setProperty('position', 'static', 'important');
      const unstuck = el.getBoundingClientRect();
      if (was) el.style.setProperty('position', was, pri); else el.style.removeProperty('position');
      copy.setAttribute('style', (copy.getAttribute('style') || '') + ';position:relative;inset:auto');
      if (now.left !== unstuck.left || now.top !== unstuck.top) shiftBy(copy, now.left - unstuck.left, now.top - unstuck.top);
    }
    for (const n of clone.querySelectorAll('script,noscript,link[rel~="stylesheet"],style,[data-craeftware]')) n.remove();
    for (const n of clone.querySelectorAll('iframe')) n.removeAttribute('src');
    const head = clone.querySelector('head') || clone.insertBefore(document.createElement('head'), clone.firstChild);
    const style = document.createElement('style');
    style.textContent = css;
    head.append(style);
    clone.setAttribute('style', (clone.getAttribute('style') || '') + ';position:relative;top:' + -scrollY + 'px;left:' + -scrollX + 'px');
    const xml = new XMLSerializer().serializeToString(clone);
    const picture = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '"><foreignObject x="0" y="0" width="' + w + '" height="' + h + '">' + xml + '</foreignObject></svg>';
    const img = await loadImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(picture));
    ctx.drawImage(img, 0, 0, w, h);
  };
  const background = () => {
    for (const n of [document.body, document.documentElement]) {
      const c = n ? getComputedStyle(n).backgroundColor : '';
      if (c && c !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(c)) return c;
    }
    return '#ffffff';
  };
  const capture = async () => {
    const w = innerWidth, h = innerHeight;
    selected = -1;
    box.style.display = 'none';
    render();
    const ink = svg.cloneNode(true);
    ink.setAttribute('xmlns', NS);
    ink.setAttribute('width', String(w));
    ink.setAttribute('height', String(h));
    ink.removeAttribute('style');
    for (const n of ink.querySelectorAll('[data-hit]')) n.remove();
    const drawing = await loadImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(ink)));
    const make = async (withPage) => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('canvas');
      ctx.fillStyle = background();
      ctx.fillRect(0, 0, w, h);
      if (withPage) await Promise.race([drawPage(ctx, w, h), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 12000))]);
      ctx.drawImage(drawing, 0, 0, w, h);
      return canvas.toDataURL('image/png');
    };
    let image, whole = true;
    try { image = await make(true); } catch (err) { whole = false; image = await make(false); }
    return {
      image,
      whole,
      page: location.pathname + location.search,
      title: document.title,
      elements: live().map(describe),
      notes: shapes.filter((s) => s.kind === 'text').map((s) => s.text),
    };
  };
  addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.source !== 'craeftware-atelier' || e.source !== parent) return;
    parentOrigin = e.origin;
    if (m.type === 'mode') {
      mode = m.mode === 'select' || m.mode === 'annotate' ? m.mode : 'off';
      if (m.labels && typeof m.labels === 'object') labels = m.labels;
      box.style.display = 'none';
      layer.style.display = mode === 'off' ? 'none' : 'block';
      if (mode === 'off') reset(); else changed();
    }
    if (m.type === 'tool' && TOOLS.includes(m.tool)) {
      tool = m.tool;
      box.style.display = 'none';
      layer.style.cursor = tool === 'select' ? 'default' : tool === 'text' ? 'text' : 'crosshair';
      if (tool !== 'select' && selected >= 0) { selected = -1; changed(); }
    }
    if (m.type === 'style') {
      const c = typeof m.color === 'string' && /^#[0-9a-f]{6}$/i.test(m.color) ? m.color : null;
      const w = [2, 4, 8].includes(m.width) ? m.width : null;
      if (c) color = c;
      if (w) width = w;
      // the selected mark takes the colour or the width chosen
      if (selected >= 0 && (c || w)) {
        const next = shapes.slice();
        next[selected] = { ...shapes[selected], ...(c ? { color: c } : {}), ...(w ? { width: w } : {}) };
        commit({ shapes: next, picks });
      }
    }
    if (m.type === 'edit') act(m.cmd);
    if (m.type === 'capture') capture().then((r) => post({ type: 'capture', id: m.id, ok: true, ...r }, e.origin), (err) => post({ type: 'capture', id: m.id, ok: false, error: String((err && err.message) || err) }, e.origin));
    if (m.type === 'command') run(m).then((data) => post({ type: 'result', id: m.id, ok: true, data }, e.origin), (err) => post({ type: 'result', id: m.id, ok: false, error: String((err && err.message) || err) }, e.origin));
    if (m.type === 'back') history.back();
    if (m.type === 'forward') history.forward();
  });
  // the AI's cursor: an arrow and its name, moving to what it acts on (D116)
  const cursor = document.createElement('div');
  cursor.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;left:50%;top:40%;transition:left 380ms cubic-bezier(.2,.8,.2,1),top 380ms cubic-bezier(.2,.8,.2,1),opacity 200ms;opacity:0;display:flex;align-items:flex-start;gap:2px';
  cursor.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24"><path d="M4 2l16 9-7 2-3 7z" fill="#b4532a" stroke="white" stroke-width="1.5" stroke-linejoin="round"/></svg><span style="margin-top:12px;font:500 11px/1 system-ui,sans-serif;color:white;background:#b4532a;border-radius:999px;padding:3px 7px;box-shadow:0 1px 3px rgba(0,0,0,.3)"></span>';
  cursor.setAttribute('data-craeftware', '');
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
    if (m.action === 'logs') return (window.__craeftwareLog || []).join('\n') || 'No errors.';
    if (m.action === 'wait') {
      if (!a.text && !a.selector) throw new Error('Give a text or a selector.');
      const there = () => a.selector ? [...document.querySelectorAll(String(a.selector))].some((el) => !el.closest('[data-craeftware]') && visible(el) && (!a.text || el.innerText.includes(a.text))) : (document.body.innerText || '').includes(String(a.text));
      const what = (a.text ? '"' + a.text + '"' : a.selector) + (a.gone ? ' to go' : '');
      for (const end = Date.now() + 20000; Date.now() < end; await new Promise((r) => setTimeout(r, 150))) if (there() !== !!a.gone) return a.gone ? 'Gone.' : 'There.';
      throw new Error('Waited 20 s for ' + what + '.');
    }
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

/** What the page's own server gets: its host, and every cookie but the platform's session, not its business. */
const forSite = (headers: http.IncomingHttpHeaders, target: number): http.IncomingHttpHeaders => {
  const { cookie, ...rest } = headers;
  const others = (cookie ?? '')
    .split(/;\s*/)
    .filter((c) => c && !c.startsWith('fk_platform='))
    .join('; ');
  return { ...rest, host: `localhost:${target}`, ...(others ? { cookie: others } : {}) };
};

export function createPreviews() {
  const previews = new Map<number, Preview>();

  /** A proxy for a local port; the same one again while it runs. */
  async function open(target: number): Promise<number> {
    if (!loopback(target)) throw new Error('preview_port');
    const known = previews.get(target);
    if (known) return known.port;
    const server = http.createServer((req, res) => {
      if (req.url === OVERLAY_PATH || req.url === LOG_PATH) {
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(req.url === LOG_PATH ? PAGE_LOG : OVERLAY);
      }
      const upstream = http.request(
        {
          // by its name, so both of its addresses are tried: Vite listens on [::1] alone when Windows gives that one
          // first (D184)
          host: 'localhost',
          port: target,
          method: req.method,
          path: req.url,
          // pages come back uncompressed, so the overlay can be added
          headers: { ...forSite(req.headers, target), 'accept-encoding': 'identity' },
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
            // before the page's own scripts, so their errors are heard
            body = withLog(body);
            delete headers['content-length'];
            res.writeHead(up.statusCode ?? 200, headers);
            res.end(body);
          });
        },
      );
      upstream.on('error', () => {
        // stopped in the middle of its answer: nothing can be added to it
        if (res.headersSent) return void res.destroy();
        res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
        res.end(`Nothing answers at localhost:${target} yet.`);
      });
      req.pipe(upstream);
    });
    // live reload: WebSockets go straight through
    server.on('upgrade', (req, socket, head) => {
      const up = net.connect(target, 'localhost', () => {
        up.write(
          `${req.method} ${req.url} HTTP/1.1\r\n` +
            Object.entries(forSite(req.headers, target))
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
