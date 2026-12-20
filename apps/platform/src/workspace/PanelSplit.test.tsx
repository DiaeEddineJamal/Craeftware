/* The browser over the terminal (D118): the handle between them shares the height, kept for next time,
 * and opening or closing one pane never remounts the other. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newQueryClient, Providers } from '@/App';
import { AttachmentsProvider } from './Attachments';
import { BrowserPanel } from './Browser';
import { BOTTOM_MIN, PanelSplit, SPLIT_INITIAL, SPLIT_KEY, TOP_MIN } from './PanelSplit';
import { TerminalDock } from './Terminal';

function mount() {
  localStorage.setItem('fk-platform-locale', 'en');
  render(
    <Providers client={newQueryClient()}>
      <PanelSplit top={<div>page</div>} bottom={<div>terminal</div>} />
    </Providers>,
  );
  const handle = screen.getByRole('separator', { name: 'Terminal height' });
  handle.setPointerCapture = () => {};
  handle.hasPointerCapture = () => false;
  return { handle, bottom: screen.getByTestId('panel-split-bottom') };
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.style.cursor = '';
  document.body.style.userSelect = '';
});

describe('the right panel split', () => {
  it('gives the terminal the height the keys choose, and keeps it', () => {
    const { handle, bottom } = mount();
    expect(handle.getAttribute('aria-orientation')).toBe('horizontal');
    expect(handle.getAttribute('title')).toMatch(/double-click/);
    expect(bottom.style.blockSize).toBe(`${SPLIT_INITIAL}px`);
    fireEvent.keyDown(handle, { key: 'ArrowUp' });
    expect(bottom.style.blockSize).toBe(`${SPLIT_INITIAL + 16}px`);
    expect(localStorage.getItem(SPLIT_KEY)).toBe(String(SPLIT_INITIAL + 16));
    fireEvent.keyDown(handle, { key: 'Home' });
    expect(bottom.style.blockSize).toBe(`${BOTTOM_MIN}px`);
    // the browser keeps its minimum: the terminal stops short of the panel's height
    fireEvent.keyDown(handle, { key: 'End' });
    expect(bottom.style.blockSize).toBe(`${window.innerHeight - TOP_MIN}px`);
    fireEvent.doubleClick(handle);
    expect(bottom.style.blockSize).toBe(`${SPLIT_INITIAL}px`);
    expect(localStorage.getItem(SPLIT_KEY)).toBeNull();
  });

  it('comes back at the height it was left at, within the room there is', () => {
    localStorage.setItem(SPLIT_KEY, '5000');
    const { bottom } = mount();
    expect(bottom.style.blockSize).toBe(`${window.innerHeight - TOP_MIN}px`);
  });

  it('follows a drag, and the page stops taking the pointer meanwhile', () => {
    const { handle, bottom } = mount();
    const box = bottom.parentElement!;
    fireEvent.pointerDown(handle, { button: 0, clientY: 400, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientY: 300, pointerId: 1 });
    expect(bottom.style.blockSize).toBe(`${SPLIT_INITIAL + 100}px`);
    expect(box.hasAttribute('data-resizing')).toBe(true);
    expect(box.className).toContain('[&_iframe]:pointer-events-none');
    fireEvent.pointerUp(handle, { clientY: 300, pointerId: 1 });
    expect(box.hasAttribute('data-resizing')).toBe(false);
    expect(localStorage.getItem(SPLIT_KEY)).toBe(String(SPLIT_INITIAL + 100));
  });

  it('squeezes the terminal back when the panel itself is shorter than the window', () => {
    let report: ((entries: { contentRect: { height: number } }[]) => void) | null = null;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: typeof report) {
          report = cb;
        }
        observe() {}
        disconnect() {}
      },
    );
    localStorage.setItem(SPLIT_KEY, '400');
    const { bottom } = mount();
    expect(bottom.style.blockSize).toBe('400px');
    act(() => report!([{ contentRect: { height: 300 } }]));
    expect(bottom.style.blockSize).toBe(`${300 - TOP_MIN}px`);
    // never under the terminal's own minimum, however short the panel
    act(() => report!([{ contentRect: { height: 150 } }]));
    expect(bottom.style.blockSize).toBe(`${BOTTOM_MIN}px`);
  });

  it('keeps the browser and the terminal mounted when the other opens or closes', async () => {
    localStorage.setItem('fk-platform-locale', 'en');
    const posts: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith('/terminals') && init?.method === 'POST') posts.push(url);
        const body = url.endsWith('/terminals') ? { id: `t${posts.length}`, cwd: '.', title: 'shell' } : {};
        return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
      }),
    );
    vi.stubGlobal(
      'EventSource',
      class {
        onmessage = null;
        close() {}
      },
    );
    let set: (s: { browser: boolean; terminal: boolean }) => void = () => {};
    function Panel() {
      const [open, setOpen] = useState({ browser: false, terminal: true });
      set = setOpen;
      return (
        <PanelSplit
          top={
            open.browser ? (
              <BrowserPanel projectId="p1" expanded={false} onExpand={() => {}} onClose={() => {}} />
            ) : null
          }
          bottom={open.terminal ? <TerminalDock projectId="p1" onClose={() => {}} /> : null}
        />
      );
    }
    render(
      <Providers client={newQueryClient()}>
        <AttachmentsProvider>
          <Panel />
        </AttachmentsProvider>
      </Providers>,
    );
    await waitFor(() => expect(posts).toHaveLength(1));
    const shell = screen.getByRole('region', { name: 'Terminal' });
    expect(screen.queryByRole('separator', { name: 'Terminal height' })).toBeNull();
    // the browser opens over the terminal: the same terminal, no second shell
    act(() => set({ browser: true, terminal: true }));
    await screen.findByRole('region', { name: 'Browser' });
    expect(screen.getByRole('separator', { name: 'Terminal height' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Terminal' })).toBe(shell);
    // the browser closes: still the same terminal
    act(() => set({ browser: false, terminal: true }));
    expect(screen.getByRole('region', { name: 'Terminal' })).toBe(shell);
    // with the browser open, the terminal closing and opening leaves the browser as it was
    act(() => set({ browser: true, terminal: true }));
    const browser = await screen.findByRole('region', { name: 'Browser' });
    act(() => set({ browser: true, terminal: false }));
    expect(screen.getByRole('region', { name: 'Browser' })).toBe(browser);
    expect(posts).toHaveLength(1);
  });
});
