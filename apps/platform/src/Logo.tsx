/*
 * Cræftware's mark (DECISIONS.md D215): the æ of its name as a printer's letter, redrawn with straight cuts. One heavy
 * even stroke in the text colour, and the bar of the e inlaid in the terracotta accent. Flat, no gradient or glow, and
 * never mirrored: it is a letter. `mono` draws it whole in the current colour, for a surface in another colour such as
 * the credentials card (D125). `small` is for 24 px and under: the same letter on whole pixels.
 */
import { cn } from '@craeftware/ui/lib/utils';

export function Logo({
  className,
  mono = false,
  small = false,
  moving = false,
}: {
  className?: string;
  mono?: boolean;
  small?: boolean;
  /** The bar is cut again and again, while something starts: the splash's, for that rare moment. */
  moving?: boolean;
}) {
  const ink = mono ? 'text-current' : 'text-foreground';
  const bar = mono ? 'text-current' : 'text-primary';
  if (small)
    return (
      <svg viewBox="0 0 16 16" aria-hidden className={className}>
        <path className={bar} fill="currentColor" d="M8.5 8.3 13.2 6v2.2l-4.7 2.4z" />
        <path
          className={ink}
          fill="currentColor"
          fillRule="evenodd"
          d="m1 5 4-4 3 3 3-3 4 4v2.4l-2 1V5.8l-2-2-2 2v4.4l2 2 2.6-2.6L15 11l-4 4-3-3-3 3-4-4V8.4l6-2.5v-.1l-2-2-2.6 2.6zm2 4.7v.5l2 2 2-2V8z"
        />
      </svg>
    );
  return (
    <svg viewBox="0 0 64 64" aria-hidden className={cn(moving && 'fk-mark-anim', className)} fill="none">
      <path data-bar className={bar} stroke="currentColor" strokeWidth="6" pathLength={1} d="M34 35.36 53.5 24.28" />
      {/* over the bar, whose ends it hides */}
      <g className={ink} stroke="currentColor" strokeMiterlimit="6">
        <path strokeWidth="9.5" d="M8 19 18.5 9 32 19v27" />
        <path strokeWidth="8.5" d="M32 27.5 12.5 36v11l8 8L32 45" />
        <path strokeWidth="9" d="M32 19 45 8.5l10 9V20" />
        <path strokeWidth="8.5" d="m32 44 11.5 11L58 42.5" />
        <path fill="currentColor" stroke="none" d="M50.5 19h9v5.3l-9 5.12z" />
      </g>
    </svg>
  );
}
