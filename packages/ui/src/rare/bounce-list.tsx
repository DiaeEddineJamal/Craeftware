/*
 * Rare UI: Bounce sidebar (https://rareui.com), adapted for Craeftware (D100) as a section list: a dot
 * that arcs to the chosen row. Changes: no router, rows can hold icons, the dot in the accent
 * (--primary), logical positions for right-to-left, and no arc under reduced motion.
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
import { arc } from 'motion';
import { useAnimate, useReducedMotion } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@craeftware/ui/lib/utils';

export type BounceListItem = { key: string; label: ReactNode };

export function BounceList({
  items,
  active,
  onSelect,
  className,
}: {
  items: BounceListItem[];
  active: number;
  onSelect(index: number): void;
  className?: string;
}) {
  const [dot, animate] = useAnimate<HTMLSpanElement>();
  const itemRefs = useRef<(HTMLLIElement | null)[]>([]);
  const prevY = useRef<number | null>(null);
  const [ready, setReady] = useState(false);
  const reduce = useReducedMotion();
  const SIZE = 6;

  const yOf = (el: HTMLElement) => Math.round(el.offsetTop + el.offsetHeight / 2 - SIZE / 2);

  useLayoutEffect(() => {
    const el = itemRefs.current[active];
    if (!el || !dot.current) return;
    const y = yOf(el);
    animate(dot.current, { y }, { duration: 0 });
    prevY.current = y;
    setReady(true);
    // the first placement only; moves are animated below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = itemRefs.current[active];
    if (!el || !dot.current) return;
    const toY = yOf(el);
    const fromY = prevY.current;
    prevY.current = toY;
    if (fromY === null || fromY === toY) return;
    if (reduce) {
      animate(dot.current, { y: toY }, { duration: 0 });
      return;
    }
    const delta = toY - fromY;
    const path = arc({ strength: Math.min(0.8, 14 / Math.abs(delta)), direction: delta > 0 ? 'ccw' : 'cw' });
    animate(dot.current, { x: 0, y: toY }, { duration: 0.22, ease: 'easeOut', path });
  }, [active, animate, dot, reduce]);

  return (
    <ul className={cn('relative flex flex-col gap-0.5 ps-5', className)}>
      <span
        ref={dot}
        aria-hidden
        className="absolute start-1.5 top-0 rounded-full bg-primary transition-opacity duration-150"
        style={{ width: SIZE, height: SIZE, opacity: ready ? 1 : 0 }}
      />
      {items.map((item, index) => {
        const on = index === active;
        return (
          <li
            key={item.key}
            ref={(el) => {
              itemRefs.current[index] = el;
            }}
          >
            <button
              type="button"
              aria-current={on ? 'page' : undefined}
              onClick={() => onSelect(index)}
              className={cn(
                'flex h-8 w-full items-center gap-2 rounded-md px-2 text-start text-[13px] outline-none transition-colors duration-100',
                'focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4 [&_svg]:shrink-0',
                on ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {item.label}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
