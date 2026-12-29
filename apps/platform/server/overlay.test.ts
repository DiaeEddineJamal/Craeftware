// @vitest-environment happy-dom
/* The overlay's annotation layer (D124), run in a page: it answers only the Atelier that frames it, draws
 * and picks, undoes and redoes, and "Add to chat" sends the page with the drawing and what was picked. */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { OVERLAY, PAGE_LOG } from './previews.js';

const ATELIER = 'http://localhost:4400';
const posts: { data: Record<string, unknown>; origin: string }[] = [];
const last = (type: string) => posts.filter((p) => p.data.type === type).at(-1);

/** A message from the Atelier, as the framing window sends it. */
function tell(data: Record<string, unknown>, source: unknown = window) {
  window.dispatchEvent(
    new MessageEvent('message', { data: { source: 'craeftware-atelier', ...data }, origin: ATELIER, source } as never),
  );
}
const layer = () => document.querySelector('[data-craeftware][style*="inset"]') as HTMLElement;
const svg = () => layer().querySelector('svg')!;
function pointer(type: string, x: number, y: number, target: Element = svg()) {
  target.dispatchEvent(
    new PointerEvent(type, { clientX: x, clientY: y, button: 0, pointerId: 1, bubbles: true, cancelable: true }),
  );
}
function drag(x1: number, y1: number, x2: number, y2: number, target?: Element) {
  pointer('pointerdown', x1, y1, target);
  pointer('pointermove', (x1 + x2) / 2, (y1 + y2) / 2);
  pointer('pointermove', x2, y2);
  pointer('pointerup', x2, y2);
}

let page: HTMLElement;
beforeAll(() => {
  vi.spyOn(window, 'postMessage').mockImplementation(((data: Record<string, unknown>, origin: string) => {
    posts.push({ data, origin });
  }) as never);
  document.body.innerHTML = '<main><h1 id="title">Hello</h1><p class="lead">Some text</p></main>';
  window.fetch = (async (url: string) => new Response('', { status: url.includes('missing') ? 404 : 200 })) as never;
  new Function(PAGE_LOG)();
  new Function(OVERLAY)();
});
beforeEach(() => {
  posts.length = 0;
  page = document.getElementById('title')!;
  // happy-dom lays nothing out: the element under the pointer is the heading, past the layer
  document.elementsFromPoint = () => [svg(), layer(), page, document.body];
  tell({ type: 'mode', mode: 'annotate', labels: { text: 'Type a note' } });
});
afterEach(() => tell({ type: 'mode', mode: 'off' }));

describe('the annotation layer', () => {
  it('only listens to the window that frames the page, and answers it at its origin', () => {
    tell({ type: 'mode', mode: 'off' });
    expect(layer().style.display).toBe('none');
    tell({ type: 'mode', mode: 'annotate' }, null);
    expect(layer().style.display).toBe('none');
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { type: 'mode', mode: 'annotate' },
        origin: ATELIER,
        source: window,
      } as never),
    );
    expect(layer().style.display).toBe('none');
    tell({ type: 'mode', mode: 'annotate' });
    expect(layer().style.display).toBe('block');
    expect(last('annotation')).toEqual({
      data: {
        source: 'craeftware-overlay',
        type: 'annotation',
        canUndo: false,
        canRedo: false,
        count: 0,
        selected: false,
      },
      origin: ATELIER,
    });
  });

  it('draws shapes with the chosen colour and width, and undoes and redoes them', () => {
    tell({ type: 'tool', tool: 'rect' });
    tell({ type: 'style', color: '#2f6fde', width: 8 });
    drag(10, 10, 110, 60);
    const rect = svg().querySelector('rect:not([data-hit])')!;
    expect(rect.getAttribute('stroke')).toBe('#2f6fde');
    expect(rect.getAttribute('stroke-width')).toBe('8');
    expect(rect.getAttribute('width')).toBe('100');
    tell({ type: 'tool', tool: 'pen' });
    drag(5, 5, 50, 40);
    expect(svg().querySelectorAll('polyline:not([data-hit])')).toHaveLength(1);
    expect(last('annotation')?.data).toMatchObject({ count: 2, canUndo: true, canRedo: false });

    tell({ type: 'edit', cmd: 'undo' });
    expect(svg().querySelectorAll('polyline')).toHaveLength(0);
    expect(last('annotation')?.data).toMatchObject({ count: 1, canRedo: true });
    tell({ type: 'edit', cmd: 'redo' });
    expect(svg().querySelectorAll('polyline:not([data-hit])')).toHaveLength(1);

    // a stray colour is refused
    tell({ type: 'style', color: 'red;background:url(x)' });
    tell({ type: 'tool', tool: 'ellipse' });
    drag(0, 0, 40, 20);
    expect(svg().querySelector('ellipse:not([data-hit])')!.getAttribute('stroke')).toBe('#2f6fde');
  });

  it('selects a mark to recolour or delete it; delete with nothing selected clears all', () => {
    tell({ type: 'tool', tool: 'arrow' });
    drag(10, 10, 80, 80);
    tell({ type: 'tool', tool: 'select' });
    pointer('pointerdown', 40, 40, svg().querySelector('path[data-hit]')!);
    pointer('pointerup', 40, 40);
    expect(last('annotation')?.data).toMatchObject({ selected: true });
    tell({ type: 'style', color: '#2f9e44' });
    expect(svg().querySelector('path:not([data-hit]):not([opacity])')!.getAttribute('stroke')).toBe('#2f9e44');
    tell({ type: 'edit', cmd: 'delete' });
    expect(last('annotation')?.data).toMatchObject({ count: 0, selected: false });

    tell({ type: 'tool', tool: 'rect' });
    drag(0, 0, 30, 30);
    drag(40, 40, 90, 90);
    tell({ type: 'edit', cmd: 'delete' });
    expect(last('annotation')?.data).toMatchObject({ count: 0, canUndo: true });
  });

  it('picks the element clicked on the page, numbered, and lets it go on a second click', () => {
    tell({ type: 'tool', tool: 'select' });
    pointer('pointerdown', 20, 20);
    pointer('pointerup', 20, 20);
    expect(svg().querySelector('[data-pick="1"]')).not.toBeNull();
    expect(last('annotation')?.data).toMatchObject({ count: 1 });
    pointer('pointerdown', 20, 20);
    pointer('pointerup', 20, 20);
    expect(svg().querySelector('[data-pick]')).toBeNull();
  });

  it('writes text where clicked, with the label the panel gave', async () => {
    tell({ type: 'tool', tool: 'text' });
    pointer('pointerdown', 30, 40);
    pointer('pointerup', 30, 40);
    const box = layer().querySelector('[role="textbox"]') as HTMLElement;
    expect(box.getAttribute('aria-label')).toBe('Type a note');
    expect(box.getAttribute('data-placeholder')).toBe('Type a note');
    box.textContent = 'Bigger title';
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(layer().querySelector('[role="textbox"]')).toBeNull();
    expect(svg().querySelector('text:not([data-hit])')!.textContent).toBe('Bigger title');
  });

  it('asks the panel to close on Escape, and forgets everything when closed', () => {
    tell({ type: 'tool', tool: 'rect' });
    drag(0, 0, 50, 50);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(last('close')).toBeTruthy();
    tell({ type: 'mode', mode: 'off' });
    expect(svg().childElementCount).toBe(0);
    tell({ type: 'mode', mode: 'annotate' });
    expect(last('annotation')?.data).toMatchObject({ count: 0, canUndo: false });
  });

  it('lets a selected mark go on Escape before closing, and the keys never clear everything (D128)', () => {
    tell({ type: 'tool', tool: 'arrow' });
    drag(10, 10, 80, 80);
    tell({ type: 'tool', tool: 'select' });
    pointer('pointerdown', 40, 40, svg().querySelector('path[data-hit]')!);
    pointer('pointerup', 40, 40);
    expect(last('annotation')?.data).toMatchObject({ selected: true });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(last('close')).toBeUndefined();
    expect(last('annotation')?.data).toMatchObject({ selected: false, count: 1 });
    // nothing selected: Backspace and Delete leave the drawing alone
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
    expect(last('annotation')?.data).toMatchObject({ count: 1 });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(last('close')).toBeTruthy();
  });

  it('undoes with Ctrl+Z and redoes with Ctrl+Shift+Z or Ctrl+Y', () => {
    tell({ type: 'tool', tool: 'rect' });
    drag(0, 0, 50, 50);
    const key = (init: KeyboardEventInit) =>
      window.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }));
    key({ key: 'z', ctrlKey: true });
    expect(last('annotation')?.data).toMatchObject({ count: 0, canRedo: true });
    key({ key: 'Z', ctrlKey: true, shiftKey: true });
    expect(last('annotation')?.data).toMatchObject({ count: 1, canRedo: false });
    key({ key: 'z', metaKey: true });
    key({ key: 'y', ctrlKey: true });
    expect(last('annotation')?.data).toMatchObject({ count: 1, canUndo: true });
  });

  it('moves a selected mark when it is dragged, in one step undone at once', () => {
    tell({ type: 'tool', tool: 'rect' });
    drag(10, 10, 60, 40);
    tell({ type: 'tool', tool: 'select' });
    drag(10, 10, 110, 60, svg().querySelector('rect[data-hit]')!);
    const rect = svg().querySelector('rect:not([data-hit]):not([opacity])')!;
    expect([rect.getAttribute('x'), rect.getAttribute('y')]).toEqual(['110', '60']);
    tell({ type: 'edit', cmd: 'undo' });
    const back = svg().querySelector('rect:not([data-hit])')!;
    expect([back.getAttribute('x'), back.getAttribute('y')]).toEqual(['10', '10']);
  });

  it('numbers only the picks still on the page, alike on the page, in the count and in the list (D128)', async () => {
    const lead = document.querySelector('.lead') as HTMLElement;
    tell({ type: 'tool', tool: 'select' });
    pointer('pointerdown', 20, 20);
    pointer('pointerup', 20, 20);
    page = lead;
    pointer('pointerdown', 20, 60);
    pointer('pointerup', 20, 60);
    expect(last('annotation')?.data).toMatchObject({ count: 2 });
    // the page re-renders the heading away: the paragraph is now the first and only one
    const title = document.getElementById('title')!;
    const parent = title.parentElement!;
    title.remove();
    try {
      window.dispatchEvent(new Event('scroll'));
      expect([...svg().querySelectorAll('[data-pick]')].map((n) => n.getAttribute('data-pick'))).toEqual(['1']);
      // the panel is told the count of picks still there
      tell({ type: 'mode', mode: 'annotate' });
      expect(last('annotation')?.data).toMatchObject({ count: 1 });
    } finally {
      parent.prepend(title);
    }
  });

  it('takes at most 12 picks, as many as the list for the AI holds (D128)', () => {
    const spans = Array.from({ length: 13 }, (_, i) => {
      const n = document.createElement('span');
      n.textContent = `item ${i}`;
      document.body.append(n);
      return n;
    });
    tell({ type: 'tool', tool: 'select' });
    for (const n of spans) {
      page = n;
      pointer('pointerdown', 5, 5);
      pointer('pointerup', 5, 5);
    }
    expect(last('annotation')?.data).toMatchObject({ count: 12 });
    expect(svg().querySelectorAll('[data-pick]')).toHaveLength(12);
    for (const n of spans) n.remove();
  });

  it('sends the drawing alone when the page cannot be drawn (D124)', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      new Proxy({}, { get: () => () => undefined, set: () => true }) as never,
    );
    // the first picture (with the page) is refused, as a tainted canvas would be; the second is the drawing
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL')
      .mockImplementationOnce(() => {
        throw new Error('tainted');
      })
      .mockReturnValue('data:image/png;base64,iVBORw0KGgo=');
    vi.stubGlobal(
      'Image',
      class {
        onload?: () => void;
        set src(_v: string) {
          setTimeout(() => this.onload?.());
        }
      },
    );
    tell({ type: 'tool', tool: 'rect' });
    drag(0, 0, 50, 50);
    tell({ type: 'capture', id: 'c2' });
    await vi.waitFor(() => expect(last('capture')).toBeTruthy());
    expect(last('capture')!.data).toMatchObject({
      id: 'c2',
      ok: true,
      whole: false,
      image: 'data:image/png;base64,iVBORw0KGgo=',
    });
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.spyOn(window, 'postMessage').mockImplementation(((data: Record<string, unknown>, origin: string) => {
      posts.push({ data, origin });
    }) as never);
  });

  it('sends the page with the drawing as a PNG, with the elements picked and the notes written', async () => {
    // happy-dom draws nothing: a canvas that takes every call, and pictures that load at once
    const drawn: string[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      new Proxy(
        {},
        {
          get:
            (_t, k) =>
            (...a: unknown[]) =>
              drawn.push(`${String(k)}(${a.length})`),
          set: () => true,
        },
      ) as never,
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,iVBORw0KGgo=');
    const images: string[] = [];
    vi.stubGlobal(
      'Image',
      class {
        onload?: () => void;
        set src(v: string) {
          images.push(decodeURIComponent(v));
          setTimeout(() => this.onload?.());
        }
      },
    );
    tell({ type: 'tool', tool: 'select' });
    pointer('pointerdown', 20, 20);
    pointer('pointerup', 20, 20);
    tell({ type: 'tool', tool: 'text' });
    pointer('pointerdown', 30, 40);
    pointer('pointerup', 30, 40);
    const box = layer().querySelector('[role="textbox"]') as HTMLElement;
    box.textContent = 'Too small';
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    tell({ type: 'capture', id: 'c1' });
    await vi.waitFor(() => expect(last('capture')).toBeTruthy());
    const capture = last('capture')!;
    expect(capture.origin).toBe(ATELIER);
    expect(capture.data).toMatchObject({
      id: 'c1',
      ok: true,
      whole: true,
      image: 'data:image/png;base64,iVBORw0KGgo=',
      notes: ['Too small'],
      elements: [{ selector: '#title', tag: 'h1', text: 'Hello' }],
    });
    // the page (without the overlay, its scripts or its hit areas), then the drawing over it
    const page = images.find((s) => s.includes('foreignObject'))!;
    expect(page).toContain('Some text');
    expect(page).not.toContain('data-craeftware');
    const ink = images.find((s) => !s.includes('foreignObject'))!;
    expect(ink).toContain('Too small');
    expect(ink).not.toContain('data-hit');
    expect(drawn.filter((d) => d.startsWith('drawImage(')).length).toBe(2);
    vi.unstubAllGlobals();
  });
});

describe('the AI’s eyes on the page (D153)', () => {
  const command = async (action: string, args: object = {}) => {
    const id = Math.random().toString(36);
    tell({ type: 'command', id, action, args, agent: 'Claude' });
    return vi.waitFor(() => {
      const r = posts.find((p) => p.data.type === 'result' && p.data.id === id)?.data;
      if (!r) throw new Error('no answer');
      return r;
    });
  };

  it('hears the console’s errors and the requests that failed, without their query', async () => {
    expect((await command('logs')).data).toBe('No errors.');
    const spoken = vi.spyOn(console, 'error').mockImplementation(() => {});
    spoken.mockRestore();
    console.error('Broken', new Error('no colour'));
    await window.fetch('/api/missing?token=made-up');
    await window.fetch('/api/fine');
    const { data } = await command('logs');
    expect(data).toBe('error: Broken no colour\nfailed: GET /api/missing 404');
  });

  it('waits for a text, or for one to go', async () => {
    const later = document.createElement('p');
    later.textContent = 'Saved';
    setTimeout(() => document.body.append(later), 200);
    expect(await command('wait', { text: 'Saved' })).toMatchObject({ ok: true, data: 'There.' });
    setTimeout(() => later.remove(), 200);
    expect(await command('wait', { text: 'Saved', gone: true })).toMatchObject({ ok: true, data: 'Gone.' });
    expect(await command('wait')).toMatchObject({ ok: false, error: 'Give a text or a selector.' });
  });
});
