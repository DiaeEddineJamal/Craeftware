/*
 * Rare UI: Rail TOC (https://rareui.com/components/railtoc), adapted for Craeftware (D114) as a step
 * rail: a dashed rail through one dot per step, a paper plane that flies to the current step, the rail
 * and dots behind it filled in. Changes: driven by the current step (not by scrolling), a label and a
 * hint per row, our tokens with the plane in the accent, mirrored for right-to-left, and no flight
 * under reduced motion.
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
import { motion, useMotionValue, useMotionValueEvent, useReducedMotion, useSpring, useTransform } from 'motion/react';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@craeftware/ui/lib/utils';

export type RailTocItem = { id: string; label: ReactNode; hint?: ReactNode; depth?: number; disabled?: boolean };

const RAIL_X = 5;
const LABEL_GAP = 16;
const TRAVEL_SPRING = { stiffness: 140, damping: 26, mass: 0.6 };
const TURN_SPRING = { stiffness: 260, damping: 30 };
const PLANE = 'M12 2 20.5 21 12 17.5 3.5 21z';
// the plane is narrower than a dot, so the rail and dots under it are cut away
const PLANE_HOLE = 4;

type Point = { x: number; y: number };
type Geometry = { nodes: Point[]; d: string; width: number; height: number };

function buildPath(nodes: Point[]) {
  const points: Point[] = [{ x: nodes[0]!.x, y: 0 }, nodes[0]!];
  for (let i = 1; i < nodes.length; i++) {
    const from = nodes[i - 1]!;
    const to = nodes[i]!;
    if (from.x !== to.x) {
      const bend = (to.y - from.y) * 0.3;
      points.push({ x: from.x, y: from.y + bend }, { x: to.x, y: to.y - bend });
    }
    points.push(to);
  }
  return points.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ');
}

// the rail only ever runs downward, so y grows along its length
function lengthAtY(path: SVGPathElement, total: number, y: number) {
  let lo = 0;
  let hi = total;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (path.getPointAtLength(mid).y < y) lo = mid;
    else hi = mid;
  }
  return hi;
}

export function RailToc({
  className,
  items,
  active,
  onSelect,
  title,
  indent = 14,
}: {
  className?: string;
  items: RailTocItem[];
  /** The current step's index: the plane flies there. */
  active: number;
  onSelect?(index: number): void;
  title?: ReactNode;
  indent?: number;
}) {
  const reduceMotion = useReducedMotion();
  const maskId = `rail-toc-${useId().replace(/[^\w-]/g, '')}`;
  const listRef = useRef<HTMLUListElement>(null);
  const rowRefs = useRef<(HTMLLIElement | null)[]>([]);
  const pathRef = useRef<SVGPathElement>(null);
  const holeRefs = useRef<(SVGCircleElement | null)[]>([]);
  const [geometry, setGeometry] = useState<Geometry>();
  const [rtl, setRtl] = useState(false);
  const lengths = useRef<number[]>([]);
  const total = useRef(0);
  const placed = useRef(false);
  const facing = useRef<1 | -1>(1);
  const last = useRef(0);

  const target = useMotionValue(0);
  const travel = useSpring(target, TRAVEL_SPRING);
  const distance = reduceMotion ? target : travel;
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const heading = useMotionValue(180);
  const turn = useSpring(heading, TURN_SPRING);
  const filled = useMotionValue(0);
  // right-to-left: the rail is drawn flipped on the start side, so the plane moves the other way
  const planeX = useTransform(x, (v) => (rtl ? -v : v));

  const pose = useCallback(
    (l: number) => {
      const path = pathRef.current;
      const length = total.current;
      if (!path || !length) return;
      const at = path.getPointAtLength(l);
      const behind = path.getPointAtLength(Math.max(0, l - 1));
      const ahead = path.getPointAtLength(Math.min(length, l + 1));
      x.set(at.x);
      y.set(at.y);
      holeRefs.current.forEach((hole) => {
        hole?.setAttribute('cx', `${at.x}`);
        hole?.setAttribute('cy', `${at.y}`);
      });
      const angle =
        (Math.atan2(ahead.y - behind.y, ahead.x - behind.x) * 180) / Math.PI + 90 + (facing.current < 0 ? 180 : 0);
      // unwrapped against the current heading so the turn takes the short way round
      const prev = heading.get();
      heading.set(angle + 360 * Math.round((prev - angle) / 360));
      filled.set(l / length);
    },
    [x, y, heading, filled],
  );
  useMotionValueEvent(distance, 'change', pose);

  const aim = useCallback(() => {
    const next = lengths.current[active] ?? 0;
    // going back up the rail, the plane turns round
    if (next !== last.current) facing.current = next > last.current ? 1 : -1;
    last.current = next;
    target.set(next);
    if (!placed.current) {
      placed.current = true;
      travel.jump(next);
      pose(next);
      turn.jump(heading.get());
    }
  }, [active, target, travel, turn, heading, pose]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || !items.length) return;
    const measure = () => {
      setRtl(getComputedStyle(list).direction === 'rtl');
      const nodes = items.map((item, i) => {
        const row = rowRefs.current[i];
        // the dot sits by the label's first line
        return { x: RAIL_X + (item.depth ?? 0) * indent, y: row ? row.offsetTop + 16 : 0 };
      });
      setGeometry({
        nodes,
        d: buildPath(nodes),
        width: Math.max(...nodes.map((n) => n.x)) + RAIL_X + 4,
        height: list.offsetHeight,
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(list);
    document.fonts?.ready.then(measure).catch(() => {});
    return () => ro.disconnect();
  }, [items, indent]);

  useLayoutEffect(() => {
    const path = pathRef.current;
    if (!path || !geometry) return;
    total.current = path.getTotalLength();
    lengths.current = geometry.nodes.map((n) => lengthAtY(path, total.current, n.y));
    aim();
    pose(distance.get());
  }, [geometry, aim, pose, distance]);

  useEffect(() => {
    if (geometry) aim();
  }, [active, aim, geometry]);

  return (
    <nav
      data-slot="rail-toc"
      aria-label={typeof title === 'string' ? title : undefined}
      className={cn('text-sm [--rail:var(--foreground)]', className)}
    >
      {title ? <p className="mb-4 flex items-center gap-2 font-medium text-foreground">{title}</p> : null}
      <ul ref={listRef} className="relative grid grid-cols-[minmax(0,1fr)] gap-1">
        <div aria-hidden className="pointer-events-none absolute inset-0">
          {geometry ? (
            <svg
              className="absolute start-0 top-0 overflow-visible rtl:-scale-x-100"
              width={geometry.width}
              height={geometry.height}
            >
              <linearGradient
                id={`${maskId}-fade`}
                gradientUnits="userSpaceOnUse"
                x1={0}
                y1={0}
                x2={0}
                y2={geometry.nodes[0]!.y - 4}
              >
                <stop offset="0" stopColor="black" />
                <stop offset="1" stopColor="white" />
              </linearGradient>
              <mask
                id={maskId}
                maskUnits="userSpaceOnUse"
                x={-8}
                y={-8}
                width={geometry.width + 16}
                height={geometry.height + 16}
              >
                <rect
                  x={-8}
                  y={-8}
                  width={geometry.width + 16}
                  height={geometry.height + 16}
                  fill={`url(#${maskId}-fade)`}
                />
                {geometry.nodes.map((node, i) => (
                  <circle key={i} cx={node.x} cy={node.y} r={4} fill="black" />
                ))}
                <circle ref={(el) => void (holeRefs.current[0] = el)} r={PLANE_HOLE} fill="black" />
              </mask>
              <mask
                id={`${maskId}-nodes`}
                maskUnits="userSpaceOnUse"
                x={-8}
                y={-8}
                width={geometry.width + 16}
                height={geometry.height + 16}
              >
                <rect x={-8} y={-8} width={geometry.width + 16} height={geometry.height + 16} fill="white" />
                <circle ref={(el) => void (holeRefs.current[1] = el)} r={PLANE_HOLE} fill="black" />
              </mask>
              <g mask={`url(#${maskId})`}>
                <path
                  ref={pathRef}
                  d={geometry.d}
                  fill="none"
                  strokeWidth="1.25"
                  strokeDasharray="2 5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="stroke-foreground/25"
                />
                <motion.path
                  d={geometry.d}
                  fill="none"
                  strokeWidth="1.25"
                  strokeLinejoin="round"
                  className="stroke-foreground/60"
                  style={{ pathLength: filled }}
                />
              </g>
              <g mask={`url(#${maskId}-nodes)`}>
                {geometry.nodes.map((node, i) => (
                  <circle
                    key={items[i]?.id ?? i}
                    cx={node.x}
                    cy={node.y}
                    r={i <= active ? 3 : 3.25}
                    strokeWidth="1.25"
                    className={cn(
                      'transition-[fill,stroke] duration-200',
                      i <= active ? 'fill-foreground/60 stroke-foreground/60' : 'fill-transparent stroke-foreground/30',
                    )}
                  />
                ))}
              </g>
            </svg>
          ) : null}
          {geometry ? (
            <motion.div
              className="absolute start-0 top-0 -ms-2 -mt-2 size-4 text-primary"
              style={{ x: planeX, y, rotate: reduceMotion ? heading : turn }}
            >
              <svg viewBox="0 0 24 24" className="size-4 overflow-visible">
                <path d={PLANE} fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
              </svg>
            </motion.div>
          ) : null}
        </div>
        {items.map((item, i) => {
          const current = i === active;
          return (
            <li key={item.id} ref={(el) => void (rowRefs.current[i] = el)}>
              <button
                type="button"
                disabled={item.disabled}
                onClick={() => onSelect?.(i)}
                aria-current={current ? 'step' : undefined}
                className={cn(
                  'block w-full rounded-md py-1.5 pe-2 text-start transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed',
                  current ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
                style={{ paddingInlineStart: RAIL_X + (item.depth ?? 0) * indent + LABEL_GAP }}
              >
                <span className={cn('block truncate leading-5', current && 'font-medium')}>{item.label}</span>
                {item.hint ? (
                  <span className="mt-0.5 block truncate text-xs leading-4 text-foreground-subtle">{item.hint}</span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
