/* The image viewer (D123): opens full screen, closes with its X or Escape and gives focus back, and a
 * change asked on a marked area leaves as a marked copy and a mask, uploaded as attachments. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newQueryClient, Providers } from '@/App';
import { uploadAttachments } from './Attachments';
import { ImageViewer, type ViewedImage } from './ImageViewer';
import { markedNote, stemOf } from './image-marks';

const IMAGE: ViewedImage = { src: '/api/projects/p/atelier/images/abc.png', name: 'hero.png' };

function Harness({ onRequest }: { onRequest?(text: string, files: File[], note: string): Promise<void> }) {
  const [open, setOpen] = useState<ViewedImage | null>(null);
  return (
    <>
      <button type="button" onClick={() => setOpen(IMAGE)}>
        Open hero.png
      </button>
      <ImageViewer image={open} onClose={() => setOpen(null)} onRequest={onRequest} />
    </>
  );
}

function mount(onRequest?: (text: string, files: File[], note: string) => Promise<void>) {
  localStorage.setItem('fk-platform-locale', 'en');
  render(
    <Providers client={newQueryClient()}>
      <Harness onRequest={onRequest} />
    </Providers>,
  );
  const trigger = screen.getByRole('button', { name: 'Open hero.png' });
  trigger.focus();
  fireEvent.click(trigger);
  return trigger;
}

// happy-dom has no 2D canvas: a context that accepts every call, and PNGs of a few bytes
const drawn: string[] = [];
beforeEach(() => {
  drawn.length = 0;
  const ctx = new Proxy(
    {},
    {
      get:
        (_t, key) =>
        (...a: unknown[]) =>
          drawn.push(`${String(key)}(${a.length})`),
      set: () => true,
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) {
    cb(new Blob(['png'], { type: 'image/png' }));
  });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the image viewer', () => {
  it('opens full screen and closes with its X, giving focus back to the image', async () => {
    const trigger = mount();
    const dialog = await screen.findByRole('dialog', { name: 'hero.png' });
    expect(dialog.className).toContain('inset-0');
    expect(screen.getByRole('img', { name: 'hero.png' }).getAttribute('src')).toBe(IMAGE.src);
    // focus is inside while it is open
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it('closes with Escape', async () => {
    const trigger = mount();
    const dialog = await screen.findByRole('dialog', { name: 'hero.png' });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it('only shows the image when nothing can take a request', async () => {
    mount();
    await screen.findByRole('dialog');
    expect(screen.queryByRole('toolbar')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('sends a marked area as a marked copy and a mask, with the request', async () => {
    const onRequest = vi.fn(async () => {});
    mount(onRequest);
    await screen.findByRole('dialog');
    const select = screen.getByRole('button', { name: 'Select an area' });
    fireEvent.click(select);
    expect(select.getAttribute('aria-pressed')).toBe('true');

    const svg = screen.getByTestId('image-marks');
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100 }) as DOMRect;
    fireEvent.pointerDown(svg, { button: 0, clientX: 20, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 120, clientY: 60, pointerId: 1 });
    fireEvent.pointerUp(svg, { clientX: 120, clientY: 60, pointerId: 1 });
    const rect = svg.querySelector('rect')!;
    expect(Number(rect.getAttribute('x'))).toBeCloseTo(0.1);
    expect(Number(rect.getAttribute('width'))).toBeCloseTo(0.5);

    // a line drawn too
    fireEvent.click(screen.getByRole('button', { name: 'Draw' }));
    fireEvent.pointerDown(svg, { button: 0, clientX: 10, clientY: 90, pointerId: 2 });
    fireEvent.pointerMove(svg, { clientX: 50, clientY: 80, pointerId: 2 });
    fireEvent.pointerUp(svg, { pointerId: 2 });
    expect(svg.querySelectorAll('polyline')).toHaveLength(1);

    const send = screen.getByRole('button', { name: 'Send the request' });
    expect((send as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByRole('textbox', { name: 'Describe the change' }), {
      target: { value: 'make the sky orange' },
    });
    fireEvent.click(send);

    await waitFor(() => expect(onRequest).toHaveBeenCalledTimes(1));
    const [text, files, note] = onRequest.mock.calls[0] as unknown as [string, File[], string];
    // the person's words alone; what the pictures are goes apart, for the AI only (review fix D128)
    expect(text).toBe('make the sky orange');
    expect(note).toBe(markedNote('hero.png', true));
    expect(note).toMatch(/hero-marked\.png.*hero-mask\.png/s);
    expect(files.map((f) => [f.name, f.type])).toEqual([
      ['hero-marked.png', 'image/png'],
      ['hero-mask.png', 'image/png'],
    ]);
    // the marks were drawn on both: the rectangle and the line
    expect(drawn.filter((x) => x.startsWith('rect(')).length).toBe(2);
    expect(drawn.filter((x) => x.startsWith('lineTo(')).length).toBe(2);
    // sent: the viewer closes
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('undoes and clears marks; without marks, only the copy goes', async () => {
    const onRequest = vi.fn(async () => {});
    mount(onRequest);
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Select an area' }));
    const svg = screen.getByTestId('image-marks');
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect;
    fireEvent.pointerDown(svg, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 50, clientY: 50, pointerId: 1 });
    fireEvent.pointerUp(svg, { pointerId: 1 });
    expect(svg.querySelectorAll('rect')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Undo the last mark' }));
    expect(svg.querySelectorAll('rect')).toHaveLength(0);

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'warmer colours' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send the request' }));
    await waitFor(() => expect(onRequest).toHaveBeenCalledTimes(1));
    const [text, files, note] = onRequest.mock.calls[0] as unknown as [string, File[], string];
    expect(text).toBe('warmer colours');
    expect(note).toBe(markedNote('hero.png', false));
    expect(files.map((f) => f.name)).toEqual(['hero-marked.png']);
  });
});

describe('a request that fails', () => {
  it('keeps the viewer open with its marks and words, and says why (review fix D128)', async () => {
    const onRequest = vi.fn(async () => {
      throw new Error('ai_unavailable');
    });
    mount(onRequest);
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Select an area' }));
    const svg = screen.getByTestId('image-marks');
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect;
    fireEvent.pointerDown(svg, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 50, clientY: 50, pointerId: 1 });
    fireEvent.pointerUp(svg, { pointerId: 1 });
    const field = screen.getByRole('textbox', { name: 'Describe the change' }) as HTMLTextAreaElement;
    fireEvent.change(field, { target: { value: 'warmer colours' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send the request' }));
    await waitFor(() => expect(onRequest).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect((screen.getByRole('button', { name: 'Send the request' }) as HTMLButtonElement).disabled).toBe(false),
    );
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(svg.querySelectorAll('rect')).toHaveLength(1);
    expect(field.value).toBe('warmer colours');
  });
});

describe('the marked copy as an attachment', () => {
  it('is uploaded to the project like any attached file, with a preview', async () => {
    const fetch = vi.fn(async (url: string, init: RequestInit) => {
      const name = new URL(url, 'http://x').searchParams.get('name')!;
      return new Response(JSON.stringify({ upload: `u-${name}`, name, size: (init.body as File).size }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetch);
    const made = URL.createObjectURL;
    URL.createObjectURL = () => 'blob:preview';
    const file = new File(['png'], 'hero-marked.png', { type: 'image/png' });
    const added = await uploadAttachments('p1', [file]).finally(() => (URL.createObjectURL = made));
    expect(fetch).toHaveBeenCalledWith(
      '/api/projects/p1/atelier/uploads?name=hero-marked.png',
      expect.objectContaining({ method: 'POST', body: file }),
    );
    expect(added).toEqual([
      { kind: 'file', name: 'hero-marked.png', upload: 'u-hero-marked.png', size: 3, preview: 'blob:preview' },
    ]);
  });

  it('hands over each file as it is up, so one failing later does not lose the earlier ones (D128)', async () => {
    const fetch = vi.fn(async (url: string) => {
      const name = new URL(url, 'http://x').searchParams.get('name')!;
      if (name === 'big.zip')
        return new Response(JSON.stringify({ error: 'upload_too_big' }), {
          status: 413,
          headers: { 'content-type': 'application/json' },
        });
      return new Response(JSON.stringify({ upload: `u-${name}`, name, size: 1 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetch);
    const each: string[] = [];
    const files = ['a.txt', 'b.txt', 'big.zip', 'c.txt'].map((n) => new File(['x'], n, { type: 'text/plain' }));
    await expect(uploadAttachments('p1', files, (a) => each.push((a as { name: string }).name))).rejects.toThrow();
    expect(each).toEqual(['a.txt', 'b.txt']);
  });

  it('is named after the image', () => {
    expect(stemOf('public/img/Hero Shot.webp')).toBe('Hero-Shot');
    expect(stemOf('.png')).toBe('image');
  });
});
