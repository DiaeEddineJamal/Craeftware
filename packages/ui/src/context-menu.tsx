/*
 * A right-click menu (also Shift+F10 and the menu key): Radix's, as beUI has none, with the dropdown menu's
 * look and no animation, since it answers a click where the pointer is.
 */
import { ContextMenu as M } from 'radix-ui';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@craeftware/ui/lib/utils';

export const ContextMenu = M.Root;
export const ContextMenuTrigger = M.Trigger;

export function ContextMenuContent({ className, ...rest }: ComponentProps<typeof M.Content>) {
  return (
    <M.Portal>
      <M.Content
        collisionPadding={8}
        className={cn(
          'z-50 min-w-48 rounded-xl border border-border bg-popover p-1 text-sm text-popover-foreground shadow-md outline-none',
          className,
        )}
        {...rest}
      />
    </M.Portal>
  );
}

export function ContextMenuItem({ icon, children, ...rest }: ComponentProps<typeof M.Item> & { icon?: ReactNode }) {
  return (
    <M.Item
      className="flex cursor-default items-center gap-2.5 rounded-lg px-2.5 py-1.5 outline-none select-none data-disabled:opacity-50 data-highlighted:bg-accent data-highlighted:text-accent-foreground [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground"
      {...rest}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </M.Item>
  );
}
