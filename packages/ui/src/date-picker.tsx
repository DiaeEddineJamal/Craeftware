/*
 * A date field that speaks the interface's language (D102). The browser's own date input follows the
 * browser's locale, so a French back office showed "12/18/2026"; this one formats with Intl in the
 * UI locale and opens a month grid in a popover.
 * Value: an ISO day ("2026-12-18") or "" when empty. Keyboard: arrows move a day or a week, Page
 * Up/Down a month, Home/End the week, Enter picks. Only the focused day is a tab stop.
 */
import { CalendarBlank, CaretLeft, CaretRight } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { cn } from '@craeftware/ui/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@craeftware/ui/popover';

export type DatePickerLabels = { previous: string; next: string; placeholder: string };

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (v: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
};
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const addMonths = (d: Date, n: number) => {
  const last = new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate();
  return new Date(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), last));
};

/** First day of the week for a locale (0 = Sunday), from Intl when the browser knows it. */
function firstDay(locale: string): number {
  try {
    const l = new Intl.Locale(locale) as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number };
      weekInfo?: { firstDay: number };
    };
    const info = l.getWeekInfo?.() ?? l.weekInfo;
    if (info) return info.firstDay % 7;
  } catch {
    // older engines: fall through
  }
  return locale.startsWith('ar') ? 6 : 1;
}

export function DatePicker({
  id,
  value,
  onChange,
  locale,
  labels,
  className,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  locale: string;
  labels: DatePickerLabels;
  className?: string;
}) {
  const selected = parse(value);
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState<Date>(() => selected ?? new Date());
  const grid = useRef<HTMLDivElement>(null);
  const start = firstDay(locale);

  // keep the DOM focus on the focused day while the popover is open
  useEffect(() => {
    if (open) grid.current?.querySelector<HTMLButtonElement>(`[data-day="${iso(focus)}"]`)?.focus();
  }, [open, focus]);

  const fmt = useMemo(
    () => ({
      full: new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' }),
      month: new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }),
      weekday: new Intl.DateTimeFormat(locale, { weekday: 'narrow' }),
      weekdayLong: new Intl.DateTimeFormat(locale, { weekday: 'long' }),
      day: new Intl.DateTimeFormat(locale, { day: 'numeric' }),
    }),
    [locale],
  );

  const first = new Date(focus.getFullYear(), focus.getMonth(), 1);
  const lead = (first.getDay() - start + 7) % 7;
  const days = Array.from({ length: 42 }, (_, i) => addDays(first, i - lead));
  const today = iso(new Date());
  const pick = (d: Date) => {
    onChange(iso(d));
    setOpen(false);
  };

  const onKey = (e: KeyboardEvent) => {
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    const moves: Record<string, () => Date> = {
      ArrowLeft: () => addDays(focus, rtl ? 1 : -1),
      ArrowRight: () => addDays(focus, rtl ? -1 : 1),
      ArrowUp: () => addDays(focus, -7),
      ArrowDown: () => addDays(focus, 7),
      PageUp: () => addMonths(focus, -1),
      PageDown: () => addMonths(focus, 1),
      Home: () => addDays(focus, -((focus.getDay() - start + 7) % 7)),
      End: () => addDays(focus, 6 - ((focus.getDay() - start + 7) % 7)),
    };
    const move = moves[e.key];
    if (move) {
      e.preventDefault();
      setFocus(move());
    }
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        // each opening starts on the chosen day, or today
        if (next) setFocus(parse(value) ?? new Date());
        setOpen(next);
      }}
    >
      <PopoverTrigger
        id={id}
        className={cn(
          'flex h-8 w-48 items-center gap-2 rounded-md bg-background px-2.5 text-start text-sm shadow-[inset_0_0_0_1px_var(--input)] outline-none transition-shadow focus-visible:shadow-[inset_0_0_0_1px_var(--ring),0_0_0_3px_color-mix(in_oklab,var(--ring)_30%,transparent)]',
          className,
        )}
      >
        <CalendarBlank aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <span className={cn('truncate', !selected && 'text-foreground-subtle')}>
          {selected ? fmt.full.format(selected) : labels.placeholder}
        </span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-3" onOpenAutoFocus={(e) => e.preventDefault()}>
        <div className="mb-2 flex items-center justify-between gap-2">
          <button
            type="button"
            aria-label={labels.previous}
            onClick={() => setFocus(addMonths(focus, -1))}
            className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <CaretLeft className="size-4 rtl:-scale-x-100" />
          </button>
          <p aria-live="polite" className="text-sm font-medium first-letter:uppercase">
            {fmt.month.format(focus)}
          </p>
          <button
            type="button"
            aria-label={labels.next}
            onClick={() => setFocus(addMonths(focus, 1))}
            className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <CaretRight className="size-4 rtl:-scale-x-100" />
          </button>
        </div>
        <div ref={grid} role="grid" aria-label={fmt.month.format(focus)} onKeyDown={onKey}>
          <div role="row" className="grid grid-cols-7">
            {days.slice(0, 7).map((d) => (
              <span
                key={d.getDay()}
                role="columnheader"
                aria-label={fmt.weekdayLong.format(d)}
                className="grid h-7 place-items-center text-xs text-foreground-subtle"
              >
                {fmt.weekday.format(d)}
              </span>
            ))}
          </div>
          {[0, 1, 2, 3, 4, 5].map((w) => (
            <div role="row" key={w} className="grid grid-cols-7">
              {days.slice(w * 7, w * 7 + 7).map((d) => {
                const key = iso(d);
                const isSel = key === value;
                const inMonth = d.getMonth() === focus.getMonth();
                return (
                  <span role="gridcell" key={key} aria-selected={isSel}>
                    <button
                      type="button"
                      data-day={key}
                      tabIndex={key === iso(focus) ? 0 : -1}
                      aria-label={fmt.full.format(d)}
                      aria-current={key === today ? 'date' : undefined}
                      onClick={() => pick(d)}
                      className={cn(
                        'grid size-8 place-items-center rounded-md text-sm tabular-nums outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                        isSel
                          ? 'bg-primary text-primary-foreground'
                          : cn('hover:bg-accent', inMonth ? 'text-foreground' : 'text-foreground-subtle'),
                        key === today && !isSel && 'font-medium underline decoration-primary underline-offset-4',
                      )}
                    >
                      {fmt.day.format(d)}
                    </button>
                  </span>
                );
              })}
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
