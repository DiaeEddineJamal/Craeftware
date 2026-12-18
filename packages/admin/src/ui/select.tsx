/* Selects: beUI's listbox (keyboard, no animation when opened from the keyboard) at our density. */
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';
import { SelectTrigger as BeTrigger } from '@/ui/motion/select';

export { Select, SelectContent, SelectItem, SelectValue } from '@/ui/motion/select';

export function SelectTrigger({ className, ...rest }: ComponentProps<typeof BeTrigger>) {
  return <BeTrigger className={cn('h-8 px-2.5', className)} {...rest} />;
}
