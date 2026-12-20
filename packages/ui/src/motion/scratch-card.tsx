/*
 * Scratch card (FrescoKit, D125): a painted cover over its content that the pointer scratches away;
 * once enough of it is gone the rest fades and the content is shown.
 *
 * Written for FrescoKit as a stand-in for Rare UI's Scratch Card (https://www.rareui.com/components/scratchcard):
 * on 2026-12-20 rareui.com answered every request (page and registry) with a 429 bot challenge, as it
 * did for the Grid Reveal (D123), so its source could not be read and none of it is copied here.
 * TODO(frescokit): swap in Rare UI's file, with its licence notice (D99), once its source can be fetched.
 *
 * Accessibility: while covered, the content is inert and hidden from assistive technology; the caller
 * offers a button that reveals it without scratching (`revealed`), which shows it at once (nothing
 * triggered from the keyboard is animated). Motion (BRIEF §4.3): the last fade is 200 ms; under
 * prefers-reduced-motion there is no cover at all and `onReveal` is called on mount.
 */
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { cn } from '@frescokit/ui/lib/utils';

const REDUCE = '(prefers-reduced-motion: reduce)';
/** The fade once enough is scratched: under 300 ms. */
export const SCRATCH_FADE_MS = 200;
const BRUSH = 34;

const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.(REDUCE).matches;

export function ScratchCard({
  cover,
  label,
  revealed,
  onReveal,
  threshold = 0.45,
  className,
  children,
}: {
  /** The cover's colour (any CSS colour). */
  cover: string;
  /** The hint drawn on the cover, already translated. */
  label: string;
  /** True once the content is shown (scratched, or revealed by the caller). */
  revealed: boolean;
  onReveal(): void;
  /** The share of the cover to scratch before the rest goes. */
  threshold?: number;
  className?: string;
  children: ReactNode;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [reduce] = useState(reducedMotion);
  // set when the cover went by scratching: only then does it fade
  const [scratched, setScratched] = useState(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const moves = useRef(0);
  const onRevealRef = useRef(onReveal);
  useEffect(() => {
    onRevealRef.current = onReveal;
  }, [onReveal]);
  useEffect(() => {
    if (reduce) onRevealRef.current();
  }, [reduce]);

  // paint the cover at the element's size, sharp on dense screens
  useEffect(() => {
    const c = canvas.current;
    if (!c || reduce) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth || 320;
    const h = c.clientHeight || 160;
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = cover;
    ctx.fillRect(0, 0, w, h);
    // a light sheen and fine diagonal hatching, so it reads as a coating rather than a flat block
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1;
    for (let x = -h; x < w; x += 7) {
      ctx.beginPath();
      ctx.moveTo(x, h);
      ctx.lineTo(x + h, 0);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.font = '500 13px Geist, ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.direction = 'inherit';
    ctx.fillText(label, w / 2, h / 2);
  }, [cover, label, reduce]);

  const cleared = (ctx: CanvasRenderingContext2D, c: HTMLCanvasElement) => {
    const data = ctx.getImageData(0, 0, c.width, c.height)?.data;
    if (!data?.length) return 0;
    let clear = 0;
    let all = 0;
    // every 16th pixel is enough to judge the share
    for (let i = 3; i < data.length; i += 64) {
      all++;
      if (data[i] === 0) clear++;
    }
    return all ? clear / all : 0;
  };

  const scratch = (e: PointerEvent<HTMLCanvasElement>) => {
    const c = canvas.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx || revealed) return;
    const box = c.getBoundingClientRect();
    const p = { x: e.clientX - box.left, y: e.clientY - box.top };
    ctx.globalCompositeOperation = 'destination-out';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = BRUSH;
    ctx.beginPath();
    ctx.moveTo((last.current ?? p).x, (last.current ?? p).y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    last.current = p;
    if (++moves.current % 6 === 0 && cleared(ctx, c) >= threshold) {
      setScratched(true);
      onRevealRef.current();
    }
  };

  return (
    <div data-slot="scratch-card" className={cn('relative isolate', className)}>
      <div inert={!revealed} aria-hidden={!revealed || undefined}>
        {children}
      </div>
      {reduce ? null : (
        <canvas
          ref={canvas}
          data-slot="scratch-card-cover"
          aria-hidden
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture?.(e.pointerId);
            last.current = null;
            scratch(e);
          }}
          onPointerMove={(e) => {
            if (e.buttons & 1 || e.pointerType === 'touch') scratch(e);
          }}
          onPointerUp={() => (last.current = null)}
          style={{ transitionDuration: `${SCRATCH_FADE_MS}ms` }}
          className={cn(
            'absolute inset-0 size-full touch-none cursor-grab rounded-[inherit] active:cursor-grabbing',
            revealed && (scratched ? 'pointer-events-none opacity-0 transition-opacity ease-out' : 'hidden'),
          )}
        />
      )}
    </div>
  );
}
