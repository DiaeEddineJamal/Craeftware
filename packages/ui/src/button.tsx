/*
 * Buttons: beUI's button (press feedback, reduced motion) at Craeftware's density and radius
 * (DECISIONS.md D36, D37). `asChild` styles a link (React Router's <Link>, <a>) as a button.
 */
import { Slot } from 'radix-ui';
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@craeftware/ui/lib/utils';
import { Button as BeButton, SIZE_CLASS, VARIANT_CLASS } from '@craeftware/ui/motion/button/base';

export type ButtonVariant = 'default' | 'secondary' | 'outline' | 'ghost' | 'destructive' | 'link';
export type ButtonSize = 'default' | 'sm' | 'lg' | 'icon' | 'icon-lg' | 'icon-sm' | 'icon-xs' | 'xs';

const BE_VARIANT = {
  default: 'primary',
  secondary: 'secondary',
  outline: 'outline',
  ghost: 'ghost',
  destructive: 'ghost',
  link: 'ghost',
} as const;

const VARIANT = {
  // hover darkens the brand colour: fading it toward the page (beUI's /90) drops the text's contrast below 4.5:1
  // disabled: a neutral surface, not a faded accent (a faded brand colour reads as a broken button);
  // colour animates only into hover, so a button that becomes enabled is never caught half-coloured
  default:
    'transition-none hover:transition-colors hover:bg-[color-mix(in_oklab,var(--primary)_85%,black)] disabled:bg-muted disabled:text-foreground-subtle disabled:opacity-100',
  secondary: '',
  outline: '',
  ghost: '',
  // red words on a red tint: darker, or lighter in the dark, to be read (D205)
  destructive:
    'bg-destructive/10 text-[color-mix(in_oklab,var(--destructive)_75%,black)] hover:bg-destructive/20 hover:text-[color-mix(in_oklab,var(--destructive)_75%,black)] dark:text-[color-mix(in_oklab,var(--destructive)_75%,white)] dark:hover:text-[color-mix(in_oklab,var(--destructive)_75%,white)]',
  link: 'h-auto px-0 text-primary-ink underline-offset-4 hover:bg-transparent hover:text-primary-ink hover:underline',
} as const;

/** Craeftware's density: a back office used all day, not a landing page. */
const SIZE = {
  default: 'h-8 px-3 text-sm gap-1.5 rounded-md',
  xs: 'h-6 px-2 text-xs gap-1 rounded-md',
  sm: 'h-7 px-2.5 text-[0.8rem] gap-1 rounded-md',
  lg: 'h-9 px-4 text-sm gap-2 rounded-md',
  icon: 'size-8 rounded-md',
  'icon-lg': 'size-9 rounded-md',
  'icon-sm': 'size-7 rounded-md',
  'icon-xs': 'size-6 rounded-md',
} as const;

const BASE =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*=size-])]:size-4';

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Style the only child (a link) as a button. */
  asChild?: boolean;
  children?: ReactNode;
};

/** The classes of a button, for elements that are not one. */
export function buttonClass(variant: ButtonVariant = 'default', size: ButtonSize = 'default', className?: string) {
  const be = BE_VARIANT[variant];
  return cn(
    'inline-flex items-center justify-center font-medium select-none transition-colors disabled:pointer-events-none disabled:opacity-50',
    VARIANT_CLASS[be],
    SIZE_CLASS[size.startsWith('icon') ? 'icon' : 'md'],
    BASE,
    VARIANT[variant],
    SIZE[size],
    className,
  );
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'default', size = 'default', asChild = false, className, children, ...rest },
  ref,
) {
  if (asChild)
    return (
      <Slot.Root ref={ref} className={buttonClass(variant, size, className)} {...rest}>
        {children}
      </Slot.Root>
    );
  // beUI's button takes motion's own event props: the native ones we use are a subset
  const { onAnimationStart: _a, onDrag: _d, onDragStart: _ds, onDragEnd: _de, ...props } = rest;
  return (
    <BeButton
      ref={ref}
      variant={BE_VARIANT[variant]}
      size={size.startsWith('icon') ? 'icon' : 'md'}
      className={cn(BASE, VARIANT[variant], SIZE[size], className)}
      {...props}
    >
      {children}
    </BeButton>
  );
});
