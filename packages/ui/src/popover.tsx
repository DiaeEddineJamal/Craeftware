/*
 * A small floating panel for a form (the rich-text link editor). beUI's only popovers are the
 * gooey and morph showcase effects, too much motion for a back office (BRIEF §4.3), so this is
 * Radix's popover, the brief's fallback, drawn with our tokens and no animation.
 */
import { Popover as P } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '@craeftware/ui/lib/utils';

export const Popover = P.Root;
export const PopoverTrigger = P.Trigger;

export function PopoverContent({ className, sideOffset = 6, ...rest }: ComponentProps<typeof P.Content>) {
  return (
    <P.Portal>
      <P.Content
        sideOffset={sideOffset}
        className={cn(
          'z-50 rounded-lg border border-border bg-popover p-3 text-sm text-popover-foreground shadow-md outline-none',
          className,
        )}
        {...rest}
      />
    </P.Portal>
  );
}
