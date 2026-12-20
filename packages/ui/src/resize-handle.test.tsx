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
