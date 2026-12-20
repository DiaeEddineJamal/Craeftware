/*
 * The right panel's browser over its terminal (D118): a flat handle between them shares the height,
 * dragged up and down like the width handle is dragged sideways, or with Up and Down. The terminal's
 * height is kept between visits; both panes keep a usable minimum, and a shorter window squeezes the
 * terminal back within it. While dragging, the browser's page stops taking the pointer, so the drag
 * never gets lost in its frame (the handle holds the pointer over the terminal's own elements).
 *
 * The panel renders this whenever either pane is open, with the pane that is closed as null: each pane
 * keeps its place in the tree, so opening or closing one never remounts the other (the browser keeps its
 * page, the terminal keeps its shells).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ResizeHandle, useStoredSize } from '@frescokit/ui/resize-handle';
import { cn } from '@frescokit/ui/lib/utils';
import { useI18n } from '@/i18n/i18n';

export const SPLIT_KEY = 'fk-atelier-terminal-height';
/** The terminal's height when none is kept, and the least each pane keeps. */
export const SPLIT_INITIAL = 280;
export const TOP_MIN = 120;
export const BOTTOM_MIN = 96;

export function PanelSplit({ top, bottom }: { top: ReactNode | null; bottom: ReactNode | null }) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const size = useStoredSize(SPLIT_KEY, SPLIT_INITIAL, BOTTOM_MIN, 4000);
  const [dragging, setDragging] = useState(false);
  // the panel's own height, followed as the window changes (the window's until it is measured)
  const [room, setRoom] = useState(() => (typeof window === 'undefined' ? 800 : window.innerHeight));
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(([entry]) => {
      const h = entry?.contentRect.height ?? 0;
      if (h > 0) setRoom(h);
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const both = top != null && bottom != null;
  const max = Math.max(BOTTOM_MIN, room - TOP_MIN);
  const height = Math.min(Math.max(size.width, BOTTOM_MIN), max);
  return (
    <div
      ref={box}
      data-resizing={dragging || undefined}
      className={cn(
        'flex min-h-0 flex-1 flex-col',
        // the page's frame under the pointer would swallow the drag
        dragging && '[&_iframe]:pointer-events-none',
      )}
    >
      <div
        className={cn('flex min-h-0 flex-1 flex-col', top == null && 'hidden')}
        style={both ? { minBlockSize: TOP_MIN } : undefined}
      >
        {top}
      </div>
      <div
        data-testid="panel-split-bottom"
        className={cn('relative flex flex-col', both ? 'shrink-0' : 'min-h-0 flex-1', bottom == null && 'hidden')}
        style={both ? { blockSize: height } : undefined}
      >
        {both ? (
          <ResizeHandle
            axis="y"
            edge="start"
            width={height}
            min={BOTTOM_MIN}
            max={max}
            onResize={size.setWidth}
            onReset={size.reset}
            onDragChange={setDragging}
            label={t('term_resize')}
            title={t('term_resize_hint')}
            className="top-0 -translate-y-1/2"
          />
        ) : null}
        {bottom}
      </div>
    </div>
  );
}
