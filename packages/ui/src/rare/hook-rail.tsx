/*
 * Rare UI: Hook sidebar (https://rareui.com), adapted for Craeftware (D99) as a section rail: a dashed
 * line that hooks into the active row, following the section in view. Changes: no router, our tokens,
 * the accent from --primary, logical positions and a mirrored corner for right-to-left, and a spring
 * that settles without overshoot (BRIEF §4.3).
 *
 * Copyright (c) 2026 Swami Malode
 * MIT + Commons Clause License Condition v1.0 + Attribution. Permission is granted to use, copy,
 * modify, merge, publish and distribute the Software as part of an application, website or product.
 * The copyright notice and this permission notice shall be included in all copies or substantial
 * portions of the Software. Any project that ships any part of the Software must credit Rare UI with
 * a visible link to https://rareui.com (Craeftware: Settings → About). You may not sell, sublicense or
 * redistribute the components themselves, alone, in a bundle, or as a ported version. THE SOFTWARE
 * IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.
 */
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@craeftware/ui/lib/utils';

const CORNER = 6;
const DASH = 'repeating-linear-gradient(to top, transparent 0 2px, currentColor 2px 4px)';

function Rail({
  from = 0,
  y,
  visible,
  className,
}: {
  from?: number;
  y: number | null;
  visible: boolean;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const travel = reduced ? { duration: 0 } : { type: 'spring' as const, stiffness: 420, damping: 40, mass: 0.7 };
  return (
    <motion.span
      aria-hidden
      initial={false}
      animate={{ opacity: visible && y !== null ? 1 : 0 }}
      transition={reduced ? { duration: 0 } : { duration: 0.15 }}
      className={cn('pointer-events-none absolute inset-0', className)}
    >
      <motion.span
        initial={false}
        animate={{ top: from, height: Math.max(0, (y ?? 0) - CORNER - from) }}
        transition={travel}
        style={{ backgroundImage: DASH }}
        className="absolute start-0.5 w-px"
      />
      <motion.svg
        initial={false}
        animate={{ top: (y ?? 0) - CORNER }}
        transition={travel}
        width="12"
        height="7"
        viewBox="0 0 12 7"
        fill="none"
        className="absolute start-0.5 rtl:-scale-x-100"
      >
        <path d="M0.5 0a6 6 0 0 0 6 6H12" stroke="currentColor" strokeDasharray="2 2" />
      </motion.svg>
    </motion.span>
  );
}

export type HookRailItem = { key: string; label: ReactNode; className?: string; disabled?: boolean };

export function HookRail({
  items,
  active,
  onSelect,
  label,
  className,
}: {
  items: HookRailItem[];
  active: number;
  onSelect(index: number): void;
  /** The list's accessible name. */
  label: string;
  className?: string;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLElement | null)[]>([]);
  const [centers, setCenters] = useState<number[]>([]);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const measure = () => setCenters(itemRefs.current.map((el) => (el ? el.offsetTop + el.offsetHeight / 2 : 0)));
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, [items.length]);

  const activeY = active < 0 ? null : (centers[active] ?? null);
  const hoverY = hover === null ? null : (centers[hover] ?? null);
  // above the active row the accent line already covers the span, so draw only the corner
  const hoverFrom =
    activeY !== null && hoverY !== null && hoverY <= activeY ? Math.max(0, hoverY - CORNER) : (activeY ?? 0);

  return (
    <nav aria-label={label} className={cn('flex flex-col', className)}>
      <div ref={listRef} onMouseLeave={() => setHover(null)} className="relative flex flex-col gap-0.5">
        <Rail from={hoverFrom} y={hoverY} visible={hover !== null && hover !== active} className="text-foreground/30" />
        <Rail y={activeY} visible={activeY !== null} className="text-primary" />
        {items.map((item, index) => {
          const on = index === active;
          return (
            <button
              key={item.key}
              ref={(el) => {
                itemRefs.current[index] = el;
              }}
              type="button"
              aria-current={on ? 'true' : undefined}
              onMouseEnter={() => setHover(index)}
              onFocus={() => setHover(index)}
              disabled={item.disabled}
              onClick={() => onSelect(index)}
              className={cn(
                'rounded-md py-1.5 pe-2 ps-5 text-start text-[13px] outline-none transition-colors duration-150 motion-reduce:transition-none',
                'focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
                on ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                item.className,
              )}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
