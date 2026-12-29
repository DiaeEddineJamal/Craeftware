/*
 * The one header every screen shares (D96): a 48 px row with the page's title (or its breadcrumb) at
 * the start and the page's actions at the end, always in the same place, as in Linear. An optional
 * second row holds the page's tabs. It replaces the empty top bar and the repeated page title.
 * `--bar-start` and `--bar-end`: the room an app keeps at its ends for buttons of its own (D203).
 */
import type { ReactNode } from 'react';
import { cn } from '@craeftware/ui/lib/utils';

export function PageHeader({
  crumbs,
  title,
  after,
  meta,
  actions,
  children,
  className,
}: {
  /** The steps before this page (Crumb elements), outside the h1. */
  crumbs?: ReactNode;
  /** The page's name: the page's only h1. */
  title: ReactNode;
  /** Marks after the name (a status, a seal), outside the h1. */
  after?: ReactNode;
  /** Quiet text after the title: a count, a path, a state. */
  meta?: ReactNode;
  /** The page's actions, at the end of the row. */
  actions?: ReactNode;
  /** A second row under the title, for the page's tabs. */
  children?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn('sticky top-0 z-20 shrink-0 border-b bg-background', className)}>
      <div className="flex min-h-12 flex-wrap items-center gap-x-3 ps-[calc(1rem+var(--bar-start,0px))] pe-[calc(1rem+var(--bar-end,0px))] md:h-12 md:flex-nowrap md:ps-[calc(1.5rem+var(--bar-start,0px))]">
        <div className="flex h-12 min-w-0 max-w-[70%] shrink-0 items-center gap-2 text-sm">
          {crumbs}
          <h1 className="flex min-w-0 items-center gap-2 truncate font-medium">{title}</h1>
          {after}
        </div>
        {/* the meta gives way first, so the title keeps its room */}
        {meta ? (
          <div className="hidden min-w-0 flex-1 truncate text-xs text-foreground-subtle sm:block">{meta}</div>
        ) : null}
        {actions ? (
          <div className="ms-auto flex flex-wrap items-center gap-2 max-md:py-2 md:shrink-0 md:flex-nowrap">
            {actions}
          </div>
        ) : null}
      </div>
      {children ? <div className="flex items-end gap-1 px-4 md:px-6">{children}</div> : null}
    </header>
  );
}

/** A breadcrumb step before the current page: a link the app renders, then a separator. */
export function Crumb({ children }: { children: ReactNode }) {
  return (
    <>
      <span className="truncate text-muted-foreground [&_a]:transition-colors [&_a:hover]:text-foreground">
        {children}
      </span>
      <span aria-hidden className="text-foreground-subtle">
        /
      </span>
    </>
  );
}
