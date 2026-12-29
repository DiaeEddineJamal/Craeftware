/* Small parts beUI has none of: a separator and a keyboard key. */
import type { HTMLAttributes } from 'react';
import { cn } from '@craeftware/ui/lib/utils';

export function Separator({
  orientation = 'horizontal',
  className,
}: {
  orientation?: 'horizontal' | 'vertical';
  className?: string;
}) {
  return (
    <span
      role="separator"
      aria-orientation={orientation}
      className={cn('shrink-0 bg-border', orientation === 'vertical' ? 'w-px self-stretch' : 'h-px w-full', className)}
    />
  );
}

export function Kbd({ className, ...rest }: HTMLAttributes<HTMLElement>) {
  return (
    <kbd
      className={cn(
        'pointer-events-none inline-flex h-5 items-center gap-1 rounded-sm border bg-muted px-1.5 font-mono text-[11px] text-muted-foreground shadow-[inset_0_-1px_0_var(--border-strong)]',
        className,
      )}
      {...rest}
    />
  );
}
