'use client';
// beui.dev/components/agents/message-scroller (MIT, © 2026 Saurabh Chauhan; registry
// https://beui.dev/r/message-scroller.json): Phosphor icons, logical positions, our tokens, texts
// from the app's catalogue. FrescoKit (D122): the optional navigation rail is left out (it needs
// beUI's Preview Rail, laid out with left and right); everything else is beUI's.

import { ArrowDown } from '@phosphor-icons/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { type ComponentPropsWithRef, type Ref, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Tooltip } from '@frescokit/ui/motion/tooltip';
import { EASE_OUT } from '@frescokit/ui/lib/ease';
import { useMessages } from '@frescokit/ui/lib/i18n';
import { cn } from '@frescokit/ui/lib/utils';

// The jump button rises in from the bottom edge and drops back out, faster.
const JUMP_IN = { duration: 0.2, ease: EASE_OUT } as const;
const JUMP_OUT = { duration: 0.14, ease: EASE_OUT } as const;

/** English defaults. Override per instance with `labels`, or app-wide with `LocaleProvider`. */
export const messageScrollerMessages = {
  label: 'Conversation',
  jumpToLatest: 'Jump to latest',
};

export type MessageScrollerMessages = typeof messageScrollerMessages;

export interface MessageScrollerProps extends ComponentPropsWithRef<'div'> {
  /** Keep streamed output pinned while the reader remains near the end. */
  followOutput?: boolean;
  /** Distance from the end that still counts as following the output. */
  followThreshold?: number;
  /** Smoothly follow growing content. */
  smooth?: boolean;
  /** Reports when the reader leaves or returns to the live edge. */
  onFollowChange?: (following: boolean) => void;
  /** Accessible label for the scrollable transcript. */
  label?: string;
  /** Marks the transcript as waiting for more streamed content. */
  busy?: boolean;
  /** Shows a button back to the latest message once the reader scrolls up. Default true. */
  jumpButton?: boolean;
  /** Classes merged onto the scrolling viewport. */
  viewportClassName?: string;
  /** Classes merged onto the log element that wraps the messages. */
  contentClassName?: string;
  /** Ref to the scrolling viewport element. */
  viewportRef?: Ref<HTMLElement>;
  /** Extra props for the scrolling viewport. Its event handlers still run. */
  viewportProps?: Omit<ComponentPropsWithRef<'section'>, 'children' | 'className' | 'ref'>;
  /** Extra props for the log element that wraps the messages. */
  contentProps?: Omit<ComponentPropsWithRef<'div'>, 'children' | 'className' | 'ref'>;
  /** Override any built-in string. */
  labels?: Partial<MessageScrollerMessages>;
}

export function MessageScroller({
  followOutput = true,
  followThreshold = 56,
  smooth = true,
  onFollowChange,
  label,
  busy,
  jumpButton = true,
  viewportClassName,
  contentClassName,
  viewportRef: externalViewportRef,
  viewportProps,
  contentProps,
  className,
  children,
  labels,
  ...props
}: MessageScrollerProps) {
  const reduce = useReducedMotion() ?? false;
  const t = useMessages('messageScroller', messageScrollerMessages, labels);
  const viewportRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const followingRef = useRef(followOutput);
  const programmaticScrollRef = useRef(false);
  const scrollTimerRef = useRef<number | undefined>(undefined);
  const frameRef = useRef<number | undefined>(undefined);
  // Mirrors followingRef for rendering: the jump button shows while false.
  const [atLiveEdge, setAtLiveEdge] = useState(true);
  const {
    onScroll: onViewportScroll,
    onWheel: onViewportWheel,
    onTouchStart: onViewportTouchStart,
    onKeyDown: onViewportKeyDown,
    ...restViewportProps
  } = viewportProps ?? {};

  const setViewportRef = useCallback(
    (node: HTMLElement | null) => {
      viewportRef.current = node;
      if (typeof externalViewportRef === 'function') {
        externalViewportRef(node);
      } else if (externalViewportRef) {
        externalViewportRef.current = node;
      }
    },
    [externalViewportRef],
  );

  const setFollowing = useCallback(
    (next: boolean) => {
      if (followingRef.current === next) return;
      followingRef.current = next;
      setAtLiveEdge(next);
      onFollowChange?.(next);
    },
    [onFollowChange],
  );

  // A scroll this component started must not read as the reader scrolling
  // away. A smooth scroll can outlast any fixed guess, so the flag clears on
  // `scrollend`; the timer is the fallback where that event doesn't exist.
  const releaseAfterScroll = useCallback((viewport: HTMLElement, behavior: ScrollBehavior) => {
    if (scrollTimerRef.current) window.clearTimeout(scrollTimerRef.current);
    const release = () => {
      programmaticScrollRef.current = false;
      viewport.removeEventListener('scrollend', release);
      if (scrollTimerRef.current) window.clearTimeout(scrollTimerRef.current);
    };
    if (behavior !== 'smooth') {
      scrollTimerRef.current = window.setTimeout(release, 0);
      return;
    }
    const hasScrollEnd = 'onscrollend' in window;
    if (hasScrollEnd) viewport.addEventListener('scrollend', release);
    scrollTimerRef.current = window.setTimeout(release, hasScrollEnd ? 1200 : 320);
  }, []);

  const scrollToEnd = useCallback(
    (behavior: ScrollBehavior) => {
      const viewport = viewportRef.current;
      if (!viewport) return;

      programmaticScrollRef.current = true;
      if (typeof viewport.scrollTo === 'function') {
        // FrescoKit: some environments return a Promise here; a rejected one must not surface
        const result = viewport.scrollTo({ top: viewport.scrollHeight, behavior }) as unknown;
        if (result instanceof Promise) result.catch(() => {});
      } else {
        viewport.scrollTop = viewport.scrollHeight;
      }
      releaseAfterScroll(viewport, behavior);
    },
    [releaseAfterScroll],
  );

  const handleScroll = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport || programmaticScrollRef.current) return;

    const distance = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
    setFollowing(distance <= followThreshold);
  }, [followThreshold, setFollowing]);

  const leaveLiveEdge = useCallback(() => {
    programmaticScrollRef.current = false;
  }, []);

  useLayoutEffect(() => {
    followingRef.current = followOutput;
    if (!followOutput) return;

    frameRef.current = requestAnimationFrame(() => scrollToEnd('auto'));
    return () => {
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
    };
  }, [followOutput, scrollToEnd]);

  useEffect(() => {
    const content = contentRef.current;
    if (!content || typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(() => {
      if (!followOutput || !followingRef.current) return;
      scrollToEnd(reduce || !smooth ? 'auto' : 'smooth');
    });
    observer.observe(content);

    return () => observer.disconnect();
  }, [followOutput, reduce, scrollToEnd, smooth]);

  useEffect(
    () => () => {
      if (scrollTimerRef.current) window.clearTimeout(scrollTimerRef.current);
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
    },
    [],
  );

  const jumpToLatest = () => {
    setFollowing(true);
    scrollToEnd(reduce || !smooth ? 'auto' : 'smooth');
  };
  const showJump = jumpButton && followOutput && !atLiveEdge;

  return (
    <div data-slot="message-scroller" className={cn('relative min-h-0', className)} {...props}>
      <section
        ref={setViewportRef}
        aria-label={label ?? t('label')}
        {...restViewportProps}
        onScroll={(event) => {
          handleScroll();
          onViewportScroll?.(event);
        }}
        onWheel={(event) => {
          leaveLiveEdge();
          onViewportWheel?.(event);
        }}
        onTouchStart={(event) => {
          leaveLiveEdge();
          onViewportTouchStart?.(event);
        }}
        onKeyDown={(event) => {
          if (['ArrowUp', 'PageUp', 'Home'].includes(event.key)) {
            leaveLiveEdge();
          }
          onViewportKeyDown?.(event);
        }}
        className={cn(
          'h-full overflow-y-auto overscroll-contain outline-none [overflow-anchor:none] [scrollbar-gutter:stable] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
          viewportClassName,
        )}
      >
        <div
          ref={contentRef}
          role="log"
          aria-live="polite"
          aria-relevant="additions text"
          aria-busy={busy}
          className={contentClassName}
          {...contentProps}
        >
          {children}
        </div>
      </section>
      {/* Back to the live edge, once the reader has scrolled away from it. */}
      <AnimatePresence>
        {showJump ? (
          <motion.div
            key="jump"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1, transition: JUMP_IN }}
            exit={
              reduce ? { opacity: 0, transition: JUMP_OUT } : { opacity: 0, y: 8, scale: 0.95, transition: JUMP_OUT }
            }
            className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center"
          >
            <Tooltip content={t('jumpToLatest')} side="top">
              <button
                type="button"
                onClick={jumpToLatest}
                aria-label={t('jumpToLatest')}
                // Card fill and the strong border: it floats over messages
                // that share the background, and must read as a control.
                className="pointer-events-auto inline-flex size-8 items-center justify-center rounded-full border border-(--color-border-strong) bg-card text-muted-foreground shadow-[0_8px_24px_-8px_rgb(0_0_0/0.16)] outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.97]"
              >
                <ArrowDown aria-hidden="true" className="size-4" />
              </button>
            </Tooltip>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
