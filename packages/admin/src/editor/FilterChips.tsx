/* A list's filters as chips with their counts over the table (Beautiful UI's Filter Table, MIT, D99). */
import { cn } from '@craeftware/ui/lib/utils';

export type Chip<T extends string> = { value: T; label: string; n: number; dot?: string };

export function FilterChips<T extends string>({
  label,
  chips,
  value,
  onChange,
}: {
  label: string;
  chips: Chip<T>[];
  value: T;
  onChange(v: NoInfer<T>): void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1">
      {chips.map((c) => {
        const on = value === c.value;
        return (
          <button
            key={c.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(c.value)}
            className={cn(
              'flex h-8 items-center gap-1.5 rounded-md md:h-7 px-2.5 text-xs font-medium outline-none transition-colors duration-100',
              'focus-visible:ring-2 focus-visible:ring-ring',
              on
                ? 'bg-muted text-foreground shadow-[inset_0_0_0_1px_var(--border)]'
                : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
            )}
          >
            {c.dot ? <span aria-hidden className={cn('size-1.5 rounded-full', c.dot)} /> : null}
            {c.label}
            <span className="font-mono text-[11px] tabular-nums text-foreground-subtle">{c.n}</span>
          </button>
        );
      })}
    </div>
  );
}
