// beui.dev/components/agents/agent-activity (MIT, © 2026 Saurabh Chauhan; registry
// https://beui.dev/r/agent-activity.json, checked 2026-12-21, no Pro key). Craeftware (D131): Phosphor icons
// (Phosphor has no stroke width: beUI's strokeWidth props dropped), logical sides, our tokens (success and
// destructive for added and removed lines, at File Diff's contrast); an active step stops pulsing under
// reduced motion.
import {
  Brain,
  Chat,
  Check,
  Circle,
  FileText,
  Globe,
  ImageSquare,
  MagnifyingGlass,
  PencilLine,
  TerminalWindow,
  Wrench,
} from '@phosphor-icons/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { IconSwap } from '@craeftware/ui/agents/icon-swap';
import { EASE_OUT, SPRING_LAYOUT } from '@craeftware/ui/lib/ease';
import { cn } from '@craeftware/ui/lib/utils';
import type { AgentActivityTranslate } from './messages';
import type {
  AgentActivityItem,
  AgentActivitySearch,
  AgentActivityStep,
  AgentActivityText,
  AgentActivityTool,
  AgentActivityTrace,
  AgentSearchResult,
} from './types';

// Readable on the light theme's tints (axe: 4.5:1), the plain token on the dark one (as in File Diff).
const ADDED_TEXT = 'text-[color-mix(in_oklab,var(--success)_60%,black)] dark:text-success';
const REMOVED_TEXT = 'text-[color-mix(in_oklab,var(--destructive)_75%,black)] dark:text-destructive';

function StepRow({ item }: { item: AgentActivityStep }) {
  const state = item.status ?? 'complete';
  const reduce = useReducedMotion() ?? false;

  return (
    <div className="flex min-h-7 items-start gap-2.5 rounded-md px-1.5 py-1">
      {/* The marker morphs as the step moves on: a finished step's dot
          blurs into its check rather than snapping. */}
      <span
        aria-hidden="true"
        className="relative mt-0.5 grid size-4 shrink-0 place-items-center text-muted-foreground/70"
      >
        <IconSwap id={state}>
          {state === 'complete' ? (
            <Check className="size-4" />
          ) : state === 'active' ? (
            <span className="relative grid size-3 place-items-center">
              <motion.span
                className="absolute inset-0 rounded-full bg-foreground/10"
                // Craeftware: still under reduced motion (beUI pulses regardless)
                animate={reduce ? { opacity: 0.6 } : { opacity: [0.35, 0.8, 0.35] }}
                transition={
                  reduce ? { duration: 0 } : { duration: 1.5, ease: 'easeInOut', repeat: Number.POSITIVE_INFINITY }
                }
              />
              <span className="size-1.5 rounded-full bg-foreground/60" />
            </span>
          ) : (
            <Circle className="size-3" />
          )}
        </IconSwap>
      </span>
      <span
        className={cn(
          'min-w-0 flex-1 leading-5',
          state === 'pending' ? 'text-muted-foreground/55' : 'text-foreground/90',
        )}
      >
        {item.label}
      </span>
      {item.meta ? <span className="shrink-0 leading-5 text-muted-foreground/55">{item.meta}</span> : null}
    </div>
  );
}

function TextRow({ item }: { item: AgentActivityText }) {
  return <div className="rounded-md px-1.5 py-1 leading-5 text-muted-foreground">{item.content}</div>;
}

function SearchResultRow({ result }: { result: AgentSearchResult }) {
  const content = (
    <>
      <span aria-hidden="true" className="grid size-5 shrink-0 place-items-center text-muted-foreground">
        {result.icon ?? <Globe className="size-3" />}
      </span>
      <span className="min-w-0 truncate font-medium text-foreground/90">{result.title}</span>
      {result.domain ? <span className="min-w-0 truncate text-muted-foreground/55">{result.domain}</span> : null}
    </>
  );
  const className = cn(
    'flex min-h-7 items-center gap-2 rounded-md px-1.5 py-1 text-start outline-none transition-colors',
    result.url && 'hover:bg-foreground/[0.04] focus-visible:ring-2 focus-visible:ring-ring',
  );

  return result.url ? (
    <a href={result.url} className={className}>
      {content}
    </a>
  ) : (
    <div className={className}>{content}</div>
  );
}

function SearchRow({ item, t }: { item: AgentActivitySearch; t: AgentActivityTranslate }) {
  const reduce = useReducedMotion() ?? false;
  const enter = reduce ? { opacity: 1 } : { opacity: 0, y: 6 };
  const visible = { opacity: 1, y: 0 };
  const exit = reduce ? { opacity: 0 } : { opacity: 0, y: -3 };
  const transition = reduce
    ? { duration: 0 }
    : {
        opacity: { duration: 0.18, ease: EASE_OUT },
        y: SPRING_LAYOUT,
        layout: SPRING_LAYOUT,
      };

  return (
    <div className="space-y-0.5">
      <div className="flex min-h-7 items-center gap-2.5 rounded-md px-1.5 py-1 text-muted-foreground">
        <MagnifyingGlass aria-hidden="true" className="size-4 shrink-0" />
        <span className="min-w-0 truncate">{item.query}</span>
      </div>
      {item.results?.length ? (
        <div className="space-y-0.5 ps-4">
          <AnimatePresence initial mode="popLayout">
            {item.results.map((result) => (
              <motion.div
                layout="position"
                key={result.id}
                initial={enter}
                animate={visible}
                exit={exit}
                transition={transition}
              >
                <SearchResultRow result={result} />
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      ) : null}
      <AnimatePresence initial>
        {item.moreCount ? (
          <motion.div
            key="more-results"
            initial={enter}
            animate={visible}
            exit={exit}
            transition={transition}
            className="px-1.5 py-1 ps-8 text-muted-foreground/55"
          >
            {t('moreResults', { count: item.moreCount })}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

function ActionIcon({ action }: { action: string }) {
  if (action === 'read') return <FileText className="size-4" />;
  if (action === 'edit' || action === 'write') {
    return <PencilLine className="size-4" />;
  }
  if (action === 'run') return <TerminalWindow className="size-4" />;
  return <Wrench className="size-4" />;
}

const KNOWN_ACTIONS = ['read', 'edit', 'write', 'run'] as const;

function ToolRow({ item, t }: { item: AgentActivityTool; t: AgentActivityTranslate }) {
  const known = KNOWN_ACTIONS.find((action) => action === item.action);
  const action = known ? t(known) : item.action.charAt(0).toUpperCase() + item.action.slice(1);

  return (
    <div className="flex min-h-8 min-w-0 items-center gap-2.5 rounded-md px-1.5 py-0.5 leading-5">
      <span aria-hidden="true" className="grid size-4 shrink-0 place-items-center text-muted-foreground/70">
        <ActionIcon action={item.action} />
      </span>
      <span className="shrink-0 font-medium text-foreground/90">{action}</span>
      <span className="min-w-0 flex-1 truncate rounded-full bg-muted/80 px-2.5 py-1 font-mono text-xs text-muted-foreground/70">
        {item.target}
      </span>
      {typeof item.additions === 'number' || typeof item.deletions === 'number' ? (
        <span className="flex shrink-0 items-center gap-2 font-mono tabular-nums">
          {typeof item.additions === 'number' ? <span className={ADDED_TEXT}>+{item.additions}</span> : null}
          {typeof item.deletions === 'number' ? <span className={REMOVED_TEXT}>−{item.deletions}</span> : null}
        </span>
      ) : null}
    </div>
  );
}

function TraceIcon({ kind }: { kind: AgentActivityTrace['kind'] }) {
  if (kind === 'thinking') return <Brain className="size-4" />;
  if (kind === 'message') return <Chat className="size-4" />;
  if (kind === 'write') return <PencilLine className="size-4" />;
  if (kind === 'run') return <TerminalWindow className="size-4" />;
  if (kind === 'read') return <ImageSquare className="size-4" />;
  return <Wrench className="size-4" />;
}

function TraceRow({ item }: { item: AgentActivityTrace }) {
  return (
    <div className="grid min-h-8 grid-cols-[1rem_auto_minmax(0,1fr)] items-center gap-2.5 rounded-md px-1.5 py-0.5">
      <span aria-hidden="true" className="grid size-4 place-items-center text-muted-foreground/70">
        {item.icon ?? <TraceIcon kind={item.kind} />}
      </span>
      <span className="font-medium text-foreground/90">{item.label}</span>
      {item.detail ? (
        <span className="min-w-0 truncate rounded-full bg-muted/80 px-2.5 py-1 font-mono text-xs text-muted-foreground/70">
          {item.detail}
        </span>
      ) : (
        <span />
      )}
    </div>
  );
}

export function ActivityRow({ item, t }: { item: AgentActivityItem; t: AgentActivityTranslate }) {
  if (item.type === 'text') return <TextRow item={item} />;
  if (item.type === 'search') return <SearchRow item={item} t={t} />;
  if (item.type === 'tool') return <ToolRow item={item} t={t} />;
  if (item.type === 'trace') return <TraceRow item={item} />;
  return <StepRow item={item} />;
}
