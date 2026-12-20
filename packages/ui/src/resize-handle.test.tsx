/* The resize handle (D115): keyboard steps within limits, the width kept, a reset, a click. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ResizeHandle, useStoredWidth } from './resize-handle';

function Panel({ onClick }: { onClick?(): void }) {
  const w = useStoredWidth('test-width', 240, 200, 300);
  return (
    <ResizeHandle
      width={w.width}
      min={w.min}
      max={w.max}
      onResize={w.setWidth}
      onReset={w.reset}
      onClick={onClick}
      label="Panel width"
    />
  );
}

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('a resize handle', () => {
  it('steps with the arrow keys, stays within its limits and keeps the width', () => {
    render(<Panel />);
    const handle = screen.getByRole('separator', { name: 'Panel width' });
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(handle.getAttribute('aria-valuenow')).toBe('256');
    expect(localStorage.getItem('test-width')).toBe('256');
    fireEvent.keyDown(handle, { key: 'End' });
    expect(handle.getAttribute('aria-valuenow')).toBe('300');
    fireEvent.keyDown(handle, { key: 'ArrowRight', shiftKey: true });
    expect(handle.getAttribute('aria-valuenow')).toBe('300');
    fireEvent.doubleClick(handle);
    expect(handle.getAttribute('aria-valuenow')).toBe('240');
    expect(localStorage.getItem('test-width')).toBeNull();
  });

  it('comes back at the width it was left at', () => {
    localStorage.setItem('test-width', '280');
    render(<Panel />);
    expect(screen.getByRole('separator').getAttribute('aria-valuenow')).toBe('280');
  });

  it('takes a click without a drag as a click', () => {
    const onClick = vi.fn();
    render(<Panel onClick={onClick} />);
    const handle = screen.getByRole('separator');
    handle.setPointerCapture = () => {};
    handle.hasPointerCapture = () => false;
    fireEvent.pointerDown(handle, { button: 0, clientX: 100, pointerId: 1 });
    fireEvent.pointerUp(handle, { clientX: 101, pointerId: 1 });
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

function Split({ onDragChange }: { onDragChange?(d: boolean): void }) {
  const h = useStoredWidth('test-height', 200, 100, 400);
  return (
    <ResizeHandle
      axis="y"
      edge="start"
      width={h.width}
      min={h.min}
      max={h.max}
      onResize={h.setWidth}
      onReset={h.reset}
      onDragChange={onDragChange}
      label="Terminal height"
    />
  );
}

describe('a resize handle on the vertical axis (D118)', () => {
  afterEach(() => {
    document.documentElement.dir = '';
    document.body.style.cursor = '';
  });

  it('is a flat separator that Up grows and Down shrinks, with Shift, Home, End and Enter', () => {
    render(<Split />);
    const handle = screen.getByRole('separator', { name: 'Terminal height' });
    expect(handle.getAttribute('aria-orientation')).toBe('horizontal');
    expect(handle.getAttribute('aria-valuemin')).toBe('100');
    expect(handle.getAttribute('aria-valuemax')).toBe('400');
    fireEvent.keyDown(handle, { key: 'ArrowUp' });
    expect(handle.getAttribute('aria-valuenow')).toBe('216');
    fireEvent.keyDown(handle, { key: 'ArrowDown', shiftKey: true });
    expect(handle.getAttribute('aria-valuenow')).toBe('168');
    expect(localStorage.getItem('test-height')).toBe('168');
    fireEvent.keyDown(handle, { key: 'Home' });
    expect(handle.getAttribute('aria-valuenow')).toBe('100');
    fireEvent.keyDown(handle, { key: 'End' });
    expect(handle.getAttribute('aria-valuenow')).toBe('400');
    fireEvent.keyDown(handle, { key: 'Enter' });
    expect(handle.getAttribute('aria-valuenow')).toBe('200');
    expect(localStorage.getItem('test-height')).toBeNull();
    // sideways keys do nothing here
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(handle.getAttribute('aria-valuenow')).toBe('200');
  });

  it('does not flip in right-to-left', () => {
    document.documentElement.dir = 'rtl';
    render(<Split />);
    const handle = screen.getByRole('separator');
    fireEvent.keyDown(handle, { key: 'ArrowUp' });
    expect(handle.getAttribute('aria-valuenow')).toBe('216');
  });

  it('follows a drag up and down, with a row cursor, and says when the drag starts and ends', () => {
    document.documentElement.dir = 'rtl';
    const onDragChange = vi.fn();
    render(<Split onDragChange={onDragChange} />);
    const handle = screen.getByRole('separator');
    handle.setPointerCapture = () => {};
    handle.hasPointerCapture = () => false;
    fireEvent.pointerDown(handle, { button: 0, clientX: 50, clientY: 500, pointerId: 1 });
    // a sideways move is not a drag on this axis
    fireEvent.pointerMove(handle, { clientX: 300, clientY: 500, pointerId: 1 });
    expect(onDragChange).not.toHaveBeenCalled();
    fireEvent.pointerMove(handle, { clientX: 50, clientY: 440, pointerId: 1 });
    expect(onDragChange).toHaveBeenLastCalledWith(true);
    expect(document.body.style.cursor).toBe('row-resize');
    expect(handle.getAttribute('aria-valuenow')).toBe('260');
    expect(handle.hasAttribute('data-dragging')).toBe(true);
    fireEvent.pointerMove(handle, { clientY: 900, pointerId: 1 });
    expect(handle.getAttribute('aria-valuenow')).toBe('100');
    fireEvent.pointerUp(handle, { clientY: 900, pointerId: 1 });
    expect(onDragChange).toHaveBeenLastCalledWith(false);
    expect(document.body.style.cursor).toBe('');
    expect(localStorage.getItem('test-height')).toBe('100');
  });
});
