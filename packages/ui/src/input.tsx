/*
 * Text inputs: beUI's input (focus ring, error state, logical paddings) at Craeftware's density.
 * Keeps the native shape the screens use: `onChange` receives an event-like `{ target: { value } }`.
 */
import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@craeftware/ui/lib/utils';
import { Input as BeInput } from '@craeftware/ui/motion/input';

export type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'defaultValue'> & {
  value?: string | number;
  defaultValue?: string;
  onChange?: (e: { target: { value: string }; currentTarget: { value: string } }) => void;
  /** An icon inside the field, at the inline start. */
  icon?: ReactNode;
  /** Classes for the input element itself (font, alignment). */
  inputClassName?: string;
  /** Classes for the field box (height, radius), e.g. the taller fields of the sign-in page. */
  fieldClassName?: string;
  /** Marks the field as wrong (beUI's error state); a string is shown under it. */
  error?: boolean | string;
};

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { value, defaultValue, onChange, icon, className, inputClassName, fieldClassName, error, ...rest },
  ref,
) {
  return (
    <BeInput
      ref={ref}
      value={value === undefined || value === null ? undefined : String(value)}
      defaultValue={defaultValue}
      onChange={(v) => onChange?.({ target: { value: v }, currentTarget: { value: v } })}
      leftIcon={icon}
      error={error}
      className={cn('min-w-0', className)}
      classNames={{
        field: cn('h-8 rounded-md bg-background', fieldClassName),
        input: cn('text-sm', icon ? 'ps-8' : 'ps-2.5', 'pe-2.5', inputClassName),
        leftIcon: 'start-2.5',
      }}
      {...rest}
    />
  );
});
