/*
 * The helpers an AI started, in the conversation (DECISIONS.md D195): one card for those of a turn and one for each
 * workflow, with a square for each helper. It opens the Tasks panel. Above the message box, how many are at work.
 */
import { CaretRight, UsersThree } from '@phosphor-icons/react';
import { cn } from '@craeftware/ui/lib/utils';
import { useI18n } from '@/i18n/i18n';
import { atWork, spanOf, useElapsed, useNow, useTasks, type Helper, type HelperState } from './tasks';

const SQUARE: Record<HelperState, string> = {
  waiting: 'border border-border-strong bg-transparent',
  working: 'bg-primary animate-pulse motion-reduce:animate-none',
  done: 'bg-foreground/45',
  failed: 'bg-destructive',
  stopped: 'bg-foreground/15',
};

/** A square for each helper; the words beside them say the same. */
export function Squares({ helpers }: { helpers: Helper[] }) {
  return (
    <span aria-hidden className="flex max-w-40 flex-wrap items-center gap-1">
      {helpers.map((h) => (
        <span key={h.id} title={h.name} className={cn('size-2.5 rounded-[3px]', SQUARE[h.state ?? 'waiting'])} />
      ))}
    </span>
  );
}

/** What some helpers come to: "2 of 3 done · 1 failed · 12 s". */
export function useCrewText() {
  const { t } = useI18n();
  const elapsed = useElapsed();
  return (helpers: Helper[], now: number) => {
    const count = (s: HelperState) => helpers.filter((h) => h.state === s).length;
    const time = spanOf(helpers, now);
    return [
      helpers.length > 1
        ? t('tasks_done_of', { n: count('done'), total: helpers.length })
        : t(`tasks_st_${helpers[0]?.state ?? 'waiting'}`),
      helpers.length > 1 && count('failed') ? t('ai_ran_failed', { n: count('failed') }) : '',
      helpers.length > 1 && count('stopped') ? t('tasks_n_stopped', { n: count('stopped') }) : '',
      time ? elapsed(time) : '',
    ]
      .filter(Boolean)
      .join(' · ');
  };
}

function Card({ title, helpers, onOpen }: { title: string; helpers: Helper[]; onOpen?(): void }) {
  const { t } = useI18n();
  const now = useNow(helpers.some(atWork));
  const text = useCrewText();
  return (
    <button
      type="button"
      disabled={!onOpen}
      onClick={onOpen}
      className="group flex w-full max-w-md min-w-0 items-center gap-3 rounded-xl border bg-card px-3.5 py-2.5 text-start outline-none transition-colors enabled:hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
    >
      <UsersThree aria-hidden className="size-5 shrink-0 text-muted-foreground" />
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="truncate text-sm font-medium" dir="auto">
          {title || t('tasks_helper')}
        </span>
        <span className="truncate text-xs text-muted-foreground tabular-nums">{text(helpers, now)}</span>
      </span>
      <Squares helpers={helpers} />
      {onOpen ? (
        <CaretRight
          aria-hidden
          className="size-3.5 shrink-0 text-muted-foreground/70 group-hover:text-foreground rtl:-scale-x-100"
        />
      ) : null}
    </button>
  );
}

/** The cards of a turn. */
export function HelperCards({ helpers }: { helpers: Helper[] }) {
  const { t } = useI18n();
  const tasks = useTasks();
  if (!helpers.length) return null;
  const flows = helpers.filter((h) => h.kind === 'flow');
  const alone = helpers.filter((h) => h.kind !== 'flow' && !h.group);
  return (
    <div className="grid w-full gap-2">
      {alone.length ? (
        <Card
          title={alone.length === 1 ? (alone[0]!.name ?? '') : t('tasks_helpers', { n: alone.length })}
          helpers={alone}
          onOpen={tasks ? () => tasks.open(alone.length === 1 ? { helper: alone[0]!.id } : undefined) : undefined}
        />
      ) : null}
      {flows.map((f) => {
        const own = helpers.filter((h) => h.group === f.id);
        return (
          <Card
            key={f.id}
            title={f.name ?? ''}
            helpers={own.length ? own : [f]}
            onOpen={tasks ? () => tasks.open({ helper: f.id }) : undefined}
          />
        );
      })}
    </div>
  );
}

/** Above the message box: how many work now, and the way to them. */
export function TasksRunning({ helpers }: { helpers: Helper[] }) {
  const { t } = useI18n();
  const tasks = useTasks();
  const n = helpers.filter((h) => h.state === 'working' && !helpers.some((x) => x.group === h.id)).length;
  if (!n || !tasks) return null;
  return (
    <button
      type="button"
      onClick={() => tasks.open()}
      className="mb-2 inline-flex h-7 items-center gap-2 rounded-full border bg-card px-3 text-xs text-muted-foreground shadow-sm outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span aria-hidden className="size-2 animate-pulse rounded-[2px] bg-primary motion-reduce:animate-none" />
      {t('tasks_running', { n })}
    </button>
  );
}
