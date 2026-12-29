/*
 * A small set of mutually exclusive choices (content language, status filter, view): buttons with
 * aria-pressed in a labelled group. Not tabs: nothing here owns a panel.
 */
import type { ReactNode } from 'react';
import { cn } from '@craeftware/ui/lib/utils';

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  /** `icon`: shown instead of the label, which stays its name. */
  options: { value: T; label: string; lang?: string; mark?: ReactNode; icon?: ReactNode }[];
  onChange(v: T): void;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn('inline-flex flex-wrap items-center gap-0.5 rounded-lg bg-muted p-0.5', className)}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          lang={o.lang}
          aria-pressed={o.value === value}
          aria-label={o.icon ? o.label : undefined}
          title={o.icon ? o.label : undefined}
          onClick={() => onChange(o.value)}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground',
            o.value === value && 'bg-background text-foreground shadow-sm',
          )}
        >
          {o.icon ?? o.label}
          {o.mark}
        </button>
      ))}
    </div>
  );
}
