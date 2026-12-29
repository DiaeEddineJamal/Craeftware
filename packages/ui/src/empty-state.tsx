/*
 * Empty states and loading placeholders (D96, D98).
 * - EmptyState follows Vercel's Geist pattern: an icon, a title, one line, one "verb noun" action.
 * - Skeleton stands in for content whose shape is known (cards, rows, a form); the spinner (loader.tsx, D106)
 *   is for waits without a known shape (AI, generation). Its pulse stops under reduced motion.
 */
import type { ReactNode } from 'react';
import { cn } from '@craeftware/ui/lib/utils';

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-1 rounded-xl border border-dashed px-6 py-14 text-center',
        className,
      )}
    >
      {icon ? (
        <span
          aria-hidden
          className="mb-3 grid size-10 place-items-center rounded-lg border bg-card text-foreground-subtle [&_svg]:size-5"
        >
          {icon}
        </span>
      ) : null}
      <p className="text-sm font-medium">{title}</p>
      {description ? <p className="max-w-sm text-sm text-muted-foreground">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden className={cn('block animate-pulse rounded-md bg-muted', className)} />;
}
