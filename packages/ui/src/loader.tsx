/*
 * The loader (D106): a plain 12-bar spinner, as Vercel's Geist draws it, in the muted text colour.
 * It replaces the thinking orbs, which read as "the AI is thinking" rather than "loading". The bars
 * fade round the circle; under prefers-reduced-motion they hold still, shaded the same way. Shown
 * only after a short wait, so quick loads never flash it.
 */
import { useEffect, useState } from 'react';
import { useMessages } from '@craeftware/ui/lib/i18n';
import { cn } from '@craeftware/ui/lib/utils';

const messages = { loading: 'Loading…' };
const BARS = 12;

/** The spinner alone, for a button or a row; `size` in px. */
export function Spinner({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <span
      aria-hidden
      data-slot="spinner"
      className={cn('relative inline-block shrink-0 text-muted-foreground', className)}
      style={{ width: size, height: size }}
    >
      {Array.from({ length: BARS }, (_, i) => (
        <span
          key={i}
          // each bar hangs from the top centre and turns round the middle of the box
          className="absolute top-0 h-[28%] w-[9%] rounded-full bg-current [transform-origin:50%_178%] motion-safe:animate-[fk-spinner_1s_linear_infinite]"
          style={{
            // centred on the box (symmetric, so the same in both reading directions)
            left: '45.5%',
            rotate: `${i * (360 / BARS)}deg`,
            animationDelay: `${(i - BARS) / BARS}s`,
            // the still frame under reduced motion: the same fade, frozen
            opacity: 0.15 + (0.85 * i) / (BARS - 1),
          }}
        />
      ))}
    </span>
  );
}

export function Loader({ fullscreen = false, className }: { fullscreen?: boolean; className?: string }) {
  const t = useMessages('loader', messages);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setShown(true), 200);
    return () => clearTimeout(id);
  }, []);
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn('flex items-center justify-center', fullscreen && 'min-h-svh', className)}
    >
      {shown ? <Spinner /> : null}
      <span className="sr-only">{t('loading')}</span>
    </div>
  );
}
