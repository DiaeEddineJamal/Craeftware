/*
 * Menus: beUI's dropdown menu (roving focus, type-ahead, opens instantly from the keyboard,
 * start and end mirrored in Arabic). Items are buttons: a link item navigates in its onSelect.
 */
import type { ReactElement, ReactNode } from 'react';
import {
  DropdownMenuLabel as BeLabel,
  DropdownMenuRadioItem as BeRadioItem,
  type DropdownMenuRadioItemProps,
  DropdownMenuItem as BeItem,
  DropdownMenuTrigger as BeTrigger,
  type DropdownMenuItemProps,
} from '@craeftware/ui/motion/dropdown-menu';

export {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
} from '@craeftware/ui/motion/dropdown-menu';

/** A heading inside a menu; `dir` and `lang` apply to its text. */
export function DropdownMenuLabel({
  dir,
  lang,
  children,
  ...rest
}: {
  dir?: string;
  lang?: string;
  className?: string;
  inset?: boolean;
  children: ReactNode;
}) {
  return (
    <BeLabel {...rest}>
      {dir || lang ? (
        <span dir={dir} lang={lang}>
          {children}
        </span>
      ) : (
        children
      )}
    </BeLabel>
  );
}

/** A radio choice; `lang` marks a language name in its own language. */
export function DropdownMenuRadioItem({
  lang,
  children,
  ...rest
}: Omit<DropdownMenuRadioItemProps, 'children'> & { lang?: string; children: ReactNode }) {
  return <BeRadioItem {...rest}>{lang ? <span lang={lang}>{children}</span> : children}</BeRadioItem>;
}

/** `asChild` is accepted for the old call sites: the child is always the trigger. */
export function DropdownMenuTrigger({
  children,
  disabled,
}: {
  asChild?: boolean;
  disabled?: boolean;
  children: ReactElement;
}) {
  return <BeTrigger disabled={disabled}>{children as never}</BeTrigger>;
}

export function DropdownMenuItem({
  variant,
  ...rest
}: Omit<DropdownMenuItemProps, 'tone'> & { variant?: 'default' | 'destructive' }) {
  return <BeItem tone={variant} {...rest} />;
}
