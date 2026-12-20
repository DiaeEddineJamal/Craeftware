/*
 * Grid reveal (FrescoKit, D123): a grid of tiles covers an image while the AI makes it, their shade
 * rolling corner to corner; once the image is there the tiles step away along the diagonal and show it.
 *
 * Written for FrescoKit as a stand-in for Rare UI's Grid Reveal (https://www.rareui.com/components/gridreveal):
 * on 2026-12-20 rareui.com answered every request (page and registry) with a 429 bot challenge, so its
 * source could not be read and none of it is copied here. TODO(frescokit): swap in Rare UI's file, with
 * its licence notice (D99), once its source can be fetched.
 *
 * Motion (BRIEF §4.3): the reveal ends within 300 ms; under prefers-reduced-motion the tiles neither
 * roll nor step away, they are simply gone once the image is there.
 */
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { cn } from '@frescokit/ui/lib/utils';

/** Each tile's fade, and the longest delay before one starts: together under 300 ms. */
export const GRID_REVEAL_TILE_MS = 160;
export const GRID_REVEAL_SPREAD_MS = 120;

const REDUCE = '(prefers-reduced-motion: reduce)';

/** Whether the person asked for less motion, following the setting while mounted. */
export function usePrefersReducedMotion(): boolean {
  const query = () => typeof window !== 'undefined' && !!window.matchMedia?.(REDUCE).matches;
  const [reduce, setReduce] = useState(query);
  useEffect(() => {
    const list = window.matchMedia?.(REDUCE);
    if (!list) return;
    const change = () => setReduce(list.matches);
    list.addEventListener?.('change', change);
    return () => list.removeEventListener?.('change', change);
  }, []);
  return reduce;
}

export interface GridRevealProps {
  /** The image (or any media). Hidden under the tiles until `revealed`. */
  children?: ReactNode;
  /** True once the media is there: the tiles step away. */
  revealed: boolean;
  /** Tiles across and down. */
  columns?: number;
  rows?: number;
  /** Room kept before the media has a size of its own (while it is being made). */
  aspectRatio?: CSSProperties['aspectRatio'];
  /** Spoken while the tiles cover the frame (it is then an image being made). */
  label?: string;
  className?: string;
}

export function GridReveal({
  children,
  revealed,
  columns = 8,
  rows = 6,
  aspectRatio,
  label,
  className,
}: GridRevealProps) {
  const reduce = usePrefersReducedMotion();
  const diagonal = Math.max(1, columns + rows - 2);
  const showTiles = !(revealed && reduce);
  return (
    <div
      data-slot="grid-reveal"
      data-state={revealed ? 'revealed' : 'covered'}
      data-motion={reduce ? 'reduced' : 'full'}
      aria-busy={!revealed}
      {...(!revealed && label ? { role: 'img', 'aria-label': label } : {})}
      style={aspectRatio ? { aspectRatio } : undefined}
      className={cn('relative isolate overflow-hidden rounded-2xl bg-muted', className)}
    >
      {children}
      {showTiles ? (
        <div
          aria-hidden
          data-slot="grid-reveal-tiles"
          className="pointer-events-none absolute inset-0 grid"
          style={{ gridTemplateColumns: `repeat(${columns}, 1fr)`, gridTemplateRows: `repeat(${rows}, 1fr)` }}
        >
          {Array.from({ length: columns * rows }, (_, i) => {
            const step = (i % columns) + Math.floor(i / columns);
            return (
              <span
                key={i}
                data-slot="grid-reveal-tile"
                className="relative bg-muted transition-opacity ease-out motion-reduce:transition-none"
                style={{
                  opacity: revealed ? 0 : 1,
                  transitionDuration: reduce ? '0ms' : `${GRID_REVEAL_TILE_MS}ms`,
                  transitionDelay:
                    reduce || !revealed ? '0ms' : `${Math.round((step / diagonal) * GRID_REVEAL_SPREAD_MS)}ms`,
                }}
              >
                {!revealed && !reduce ? (
                  <span
                    className="fk-grid-tile absolute inset-px rounded-[3px] bg-foreground/[0.07]"
                    style={{ animationDelay: `${step * 90}ms` }}
                  />
                ) : !revealed ? (
                  <span className="absolute inset-px rounded-[3px] bg-foreground/[0.05]" />
                ) : null}
              </span>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
