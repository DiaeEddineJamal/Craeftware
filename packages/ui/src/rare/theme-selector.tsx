/*
 * Rare UI: Theme selector (https://rareui.com), adapted for Craeftware (D99): our tokens instead of
 * its fixed greys, a split preview for "match the system", and labels from the app's catalogue.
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
import { useRef, type CSSProperties, type KeyboardEvent } from 'react';
import { cn } from '@craeftware/ui/lib/utils';

export type ThemePalette = {
  sidebar: string;
  panel: string;
  border: string;
  strong: string;
  muted: string;
  tile: string;
};

export type ThemeOption = {
  value: string;
  label: string;
  /** One palette, or two for a split preview (light then dark). */
  colors: ThemePalette | [ThemePalette, ThemePalette];
};

/** Our two ramps (D95), drawn small. */
export const LIGHT: ThemePalette = {
  sidebar: '#f8f8f8',
  panel: '#ffffff',
  border: 'rgba(28, 27, 25, 0.08)',
  strong: '#d8d8d8',
  muted: '#eeeeee',
  tile: '#f3f3f3',
};
export const DARK: ThemePalette = {
  sidebar: '#151515',
  panel: '#191919',
  border: 'rgba(237, 236, 234, 0.08)',
  strong: '#484848',
  muted: '#2c2c2c',
  tile: '#1f1f1f',
};

const bar = 'block h-[2.2cqw] rounded-full';

function Preview({ colors, clip }: { colors: ThemePalette; clip?: string }) {
  const vars = {
    '--ts-sidebar': colors.sidebar,
    '--ts-panel': colors.panel,
    '--ts-border': colors.border,
    '--ts-strong': colors.strong,
    '--ts-muted': colors.muted,
    '--ts-tile': colors.tile,
    clipPath: clip,
  } as CSSProperties;

  return (
    <span
      aria-hidden
      style={vars}
      // bleeds past the end and bottom edges so only the top corner shows
      className="absolute -bottom-[10cqw] -end-[10cqw] start-[13cqw] top-[13cqw] flex rounded-ss-[5cqw] bg-(--ts-sidebar) shadow-[0_0_0_1px_var(--ts-border),0_1px_2px_rgba(0,0,0,0.06)]"
    >
      <span className="flex w-[25cqw] shrink-0 flex-col px-[3cqw] pb-[14cqw] pt-[4cqw]">
        <span className="flex gap-[1.3cqw] px-[1.2cqw]">
          {[0, 1, 2].map((dot) => (
            <span key={dot} className="size-[2cqw] rounded-full bg-(--ts-muted)" />
          ))}
        </span>
        <span className="mt-[4cqw] flex flex-col gap-[1cqw]">
          <span className="flex h-[4.6cqw] items-center rounded-[1.6cqw] bg-(--ts-muted) px-[1.2cqw]">
            <span className={cn(bar, 'w-[10cqw] bg-(--ts-strong)')} />
          </span>
          <span className="flex h-[4.6cqw] items-center px-[1.2cqw]">
            <span className={cn(bar, 'w-[13cqw] bg-(--ts-muted)')} />
          </span>
          <span className="flex h-[4.6cqw] items-center px-[1.2cqw]">
            <span className={cn(bar, 'w-[8cqw] bg-(--ts-muted)')} />
          </span>
        </span>
        <span className="mt-auto flex items-center gap-[1.6cqw] px-[1.2cqw]">
          <span className="size-[4.4cqw] shrink-0 rounded-full bg-(--ts-strong)" />
          <span className={cn(bar, 'w-[7cqw] bg-(--ts-muted)')} />
        </span>
      </span>
      <span className="mt-[3cqw] flex min-w-0 flex-1 flex-col overflow-hidden rounded-ss-[4cqw] bg-(--ts-panel) ps-[5cqw] pt-[5cqw] shadow-[0_0_0_1px_var(--ts-border)]">
        <span className="flex flex-col gap-[2cqw]">
          <span className={cn(bar, 'w-[11cqw] bg-(--ts-strong)')} />
          <span className={cn(bar, 'w-[19cqw] bg-(--ts-muted)')} />
        </span>
        <span className="mt-[5cqw] flex gap-[2.5cqw]">
          {[0, 1, 2].map((tile) => (
            <span
              key={tile}
              className="h-[12cqw] w-[19cqw] shrink-0 rounded-[2.4cqw] bg-(--ts-tile) shadow-[0_0_0_1px_var(--ts-border)]"
            />
          ))}
        </span>
        <span className="mt-[2.5cqw] h-[20cqw] w-[70cqw] shrink-0 rounded-[2.4cqw] bg-(--ts-tile) shadow-[0_0_0_1px_var(--ts-border)]" />
      </span>
    </span>
  );
}

const STEPS = new Map([
  ['ArrowRight', 1],
  ['ArrowDown', 1],
  ['ArrowLeft', -1],
  ['ArrowUp', -1],
]);

const ring =
  'pointer-events-none absolute -inset-[3.5px] rounded-[15.5px] border-[1.5px] transition-opacity duration-150 motion-reduce:transition-none';

export function ThemeSelector({
  themes,
  value,
  onChange,
  label,
  className,
}: {
  themes: ThemeOption[];
  value: string;
  onChange(value: string): void;
  /** The radio group's accessible name. */
  label: string;
  className?: string;
}) {
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const selectedIndex = themes.findIndex((theme) => theme.value === value);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    // in right-to-left, the arrows follow the reading direction
    const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
    let step = STEPS.get(event.key);
    if (step && rtl && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) step = -step;
    let target: number;
    if (event.key === 'Home') target = 0;
    else if (event.key === 'End') target = themes.length - 1;
    else if (step) target = (index + step + themes.length) % themes.length;
    else return;
    event.preventDefault();
    items.current[target]?.focus();
    onChange(themes[target]!.value);
  };

  return (
    <div role="radiogroup" aria-label={label} className={cn('flex min-w-0 flex-wrap gap-4', className)}>
      {themes.map((theme, index) => {
        const active = theme.value === value;
        const split = Array.isArray(theme.colors);
        return (
          <div key={theme.value} className="flex min-w-0 flex-col items-center gap-2">
            <button
              ref={(el) => {
                items.current[index] = el;
              }}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={theme.label}
              tabIndex={(selectedIndex === -1 ? index === 0 : active) ? 0 : -1}
              onClick={() => onChange(theme.value)}
              onKeyDown={(event) => onKeyDown(event, index)}
              className="group relative aspect-[4/3] w-32 max-w-full cursor-pointer outline-none"
            >
              <span className="@container absolute inset-0 overflow-hidden rounded-xl bg-muted transition-colors duration-150 group-hover:bg-accent motion-reduce:transition-none">
                {split ? (
                  <>
                    <Preview colors={(theme.colors as [ThemePalette, ThemePalette])[0]} clip="inset(0 50% 0 0)" />
                    <Preview colors={(theme.colors as [ThemePalette, ThemePalette])[1]} clip="inset(0 0 0 50%)" />
                  </>
                ) : (
                  <Preview colors={theme.colors as ThemePalette} />
                )}
              </span>
              <span className={cn(ring, 'border-foreground/15 opacity-0', !active && 'group-hover:opacity-100')} />
              <span className={cn(ring, 'border-foreground/50', active ? 'opacity-100' : 'opacity-0')} />
              <span className="pointer-events-none absolute -inset-[7px] rounded-[19px] border-[1.5px] border-transparent transition-colors group-focus-visible:border-ring" />
            </button>
            <span
              aria-hidden
              className={cn(
                'text-xs font-medium transition-colors duration-150 motion-reduce:transition-none',
                active ? 'text-foreground' : 'text-muted-foreground',
              )}
            >
              {theme.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}
