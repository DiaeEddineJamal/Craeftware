'use client';
// beui.dev/components/agents/message-scroller (MIT, © 2026 Saurabh Chauhan; registry
// https://beui.dev/r/message-scroller.json): Phosphor icons, logical positions (the rail sits on the
// inline end and its cards open towards the start, so it mirrors in Arabic), our tokens, texts from
// the app's catalogue. Craeftware (D122): what the keyboard starts (a rail tick, the jump button)
// scrolls at once (BRIEF §4.3), and the rail's ticks shrink to fit its height so none is clipped in a
// long thread. Everything else, the navigation rail included, is beUI's.

import { ArrowDown } from '@phosphor-icons/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  type ComponentPropsWithRef,
  type MouseEvent,
  type Ref,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { PreviewRail, type PreviewRailItem } from '@craeftware/ui/motion/preview-rail';
import { Tooltip } from '@craeftware/ui/motion/tooltip';
import { EASE_OUT } from '@craeftware/ui/lib/ease';
import { useMessages } from '@craeftware/ui/lib/i18n';
import { cn } from '@craeftware/ui/lib/utils';

// The jump button rises in from the bottom edge and drops back out, faster.
const JUMP_IN = { duration: 0.2, ease: EASE_OUT } as const;
const JUMP_OUT = { duration: 0.14, ease: EASE_OUT } as const;

// Craeftware: the rail's tick slots, beUI's 14px at most and 4px at least (a tick must stay clickable).
const RAIL_ITEM_MAX = 14;
const RAIL_ITEM_MIN = 4;
// the rail sits 12px in from the top and bottom (inset-y-3) and pads 4px more (py-1)
const RAIL_INSET = 32;

/** The largest tick slot that fits `count` ticks in a rail beside a window `height` px tall. */
export function railItemSizeFor(height: number, count: number): number {
  if (count < 1 || height <= RAIL_INSET) return RAIL_ITEM_MAX;
  return Math.max(RAIL_ITEM_MIN, Math.min(RAIL_ITEM_MAX, Math.floor((height - RAIL_INSET) / count)));
}

/** English defaults. Override per instance with `labels`, or app-wide with `LocaleProvider`. */
export const messageScrollerMessages = {
  label: 'Conversation',
  jumpToLatest: 'Jump to latest',
  navigationLabel: 'Message navigation',
  preview: 'Message',
  goToUser: 'Go to user message {index} of {total}',
  goToAssistant: 'Go to assistant message {index} of {total}',
  goToMessage: 'Go to conversation message {index} of {total}',
};

export type MessageScrollerMessages = typeof messageScrollerMessages;

const PREVIEW_TITLE_LENGTH = 56;
const PREVIEW_DESCRIPTION_LENGTH = 88;

function truncateMessageText(text: string, limit: number) {
  if (text.length <= limit) return text;
  const excerpt = text.slice(0, limit);
  const boundary = excerpt.lastIndexOf(' ');
  return `${excerpt.slice(0, boundary > limit * 0.65 ? boundary : limit).trim()}…`;
}

function getMessageText(message: HTMLElement) {
  const surface =
    message.querySelector<HTMLElement>('[data-slot="message-bubble-content"]') ??
    message.querySelector<HTMLElement>('[data-slot="message-content"]') ??
    message;
  return (surface.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function getMessagePreview(message: HTMLElement, emptyLabel: string, assistantResponse?: HTMLElement) {
  const text = getMessageText(message);
  if (!text) {
    return { label: emptyLabel, description: undefined };
  }

  if (text.length <= PREVIEW_TITLE_LENGTH) {
    const responseText = assistantResponse ? getMessageText(assistantResponse) : '';
    return {
      label: text,
      description: responseText ? truncateMessageText(responseText, PREVIEW_DESCRIPTION_LENGTH) : undefined,
    };
  }

  const titleExcerpt = text.slice(0, PREVIEW_TITLE_LENGTH);
  const titleBoundary = titleExcerpt.lastIndexOf(' ');
  const titleEnd = titleBoundary > PREVIEW_TITLE_LENGTH * 0.65 ? titleBoundary : PREVIEW_TITLE_LENGTH;
  const label = `${text.slice(0, titleEnd).trim()}…`;
  const responseText = assistantResponse ? getMessageText(assistantResponse) : text.slice(titleEnd).trim();
  return {
    label,
    description: responseText ? truncateMessageText(responseText, PREVIEW_DESCRIPTION_LENGTH) : undefined,
  };
}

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
  /** Adds a compact rail for navigating between rendered Message rows. */
  navigation?: 'rail';
  /** Shows a button back to the latest message once the reader scrolls up. Default true. */
  jumpButton?: boolean;
  /** Accessible label for the optional message navigation rail. */
  navigationLabel?: string;
  /** Classes merged onto the scrolling viewport. */
  viewportClassName?: string;
  /** Classes merged onto the log element that wraps the messages. */
  contentClassName?: string;
  /** Classes merged onto the navigation rail, used with `navigation="rail"`. */
  railClassName?: string;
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
  navigation,
  jumpButton = true,
  navigationLabel,
  viewportClassName,
  contentClassName,
  railClassName,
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
  // Read by the stable rail sync so inline `labels` don't rebuild it each render.
  const tRef = useRef(t);
  const viewportRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const followingRef = useRef(followOutput);
  const programmaticScrollRef = useRef(false);
  const scrollTimerRef = useRef<number | undefined>(undefined);
  const frameRef = useRef<number | undefined>(undefined);
  const railFrameRef = useRef<number | undefined>(undefined);
  const railIdRef = useRef(new WeakMap<HTMLElement, string>());
  const railIdCounterRef = useRef(0);
  const railTargetsRef = useRef(new Map<string, HTMLElement>());
  const [railItems, setRailItems] = useState<PreviewRailItem[]>([]);
  const [activeRailId, setActiveRailId] = useState('');
  const [railOverflowing, setRailOverflowing] = useState(false);
  // Craeftware: each tick's slot, shrunk so every tick fits the rail's height (beUI's is a fixed 14px)
  const [railItemSize, setRailItemSize] = useState(RAIL_ITEM_MAX);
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

  const updateActiveRailItem = useCallback(() => {
    if (navigation !== 'rail') return;
    const viewport = viewportRef.current;
    const targets = [...railTargetsRef.current.entries()];
    if (!viewport || targets.length === 0) return;

    const viewportRect = viewport.getBoundingClientRect();
    if (viewport.scrollTop <= followThreshold) {
      const firstId = targets[0]?.[0] ?? '';
      setActiveRailId((current) => (current === firstId ? current : firstId));
      return;
    }

    const distanceFromEnd = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
    if (distanceFromEnd <= followThreshold) {
      const lastId = targets.at(-1)?.[0] ?? '';
      setActiveRailId((current) => (current === lastId ? current : lastId));
      return;
    }

    const viewportCenter = viewportRect.top + viewportRect.height / 2;
    let nearestId = targets[0]?.[0] ?? '';
    let nearestDistance = Number.POSITIVE_INFINITY;

    for (const [id, element] of targets) {
      const rect = element.getBoundingClientRect();
      const messageCenter = rect.top + rect.height / 2;
      const distance = Math.abs(messageCenter - viewportCenter);
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearestId = id;
      }
    }

    setActiveRailId((current) => (current === nearestId ? current : nearestId));
  }, [followThreshold, navigation]);

  const syncRailItems = useCallback(() => {
    if (navigation !== 'rail') return;
    const content = contentRef.current;
    const viewport = viewportRef.current;
    if (!content || !viewport) return;

    const messages = Array.from(content.querySelectorAll<HTMLElement>('[data-slot="message"]'));
    const targets = new Map<string, HTMLElement>();
    const nextItems = messages.map((message, index) => {
      let id = railIdRef.current.get(message);
      if (!id) {
        railIdCounterRef.current += 1;
        id = `message-rail-${railIdCounterRef.current}`;
        railIdRef.current.set(message, id);
      }
      targets.set(id, message);
      const sender = message.dataset.from ?? 'conversation';
      const assistantResponse =
        sender === 'user'
          ? messages.slice(index + 1).find((candidate) => candidate.dataset.from === 'assistant')
          : undefined;
      const preview = getMessagePreview(message, tRef.current('preview'), assistantResponse);

      return {
        id,
        label: preview.label,
        description: preview.description,
        ariaLabel: tRef.current(
          sender === 'user' ? 'goToUser' : sender === 'assistant' ? 'goToAssistant' : 'goToMessage',
          { index: index + 1, total: messages.length },
        ),
      };
    });

    railTargetsRef.current = targets;
    setRailItems((current) => {
      const unchanged =
        current.length === nextItems.length &&
        current.every(
          (item, index) =>
            item.id === nextItems[index]?.id &&
            item.label === nextItems[index]?.label &&
            item.description === nextItems[index]?.description &&
            item.ariaLabel === nextItems[index]?.ariaLabel,
        );
      return unchanged ? current : nextItems;
    });
    setRailOverflowing(viewport.scrollHeight > viewport.clientHeight + 1 && messages.length > 1);
    setRailItemSize(railItemSizeFor(viewport.clientHeight, messages.length));
  }, [navigation]);

  const scheduleRailSync = useCallback(() => {
    if (navigation !== 'rail') return;
    if (railFrameRef.current) cancelAnimationFrame(railFrameRef.current);
    railFrameRef.current = requestAnimationFrame(() => {
      syncRailItems();
      updateActiveRailItem();
    });
  }, [navigation, syncRailItems, updateActiveRailItem]);

  useLayoutEffect(() => {
    tRef.current = t;
    scheduleRailSync();
  }, [t, scheduleRailSync]);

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
        // Craeftware: some environments return a Promise here; a rejected one must not surface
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
    updateActiveRailItem();
  }, [followThreshold, setFollowing, updateActiveRailItem]);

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
      scheduleRailSync();
      if (!followOutput || !followingRef.current) return;
      scrollToEnd(reduce || !smooth ? 'auto' : 'smooth');
    });
    observer.observe(content);

    return () => observer.disconnect();
  }, [followOutput, reduce, scheduleRailSync, scrollToEnd, smooth]);

  useEffect(() => {
    if (navigation !== 'rail') {
      railTargetsRef.current.clear();
      setRailItems([]);
      setRailOverflowing(false);
      return;
    }

    const content = contentRef.current;
    const viewport = viewportRef.current;
    if (!content || !viewport) return;

    scheduleRailSync();
    const mutationObserver = typeof MutationObserver === 'undefined' ? null : new MutationObserver(scheduleRailSync);
    mutationObserver?.observe(content, {
      childList: true,
      characterData: true,
      subtree: true,
    });

    const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(scheduleRailSync);
    resizeObserver?.observe(content);
    resizeObserver?.observe(viewport);

    return () => {
      mutationObserver?.disconnect();
      resizeObserver?.disconnect();
    };
  }, [navigation, scheduleRailSync]);

  useEffect(
    () => () => {
      if (scrollTimerRef.current) window.clearTimeout(scrollTimerRef.current);
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
      if (railFrameRef.current) cancelAnimationFrame(railFrameRef.current);
    },
    [],
  );

  const scrollToRailItem = useCallback(
    (item: PreviewRailItem, via?: { pointer: boolean }) => {
      // Craeftware: a tick chosen from the keyboard scrolls at once (BRIEF §4.3)
      const behavior = reduce || !smooth || via?.pointer === false ? 'auto' : 'smooth';
      const viewport = viewportRef.current;
      const target = railTargetsRef.current.get(item.id);
      if (!viewport || !target) return;

      const lastItem = railItems.at(-1)?.id === item.id;
      setActiveRailId(item.id);
      if (lastItem) {
        setFollowing(true);
        scrollToEnd(behavior);
        return;
      }

      setFollowing(false);
      programmaticScrollRef.current = true;
      const viewportRect = viewport.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const top =
        viewport.scrollTop + targetRect.top - viewportRect.top - (viewport.clientHeight - targetRect.height) / 2;

      if (typeof viewport.scrollTo === 'function') {
        // Craeftware: as above, a returned Promise must not surface
        const result = viewport.scrollTo({ top, behavior }) as unknown;
        if (result instanceof Promise) result.catch(() => {});
      } else {
        viewport.scrollTop = top;
      }
      releaseAfterScroll(viewport, behavior);
    },
    [railItems, reduce, releaseAfterScroll, scrollToEnd, setFollowing, smooth],
  );

  const viewport = (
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
        'h-full overflow-y-auto overscroll-contain outline-none [overflow-anchor:none] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
        navigation === 'rail'
          ? '[-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
          : '[scrollbar-gutter:stable]',
        // Craeftware: no room taken on one side for the rail (beUI's pe-10): it moved the messages off the axis of
        // what is under them, once there were enough of them. The content keeps that room on both sides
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
  );

  const jumpToLatest = (event: MouseEvent<HTMLButtonElement>) => {
    setFollowing(true);
    // Craeftware: Enter or Space (a click with no pointer, detail 0) scrolls at once (BRIEF §4.3)
    scrollToEnd(reduce || !smooth || event.detail === 0 ? 'auto' : 'smooth');
  };
  const showJump = jumpButton && followOutput && !atLiveEdge;

  return (
    <div data-slot="message-scroller" className={cn('relative min-h-0', className)} {...props}>
      {navigation === 'rail' ? (
        <PreviewRail
          items={railOverflowing ? railItems : []}
          label={navigationLabel ?? t('navigationLabel')}
          activeId={activeRailId}
          onItemSelect={scrollToRailItem}
          previewSide="before"
          highlightActive
          itemSize={railItemSize}
          className="h-full min-h-0 overflow-hidden"
          previewContainerClassName="end-8 start-3"
          previewClassName="me-1 w-64 max-w-full [&_[data-slot=preview-rail-card]]:h-20 [&_[data-slot=preview-rail-card]]:overflow-hidden [&_[data-slot=preview-rail-card]]:p-3 [&_[data-slot=preview-rail-title]]:line-clamp-1 [&_[data-slot=preview-rail-title]]:text-xs [&_[data-slot=preview-rail-title]]:leading-4 [&_[data-slot=preview-rail-description]]:line-clamp-2 [&_[data-slot=preview-rail-description]]:text-xs [&_[data-slot=preview-rail-description]]:leading-4"
          railClassName={cn(
            'absolute inset-y-3 end-1 w-7 content-center-safe overflow-y-auto py-1 [scrollbar-width:none] [&_[data-slot=preview-rail-item]]:w-7 [&_[data-slot=preview-rail-item]]:justify-end [&_[data-slot=preview-rail-tick]]:h-px [&_[data-slot=preview-rail-tick]]:w-4 [&_[data-slot=preview-rail-tick]]:origin-right rtl:[&_[data-slot=preview-rail-tick]]:origin-left',
            railOverflowing ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0',
            railClassName,
          )}
        >
          {viewport}
        </PreviewRail>
      ) : (
        viewport
      )}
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
