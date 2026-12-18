/* A form label (beUI has none). */
import type { LabelHTMLAttributes } from 'react';
import { cn } from '@frescokit/ui/lib/utils';

export function Label({ className, ...rest }: LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn('text-sm font-medium text-foreground select-none', className)} {...rest} />;
}
