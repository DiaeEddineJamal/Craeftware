/* A multi-line text field (beUI has none): our tokens, the same focus ring as beUI's inputs. */
import { forwardRef, type TextareaHTMLAttributes } from 'react';
import { cn } from '@craeftware/ui/lib/utils';

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea(
  { className, ...rest },
  ref,
) {
  return (
    <textarea
      ref={ref}
      className={cn(
        'w-full min-w-0 rounded-md border border-border bg-background px-2.5 py-1.5 text-sm text-foreground transition-colors outline-none',
        'placeholder:text-muted-foreground/60 focus:border-foreground/40 focus:ring-2 focus:ring-ring/40',
        'disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-destructive',
        className,
      )}
      {...rest}
    />
  );
});
