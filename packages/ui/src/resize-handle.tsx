/*
 * A panel's edge that resizes it (DECISIONS.md D115): drag it, or focus it and use the arrow keys;
 * a double-click puts the width back. A plain click (no drag) can do something else, such as
 * folding the panel. The width is kept between visits (useStoredWidth). Right-to-left reverses the
 * drag, since the panel's end is on the left there.
 */
import { useCallback, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { cn } from '@frescokit/ui/lib/utils';

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** A width kept in localStorage, within limits. */
export function useStoredWidth(key: string, initial: number, min: number, max: number) {
  const [width, setWidth] = useState(() => {
    const saved = Number(typeof localStorage === 'undefined' ? NaN : localStorage.getItem(key));
    return Number.isFinite(saved) && saved > 0 ? clamp(saved, min, max) : initial;
  });
  const set = useCallback(
    (w: number) => {
      const next = clamp(Math.round(w), min, max);
      setWidth(next);
      localStorage.setItem(key, String(next));
    },
    [key, min, max],
  );
  const reset = useCallback(() => {
    setWidth(initial);
    localStorage.removeItem(key);
  }, [key, initial]);
  return { width, setWidth: set, reset, min, max };
}

export function ResizeHandle({
  width,
  min,
  max,
  onResize,
  onReset,
  onClick,
  label,
  title,
  className,
  edge = 'end',
}: {
  width: number;
  min: number;
  max: number;
  onResize(width: number): void;
  onReset?(): void;
  /** A click without a drag. */
  onClick?(): void;
  label: string;
  title?: string;
  className?: string;
  /** The panel's edge it sits on: on the start edge, dragging towards the start widens it. */
  edge?: 'start' | 'end';
}) {
  const start = useRef<{ x: number; width: number; moved: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);
  const rtl = () => typeof document !== 'undefined' && document.documentElement.dir === 'rtl';

  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = { x: e.clientX, width, moved: false };
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const s = start.current;
    if (!s) return;
    const delta = (e.clientX - s.x) * (rtl() ? -1 : 1) * (edge === 'start' ? -1 : 1);
    if (!s.moved && Math.abs(delta) < 3) return;
    if (!s.moved) {
      s.moved = true;
      setDragging(true);
      // no text selection and one cursor while dragging
      document.body.style.userSelect = 'none';
      document.body.style.cursor = 'col-resize';
    }
    onResize(clamp(s.width + delta, min, max));
  };
  const up = (e: ReactPointerEvent<HTMLDivElement>) => {
    const s = start.current;
    start.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    document.body.style.userSelect = '';
    document.body.style.cursor = '';
    setDragging(false);
    if (s && !s.moved) onClick?.();
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      title={title}
      data-dragging={dragging || undefined}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onDoubleClick={onReset}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 48 : 16;
        const flip = rtl() !== (edge === 'start');
        const towardsEnd = flip ? 'ArrowLeft' : 'ArrowRight';
        const towardsStart = flip ? 'ArrowRight' : 'ArrowLeft';
        if (e.key === towardsEnd) onResize(clamp(width + step, min, max));
        else if (e.key === towardsStart) onResize(clamp(width - step, min, max));
        else if (e.key === 'Home') onResize(min);
        else if (e.key === 'End') onResize(max);
        else if (e.key === 'Enter' && onReset) onReset();
        else return;
        e.preventDefault();
      }}
      className={cn(
        'group/resize absolute inset-y-0 z-20 w-3 cursor-col-resize touch-none outline-none',
        // a hairline that shows on hover, focus and while dragging
        'after:absolute after:inset-y-0 after:start-1/2 after:w-px after:-translate-x-1/2 after:bg-transparent after:transition-colors rtl:after:translate-x-1/2',
        'hover:after:bg-border focus-visible:after:bg-ring data-dragging:after:bg-primary',
        className,
      )}
    />
  );
}
