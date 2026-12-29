'use client';

// beUI imported this from Lucide; Craeftware uses Phosphor only (BRIEF §4.4)
import { CaretRight as ChevronRight } from '@phosphor-icons/react';
import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { SPRING_LAYOUT, SPRING_PRESS } from '@craeftware/ui/lib/ease';
import { cn } from '@craeftware/ui/lib/utils';
import { useAnimatedSidebar, useAnimatedSidebarPanel } from './context';
import { LABEL_ENTER_TRANSITION, LABEL_EXIT_TRANSITION, REDUCED_TRANSITION } from './motion';

export interface AnimatedSidebarMenuButtonProps {
  children: ReactNode;
  /** Icon shown before the label; stays visible in the collapsed rail. */
  icon?: ReactNode;
  /** Trailing content such as a count, hidden while collapsed. */
  badge?: ReactNode;
  /** Renders a link to this URL instead of a button. */
  href?: string;
  /** Marks the current page and moves the shared highlight here. Default: false */
  isActive?: boolean;
  /** Expanded state of a submenu this button toggles; also shows a chevron. */
  ariaExpanded?: boolean;
  /** Disables the item. Default: false */
  disabled?: boolean;
  /** Close the mobile drawer on select. Defaults to true unless `ariaExpanded` is set. */
  closeOnSelect?: boolean;
  /** Link target, used with `href`. */
  target?: '_blank' | '_self' | '_parent' | '_top';
  /** Link rel, used with `href`. Defaults to "noreferrer noopener" for `_blank`. */
  rel?: string;
  /** Called when the item is clicked. */
  onSelect?: () => void;
  /**
   * Craeftware: in-app navigation for `href` (the router's navigate). A plain click calls it
   * instead of loading the page; Ctrl, Cmd or middle click still open a new tab.
   */
  navigate?: (href: string) => void;
  /** Classes merged onto the button or link element. */
  className?: string;
}

export function AnimatedSidebarMenuButton({
  children,
  icon,
  badge,
  href,
  isActive = false,
  ariaExpanded,
  disabled = false,
  closeOnSelect,
  target,
  rel,
  onSelect,
  navigate,
  className,
}: AnimatedSidebarMenuButtonProps) {
  const context = useAnimatedSidebar();
  const panel = useAnimatedSidebarPanel();
  const textLabel = typeof children === 'string' ? children : undefined;

  const select = (event: React.MouseEvent<HTMLAnchorElement | HTMLButtonElement>) => {
    if (disabled) {
      event.preventDefault();
      return;
    }
    const plain =
      !event.defaultPrevented &&
      (event as React.MouseEvent).button === 0 &&
      !(event as React.MouseEvent).metaKey &&
      !(event as React.MouseEvent).ctrlKey &&
      !(event as React.MouseEvent).shiftKey &&
      !(event as React.MouseEvent).altKey;
    if (href && navigate && !target && plain) {
      event.preventDefault();
      navigate(href);
    }
    onSelect?.();
    const shouldCloseOnSelect = closeOnSelect ?? ariaExpanded === undefined;
    if (context.isMobile && shouldCloseOnSelect) {
      context.setOpenMobile(false);
    }
    // A submenu cannot render in the icon rail, so opening one from there
    // leaves its children unreachable - a pointer can still fall back to the
    // rail or the shortcut, a finger has nothing. Selecting a group unfolds
    // the panel that is about to hold it.
    if (ariaExpanded !== undefined && panel.collapsed && !context.isMobile) {
      context.setOpen(true);
    }
  };

  const content = (
    <>
      {isActive ? (
        <motion.span
          layoutId={context.layoutId}
          transition={context.reduce ? { duration: 0 } : SPRING_LAYOUT}
          className="absolute inset-0 rounded-[inherit] bg-muted shadow-[inset_0_0_0_1px_var(--border)]"
        />
      ) : null}
      {icon ? (
        <span aria-hidden="true" className="relative z-10 grid size-4 shrink-0 place-items-center [&_svg]:size-4">
          {icon}
        </span>
      ) : null}
      <motion.span
        initial={false}
        animate={{
          opacity: panel.collapsed ? 0 : 1,
          x: panel.collapsed ? -4 : 0,
        }}
        transition={
          context.reduce ? REDUCED_TRANSITION : panel.collapsed ? LABEL_EXIT_TRANSITION : LABEL_ENTER_TRANSITION
        }
        aria-hidden={panel.collapsed}
        className={cn('relative z-10 min-w-0 flex-1 truncate', panel.collapsed && 'pointer-events-none')}
      >
        {children}
      </motion.span>
      {badge && !panel.collapsed ? (
        <span className="relative z-10 shrink-0 font-mono text-[11px] tabular-nums text-foreground-subtle">
          {badge}
        </span>
      ) : null}
      {ariaExpanded !== undefined ? (
        <motion.span
          aria-hidden="true"
          initial={false}
          animate={{
            opacity: panel.collapsed ? 0 : 1,
            rotate: ariaExpanded ? 90 : 0,
            x: panel.collapsed ? 4 : 0,
          }}
          transition={context.reduce ? { duration: 0 } : SPRING_LAYOUT}
          className="relative z-10 grid size-4 shrink-0 place-items-center text-muted-foreground"
        >
          <ChevronRight className="size-3.5" />
        </motion.span>
      ) : null}
    </>
  );

  const interactiveClassName = cn(
    // 32 px rows, quiet until hovered (D96: Supabase's h-8, Linear's dimmer sidebar)
    'relative flex h-8 w-full min-w-0 items-center gap-2 overflow-hidden rounded-md px-2 text-start text-[13px] outline-none',
    'text-muted-foreground transition-colors duration-100 hover:bg-accent/60 hover:text-foreground',
    'focus-visible:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring',
    isActive && 'text-foreground',
    disabled && 'cursor-not-allowed opacity-40',
    className,
  );

  return href ? (
    <motion.a
      href={href}
      target={target}
      rel={rel ?? (target === '_blank' ? 'noreferrer noopener' : undefined)}
      aria-current={isActive ? 'page' : undefined}
      aria-expanded={ariaExpanded}
      aria-disabled={disabled || undefined}
      aria-label={panel.collapsed ? textLabel : undefined}
      title={panel.collapsed ? textLabel : undefined}
      tabIndex={disabled ? -1 : undefined}
      onClick={select}
      whileTap={context.reduce || disabled ? undefined : { scale: 0.98 }}
      transition={SPRING_PRESS}
      className={interactiveClassName}
    >
      {content}
    </motion.a>
  ) : (
    <motion.button
      type="button"
      disabled={disabled}
      aria-current={isActive ? 'page' : undefined}
      aria-expanded={ariaExpanded}
      aria-label={panel.collapsed ? textLabel : undefined}
      title={panel.collapsed ? textLabel : undefined}
      onClick={select}
      whileTap={context.reduce || disabled ? undefined : { scale: 0.98 }}
      transition={SPRING_PRESS}
      className={interactiveClassName}
    >
      {content}
    </motion.button>
  );
}
