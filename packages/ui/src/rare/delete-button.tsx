/*
 * Rare UI: Delete button (https://rareui.com), adapted for Craeftware (D100): deleting asks in place, no
 * dialog. Changes: 32 px like our other header buttons, our tokens with the destructive red on the
 * confirm check, labels from the app's catalogue, timings under 300 ms (BRIEF §4.3), the confirm
 * panel opening toward the end side in both reading directions, and onOpenChange (D105).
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
import { useEffect, useRef, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import {
  animate,
  AnimatePresence,
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useTransform,
  type Transition,
} from 'motion/react';
import { cn } from '@craeftware/ui/lib/utils';

const HINGE = '3px 6px';
const LID_OPEN = -35;
const WALL_TOP = 6;
const WALL_TOP_OPEN = 13.5;
const WALL_BASE = 20;

const TILE = 32;
const PANEL = 64;
const HOLD = { deleted: 1400, kept: 600 };

const EASE = [0.32, 0.72, 0, 1] as const;
const EASE_LID = [0.34, 1.1, 0.64, 1] as const;

const WIDTH = { duration: 0.26, ease: EASE } as const;
const LID = { duration: 0.26, ease: EASE_LID } as const;
const WALL = { duration: 0.24, ease: EASE } as const;
const IN = { duration: 0.2, ease: EASE, delay: 0.06 } as const;
const OUT = { duration: 0.14, ease: EASE } as const;
const TAP = { duration: 0.2, ease: EASE } as const;
const SWAP = { duration: 0.22, ease: EASE } as const;
const SETTLE = { duration: 0.28, ease: EASE } as const;
const PRESS = {
  type: 'spring',
  stiffness: 520,
  damping: 30,
  mass: 0.5,
} as const;
const INSTANT = { duration: 0 } as const;

const SURFACE = 'bg-transparent hover:bg-accent/60';
const RECESS = 'bg-muted';
const GLYPH = 'text-muted-foreground hover:text-foreground';
const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-ring';
const ACCENT = 'var(--destructive)';

const LIFT = 'shadow-[inset_0_0_0_1px_var(--border)]';

const CIRCLE = `grid size-6 place-items-center rounded-full bg-background transition-colors duration-100 hover:bg-accent ${FOCUS} ${LIFT}`;

const ICON = {
  viewBox: '0 0 24 24',
  fill: 'none',
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;

const panelMotion = {
  hidden: { opacity: 0, x: -6, transition: OUT },
  shown: { opacity: 1, x: 0, transition: { ...IN, staggerChildren: 0.07 } },
};

const circleMotion = {
  hidden: { opacity: 0, scale: 0.9, transition: OUT },
  shown: { opacity: 1, scale: 1, transition: IN },
};

function Circle({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  const reduced = useReducedMotion() ?? false;

  return (
    <motion.div className="flex" variants={reduced ? undefined : circleMotion}>
      <motion.button
        type="button"
        aria-label={label}
        onClick={onClick}
        whileHover={reduced ? undefined : { scale: 1.03 }}
        whileTap={reduced ? undefined : { scale: 0.84 }}
        transition={PRESS}
        className={CIRCLE}
      >
        <svg {...ICON} width="12" height="12" stroke="currentColor" strokeWidth="3.5">
          {children}
        </svg>
      </motion.button>
    </motion.div>
  );
}

type Status = 'idle' | 'deleted' | 'kept';

export type DeleteButtonProps = Omit<
  ComponentProps<'div'>,
  'onAnimationStart' | 'onDrag' | 'onDragStart' | 'onDragEnd'
> & {
  onConfirm?: () => void;
  onCancel?: () => void;
  /** Told when the confirm panel opens and closes, so the row around it can make room (D105). */
  onOpenChange?: (open: boolean) => void;
  labels: { delete: string; confirm: string; cancel: string; deleted: string; kept: string };
};

export function DeleteButton({ className, onConfirm, onCancel, onOpenChange, labels, ...props }: DeleteButtonProps) {
  const reduced = useReducedMotion() ?? false;
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<Status>('idle');
  const trigger = useRef<HTMLButtonElement>(null);
  const timing = (transition: Transition) => (reduced ? INSTANT : transition);

  const top = useMotionValue(WALL_TOP);
  const wall = useTransform(top, (y) => WALL_BASE - y);
  const bin = useMotionTemplate`M19 ${top}v${wall}a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V${top}`;
  const settle = useMotionValue(1);

  useEffect(() => {
    const walls = animate(top, open ? WALL_TOP_OPEN : WALL_TOP, reduced ? INSTANT : WALL);
    return () => walls.stop();
  }, [open, reduced, top]);

  useEffect(() => {
    if (status === 'idle') return;
    const nudge = status === 'kept' && !reduced ? animate(settle, [1, 0.86, 1], SETTLE) : null;
    const done = setTimeout(() => setStatus('idle'), HOLD[status]);
    return () => {
      nudge?.stop();
      clearTimeout(done);
    };
  }, [status, reduced, settle]);

  const resolve = (next: Exclude<Status, 'idle'>) => {
    setOpen(false);
    onOpenChange?.(false);
    setStatus(next);
    trigger.current?.focus();
    (next === 'deleted' ? onConfirm : onCancel)?.();
  };

  return (
    <motion.div
      data-slot="delete-button"
      data-state={open ? 'open' : 'closed'}
      data-status={status}
      className={cn('relative h-8 rounded-lg transition-colors duration-100', SURFACE, GLYPH, className)}
      animate={{ width: open ? TILE + PANEL : TILE }}
      transition={timing(WIDTH)}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) resolve('kept');
      }}
      {...props}
    >
      <motion.button
        ref={trigger}
        type="button"
        aria-label={labels.delete}
        aria-expanded={open}
        onClick={() => {
          if (open) return resolve('kept');
          setStatus('idle');
          setOpen(true);
          onOpenChange?.(true);
        }}
        whileTap={reduced ? undefined : { scale: 0.94 }}
        transition={TAP}
        className={cn('relative z-10 grid size-8 place-items-center rounded-lg', FOCUS)}
      >
        <AnimatePresence mode="wait" initial={false}>
          {status === 'deleted' ? (
            <motion.svg
              key="done"
              {...ICON}
              width="16"
              height="16"
              stroke={ACCENT}
              strokeWidth="2.5"
              initial={{ opacity: 0, scale: 0.6 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.6 }}
              transition={timing(SWAP)}
            >
              <motion.path
                d="M4 12.5 9.5 18 20 7"
                initial={reduced ? undefined : { pathLength: 0 }}
                animate={reduced ? undefined : { pathLength: 1 }}
                transition={SETTLE}
              />
            </motion.svg>
          ) : (
            <motion.svg
              key="bin"
              {...ICON}
              width="16"
              height="16"
              stroke="currentColor"
              strokeWidth="2"
              className="overflow-visible"
              style={{ scale: settle }}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={timing(SWAP)}
            >
              <motion.path d={bin} />
              <motion.g
                style={{ transformBox: 'view-box', transformOrigin: HINGE }}
                animate={{ rotate: open ? LID_OPEN : 0 }}
                transition={timing(LID)}
              >
                <path d="M3 6h18" />
                <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              </motion.g>
            </motion.svg>
          )}
        </AnimatePresence>
      </motion.button>

      <span role="status" aria-live="polite" className="sr-only">
        {status === 'deleted' ? labels.deleted : status === 'kept' ? labels.kept : ''}
      </span>

      <AnimatePresence>
        {open && (
          <motion.div
            key="panel"
            style={{ width: PANEL }}
            className={cn('absolute inset-y-0 end-0 flex items-center justify-center gap-1.5 rounded-lg', RECESS)}
            variants={reduced ? undefined : panelMotion}
            initial="hidden"
            animate="shown"
            exit="hidden"
          >
            <span
              aria-hidden
              className={cn(
                'absolute -start-1.25 top-1/2 z-20 h-2.5 w-1.5 -translate-y-1/2 [clip-path:polygon(100%_0,0_50%,100%_100%)] rtl:-scale-x-100',
                RECESS,
              )}
            />
            <Circle label={labels.confirm} onClick={() => resolve('deleted')}>
              <path d="M4 12.5 9.5 18 20 7" stroke={ACCENT} />
            </Circle>
            <Circle label={labels.cancel} onClick={() => resolve('kept')}>
              <path d="M6 6 18 18M18 6 6 18" />
            </Circle>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

export default DeleteButton;
