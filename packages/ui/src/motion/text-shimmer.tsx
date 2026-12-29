// beui.dev/components/motion/text-animation/shimmer (MIT, © 2026 Saurabh Chauhan; registry
// https://beui.dev/r/text-shimmer.json, checked 2026-12-21): copied as published, imports on our alias.
// Under prefers-reduced-motion the sweep stops (beUI's rule, in lib/text-shimmer.ts).
import type { ElementType, ReactNode } from 'react';
import { TEXT_SHIMMER_CLASS_NAME, TEXT_SHIMMER_KEYFRAMES, textShimmerStyle } from '@craeftware/ui/lib/text-shimmer';
import { cn } from '@craeftware/ui/lib/utils';

export interface TextShimmerProps {
  children: ReactNode;
  /** Element to render the text as. Default: "span" */
  as?: ElementType;
  /** Length of one shimmer sweep (s). Default: 2.5 */
  duration?: number;
  /** Classes merged onto the text element. */
  className?: string;
}

export function TextShimmer({ children, as: Comp = 'span', duration = 2.5, className }: TextShimmerProps) {
  return (
    <>
      <style>{TEXT_SHIMMER_KEYFRAMES}</style>
      <Comp style={textShimmerStyle(duration)} className={cn('inline-block', TEXT_SHIMMER_CLASS_NAME, className)}>
        {children}
      </Comp>
    </>
  );
}
