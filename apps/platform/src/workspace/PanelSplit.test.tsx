/* The browser over the terminal (D118): the handle between them shares the height, kept for next time. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { newQueryClient, Providers } from '@/App';
import { BOTTOM_MIN, PanelSplit, SPLIT_INITIAL, SPLIT_KEY, TOP_MIN } from './PanelSplit';

function mount() {
  localStorage.setItem('fk-platform-locale', 'en');
  render(
    <Providers client={newQueryClient()}>
      <PanelSplit top={<div>page</div>} bottom={<div className="xterm">terminal</div>} />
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

  it('follows a drag, and the page and terminal stop taking the pointer meanwhile', () => {
    const { handle, bottom } = mount();
    const box = bottom.parentElement!;
    fireEvent.pointerDown(handle, { button: 0, clientY: 400, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientY: 300, pointerId: 1 });
    expect(bottom.style.blockSize).toBe(`${SPLIT_INITIAL + 100}px`);
    expect(box.hasAttribute('data-resizing')).toBe(true);
    expect(box.className).toContain('[&_iframe]:pointer-events-none');
    expect(box.className).toContain('[&_.xterm]:pointer-events-none');
    fireEvent.pointerUp(handle, { clientY: 300, pointerId: 1 });
    expect(box.hasAttribute('data-resizing')).toBe(false);
    expect(localStorage.getItem(SPLIT_KEY)).toBe(String(SPLIT_INITIAL + 100));
  });
});
