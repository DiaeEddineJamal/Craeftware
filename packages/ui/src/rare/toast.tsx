/*
 * Rare UI: Toast (https://rareui.com), adapted for Craeftware (D101): every notification in both apps.
 * Changes: our tokens (status tiles in success, destructive, warning and info), the close button's
 * name from the app's texts, the close corner on the start side, and the stack's region named for
 * screen readers in the interface language.
 *
 * Copyright (c) 2026 Swami Malode
 * MIT + Commons Clause License Condition v1.0 + Attribution. Permission is granted to use, copy,
 * modify, merge, publish and distribute the Software as part of an application, website or product.
 * The copyright notice and this permission notice shall be included in all copies or substantial
 * portions of the Software. Any project that ships any part of the Software must credit Rare UI with
 * a visible link to https://rareui.com (Craeftware: Settings → About). You may not sell, sublicense or
 * redistribute the components themselves, alone, in a bundle, or as a ported version. THE SOFTWARE
 * IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.
 */
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { getSvgPath } from 'figma-squircle';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Toaster as Sonner, toast as sonner, type ExternalToast, type ToasterProps } from 'sonner';
import { cn } from '@craeftware/ui/lib/utils';

/** The close button's name, set by the Toaster from the app's texts. */
let dismissLabel = 'Dismiss';

export type ToastType = 'default' | 'success' | 'error' | 'warning' | 'info' | 'loading';

export type ToastAction = {
  label: string;
  onClick: () => void;
};

// sonner's own styling options don't reach a custom toast, so they're left out
type SonnerStyling =
  | 'icon'
  | 'richColors'
  | 'invert'
  | 'closeButton'
  | 'unstyled'
  | 'classNames'
  | 'descriptionClassName'
  | 'cancel'
  | 'cancelButtonStyle'
  | 'actionButtonStyle';

export type ToastOptions = Omit<ExternalToast, SonnerStyling | 'description' | 'action'> & {
  description?: ReactNode;
  action?: ToastAction;
};

export type ToastPromiseMessages<T> = {
  loading: ReactNode;
  success: ReactNode | ((data: T) => ReactNode);
  error: ReactNode | ((error: unknown) => ReactNode);
};

// card radius = tile radius + padding, so the corners stay concentric
const PADDING = 10;
const TILE = 36;
const TILE_RADIUS = 11;
const CARD_RADIUS = TILE_RADIUS + PADDING;

const squircle = (width: number, height: number, radius: number) =>
  getSvgPath({ width, height, cornerRadius: radius, cornerSmoothing: 1 });

const TILE_CLIP = `path('${squircle(TILE, TILE, TILE_RADIUS)}')`;

const TONES: Record<Exclude<ToastType, 'default'>, string> = {
  success: 'bg-success text-white',
  error: 'bg-destructive text-white',
  warning: 'bg-warning text-white',
  info: 'bg-info text-white',
  loading: 'bg-muted text-muted-foreground',
};

const POP = { type: 'spring', stiffness: 520, damping: 30 } as const;
// critically damped, so the tile eases in without the glyph's bounce
const SETTLE = { type: 'spring', stiffness: 320, damping: 36 } as const;
const DRAW = { duration: 0.3, delay: 0.1, ease: 'easeOut' } as const;
// sonner's enter slide is 400ms, so the icon waits for most of it before popping in
const ARRIVAL = 0.32;
const INSTANT = { duration: 0 } as const;
// a promise result waits for the spinner to leave, then the tile gives one small bump
const LEAVE = { duration: 0.14, ease: 'easeIn' } as const;
const BUMP = {
  duration: 0.4,
  delay: LEAVE.duration,
  ease: 'easeOut' as const,
  times: [0, 0.4, 1],
};

function Glyph({ type, reduced, delay }: { type: ToastType; reduced: boolean; delay: number }) {
  const stroke = {
    initial: reduced ? false : { pathLength: 0 },
    animate: { pathLength: 1 },
    transition: reduced ? INSTANT : { ...DRAW, delay: DRAW.delay + delay },
  } as const;

  if (type === 'loading') {
    return (
      <svg
        viewBox="0 0 24 24"
        className="size-[18px] animate-spin motion-reduce:animate-none"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.75}
        strokeLinecap="round"
      >
        <circle cx="12" cy="12" r="8" strokeOpacity={0.25} />
        <path d="M12 4a8 8 0 0 1 8 8" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      className="size-[18px]"
      fill="none"
      stroke="currentColor"
      strokeWidth={3}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {type === 'success' && <motion.path d="M6 12.5l4 4 8-9" {...stroke} />}
      {type === 'error' && (
        <>
          <motion.path d="M7.5 7.5l9 9" {...stroke} />
          <motion.path d="M16.5 7.5l-9 9" {...stroke} />
        </>
      )}
      {type === 'warning' && (
        <>
          <motion.path d="M12 6v7" {...stroke} />
          <circle cx="12" cy="18" r="1.6" fill="currentColor" stroke="none" />
        </>
      )}
      {type === 'info' && (
        <>
          <circle cx="12" cy="6.25" r="1.6" fill="currentColor" stroke="none" />
          <motion.path d="M12 11v7" {...stroke} />
        </>
      )}
    </svg>
  );
}

function ToastIcon({ type }: { type: Exclude<ToastType, 'default'> }) {
  const reduced = useReducedMotion() ?? false;
  // only the first icon waits for the toast to land; a promise swap animates right away
  const [arrivingType] = useState(type);
  const settled = type !== arrivingType;
  const delay = settled ? 0 : ARRIVAL;

  return (
    <motion.span
      aria-hidden
      data-slot="toast-icon"
      initial={reduced ? false : { scale: 0.85, opacity: 0 }}
      animate={{ scale: settled ? [1, 1.08, 1] : 1, opacity: 1 }}
      transition={reduced ? INSTANT : settled ? { scale: BUMP } : { ...SETTLE, delay: ARRIVAL - 0.08 }}
      style={{ width: TILE, height: TILE, clipPath: TILE_CLIP }}
      className={cn('relative shrink-0 transition-colors duration-200 motion-reduce:transition-none', TONES[type])}
    >
      <AnimatePresence initial={!reduced} mode="wait">
        <motion.span
          key={type}
          initial={{ scale: 0.4, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{
            scale: 0.5,
            opacity: 0,
            transition: reduced ? INSTANT : LEAVE,
          }}
          transition={reduced ? INSTANT : { ...POP, delay }}
          className="absolute inset-0 grid place-items-center"
        >
          <Glyph type={type} reduced={reduced} delay={delay} />
        </motion.span>
      </AnimatePresence>
    </motion.span>
  );
}

// offset size, not getBoundingClientRect: sonner scales stacked toasts and that would skew the path
function useBoxSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setSize({ width: el.offsetWidth, height: el.offsetHeight }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return [ref, size] as const;
}

type ToastCardProps = Omit<ComponentProps<'div'>, 'title'> & {
  toastId: string | number;
  type: ToastType;
  title: ReactNode;
  description?: ReactNode;
  action?: ToastAction;
  dismissible?: boolean;
};

export function ToastCard({
  toastId,
  type,
  title,
  description,
  action,
  dismissible = true,
  className,
  ...props
}: ToastCardProps) {
  const [cardRef, { width, height }] = useBoxSize<HTMLDivElement>();
  const outline = width > 0 ? squircle(width, height, CARD_RADIUS) : null;

  return (
    <div
      data-slot="toast"
      data-type={type}
      {...props}
      // drop-shadow, since a box-shadow would be cut off by the squircle clip; its blur reads about twice a box-shadow's
      className={cn(
        'relative h-full w-full [filter:drop-shadow(0_1px_1px_rgba(0,0,0,0.05))_drop-shadow(0_2px_5px_rgba(0,0,0,0.06))] dark:[filter:drop-shadow(0_1px_1px_rgba(0,0,0,0.3))_drop-shadow(0_2px_5px_rgba(0,0,0,0.3))]',
        className,
      )}
    >
      <div
        ref={cardRef}
        style={{
          padding: PADDING,
          borderRadius: CARD_RADIUS,
          clipPath: outline ? `path('${outline}')` : undefined,
        }}
        className="relative flex h-full items-center bg-popover"
      >
        {outline && (
          <svg aria-hidden width={width} height={height} className="pointer-events-none absolute inset-0">
            {/* half the stroke is clipped away, leaving a 1px inner hairline */}
            <path d={outline} fill="none" strokeWidth={2} className="stroke-foreground/10" />
          </svg>
        )}
        {/* sonner squeezes back toasts to the front one's height, so their content hides */}
        <div className="flex min-w-0 flex-1 items-center gap-3 transition-opacity duration-300 group-data-[expanded=false]/toast:group-data-[front=false]/toast:opacity-0 motion-reduce:transition-none">
          {type !== 'default' && <ToastIcon type={type} />}
          <div className={cn('flex min-h-9 min-w-0 flex-1 flex-col justify-center', type === 'default' && 'ps-1.5')}>
            <p data-slot="toast-title" className="text-sm font-medium leading-5 text-popover-foreground">
              {title}
            </p>
            {description && (
              <p data-slot="toast-description" className="text-[13px] leading-[18px] text-muted-foreground">
                {description}
              </p>
            )}
          </div>
          {action && (
            <button
              type="button"
              data-slot="toast-action"
              onClick={() => {
                action.onClick();
                sonner.dismiss(toastId);
              }}
              style={{ borderRadius: TILE_RADIUS }}
              className="h-9 shrink-0 cursor-pointer bg-muted px-3.5 text-[13px] font-medium text-foreground outline-none transition-[background-color,transform] hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring active:scale-95 motion-reduce:transition-none"
            >
              {action.label}
            </button>
          )}
        </div>
      </div>
      {dismissible && (
        <button
          type="button"
          aria-label={dismissLabel}
          data-slot="toast-close"
          onClick={() => sonner.dismiss(toastId)}
          // sits on the corner, outside the clipped card, so it never pushes the content around
          className="absolute -start-1.5 -top-1.5 grid size-5 cursor-pointer place-items-center rounded-full bg-popover text-muted-foreground opacity-0 shadow-[0_0_0_1px_var(--border)] outline-none transition-[opacity,color] hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring group-hover/toast:opacity-100 motion-reduce:transition-none [@media(hover:none)]:hidden"
        >
          <svg
            viewBox="0 0 24 24"
            className="size-2.5"
            fill="none"
            stroke="currentColor"
            strokeWidth={3}
            strokeLinecap="round"
            aria-hidden
          >
            <path d="M7 7l10 10M17 7L7 17" />
          </svg>
        </button>
      )}
    </div>
  );
}

function show(type: ToastType, title: ReactNode, { description, action, ...options }: ToastOptions = {}) {
  return sonner.custom(
    (id) => (
      <ToastCard
        toastId={id}
        type={type}
        title={title}
        description={description}
        action={action}
        dismissible={options.dismissible}
      />
    ),
    // loading stays up until it is updated or dismissed
    type === 'loading' ? { ...options, duration: options.duration ?? Infinity } : options,
  );
}

const message = <V,>(value: ReactNode | ((input: V) => ReactNode), input: V) =>
  typeof value === 'function' ? value(input) : value;

function promise<T>(
  task: Promise<T> | (() => Promise<T>),
  messages: ToastPromiseMessages<T>,
  options: ToastOptions = {},
) {
  const id = show('loading', messages.loading, {
    ...options,
    duration: Infinity,
  });
  // same id swaps the content in place; duration is passed so the loading Infinity doesn't stick
  const settle = (type: ToastType, title: ReactNode) =>
    show(type, title, { ...options, id, duration: options.duration });

  const pending = typeof task === 'function' ? task() : task;
  // catch after then, so a throwing success message still leaves the spinner
  pending
    .then((data) => settle('success', message(messages.success, data)))
    .catch((error) => settle('error', message(messages.error, error)));
  return pending;
}

const variant = (type: ToastType) => (title: ReactNode, options?: ToastOptions) => show(type, title, options);

export const toast = Object.assign(variant('default'), {
  success: variant('success'),
  error: variant('error'),
  warning: variant('warning'),
  info: variant('info'),
  loading: variant('loading'),
  promise,
  dismiss: sonner.dismiss,
});

const subscribe = () => () => {};

export type RareToasterProps = Omit<ToasterProps, 'theme' | 'richColors' | 'invert' | 'closeButton' | 'icons'> & {
  dismissLabel?: string;
};

export function Toaster({
  position = 'bottom-right',
  gap = 10,
  toastOptions,
  dismissLabel: dismiss,
  ...props
}: RareToasterProps) {
  useEffect(() => {
    if (dismiss) dismissLabel = dismiss;
  }, [dismiss]);
  const mounted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  if (!mounted) return null;

  // portaled so a z-index or transform on an ancestor can't trap or clip the stack
  return createPortal(
    <Sonner
      position={position}
      gap={gap}
      {...props}
      toastOptions={{
        unstyled: true,
        ...toastOptions,
        classNames: {
          ...toastOptions?.classNames,
          toast: cn('group/toast w-full', toastOptions?.classNames?.toast),
        },
      }}
    />,
    document.body,
  );
}

export default Toaster;
