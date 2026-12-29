'use client';
// beui.dev/components/agents/loading-states/thinking-shimmer (MIT, © 2026 Saurabh Chauhan; registry
// https://beui.dev/r/thinking-shimmer.json, checked 2026-12-21): copied as published, imports on our
// alias; its texts come from the app's catalogue through `labels` or `children` (D131).

import type { ReactNode } from 'react';
import { TextShimmer } from '@craeftware/ui/motion/text-shimmer';
import { useMessages } from '@craeftware/ui/lib/i18n';
import { cn } from '@craeftware/ui/lib/utils';
import { type LoadingStatesMessages, loadingStatesMessages } from './messages';

export interface ThinkingShimmerProps {
  /** Loading message shown to the user. */
  children?: ReactNode;
  /** Seconds taken for one shimmer pass. */
  duration?: number;
  /** Override any built-in string. */
  labels?: Partial<LoadingStatesMessages>;
  /** Classes merged onto the shimmering text. */
  className?: string;
}

export function ThinkingShimmer({ children, duration = 1.8, labels, className }: ThinkingShimmerProps) {
  const t = useMessages('loadingStates', loadingStatesMessages, labels);

  return (
    <TextShimmer as="span" duration={duration} className={cn('font-medium', className)}>
      {children ?? t('thinking')}
    </TextShimmer>
  );
}
