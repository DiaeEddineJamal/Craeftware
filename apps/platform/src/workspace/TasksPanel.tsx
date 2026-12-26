/*
 * The Tasks panel (DECISIONS.md D195), in the right panel with the browser, the files and the terminal: what the
 * conversation's AI has at work, then what is finished; and one of them in full: a helper with what it was asked,
 * its steps, its commands and its answer, or a command with its whole output, to search and copy.
 */
import { ArrowLeft, Check, Copy, MagnifyingGlass, StopCircle, Terminal, UsersThree, X } from '@phosphor-icons/react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ReplyMarkdown } from '@frescokit/ui/agents/reply-markdown';
import { Button } from '@frescokit/ui/button';
import { EmptyState } from '@frescokit/ui/empty-state';
import { Input } from '@frescokit/ui/input';
import { useCopy } from '@frescokit/ui/lib/hooks/use-copy';
import { cn } from '@frescokit/ui/lib/utils';
import { toast } from '@frescokit/ui/toast';
import { api, errorKey } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { bareCommand, CommandLine, type Ran } from './Commands';
import { Squares, useCrewText } from './Helpers';
import { atWork, settled, spanOf, useElapsed, useNow, type Helper, type LiveTasks, type Shown } from './tasks';
import { Steps, stepsOf, useReplyLabels, type Turn } from './Thread';

/** The finished ones the list shows at most. */
const LISTED = 100;
/** The matches a search marks at most. */
const MARKED = 1000;

export function TasksPanel({
  projectId,
  cid,
  live,
  shown,
  onShow,
  onClose,
}: {
  projectId: string;
  cid?: string;
  live: LiveTasks | null;
  shown: Shown | null;
  onShow(shown: Shown | null): void;
  onClose(): void;
}) {
  const { t } = useI18n();
  // read by the conversation, beside
  const { data } = useQuery<{ turns: Turn[] }>({ queryKey: ['conversation', projectId, cid], enabled: false });
  const turns = useMemo(
    // the turn at work is told of as it goes; what was saved of it so far would show it twice
    () => (cid ? (data?.turns ?? []).filter((x) => !live || x.outcome !== 'working') : []),
    [cid, data, live],
  );
  const past = useMemo(
    () =>
      [...turns].reverse().map((x) => ({
        helpers: x.outcome === 'working' ? (x.helpers ?? []) : settled(x.helpers ?? []),
        commands: x.tools ?? [],
      })),
    [turns],
  );
  const all = [...(live ? [live] : []), ...past];
  const helpers =
    shown && 'helper' in shown ? all.find((x) => x.helpers.some((h) => h.id === shown.helper))?.helpers : [];
  const helper = shown && 'helper' in shown ? helpers?.find((h) => h.id === shown.helper) : undefined;
  const command = shown && 'command' in shown ? shown.command : undefined;
  const title = command ? t('tasks_command') : helper ? helper.name || t('tasks_helper') : t('tasks_title');
  const back = helper?.group ? { helper: helper.group } : null;
  return (
    <section aria-label={t('tasks_title')} className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-1 border-b px-2">
        {helper || command ? (
          <Button size="icon-sm" variant="ghost" aria-label={t('tasks_back')} onClick={() => onShow(back)}>
            <ArrowLeft className="rtl:-scale-x-100" />
          </Button>
        ) : null}
        <h2 className="min-w-0 flex-1 truncate px-1.5 text-sm font-medium" dir="auto">
          {title}
        </h2>
        <Button size="icon-sm" variant="ghost" aria-label={t('tasks_close')} title={t('tasks_close')} onClick={onClose}>
          <X />
        </Button>
      </div>
      {command ? (
        <CommandView key={command.whole ?? command.command} projectId={projectId} cid={cid} ran={command} />
      ) : helper ? (
        <HelperView
          key={helper.id}
          projectId={projectId}
          cid={cid}
          helper={helper}
          crew={helpers!.filter((h) => h.group === helper.id)}
          live={!!live?.helpers.some((h) => h.id === helper.id)}
          onShow={onShow}
        />
      ) : (
        <List live={live} all={all} onShow={onShow} />
      )}
    </section>
  );
}

function Row({
  icon,
  children,
  end,
  onClick,
}: {
  icon: ReactNode;
  children: ReactNode;
  end?: ReactNode;
  onClick?(): void;
}) {
  return (
    <button
      type="button"
      disabled={!onClick}
      onClick={onClick}
      className="flex min-h-9 w-full min-w-0 items-center gap-2.5 rounded-md px-2 py-1.5 text-start text-sm outline-none enabled:hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span aria-hidden className="shrink-0 text-muted-foreground [&_svg]:size-4">
        {icon}
      </span>
      <span className="grid min-w-0 flex-1 gap-0.5">{children}</span>
      {end}
    </button>
  );
}

function HelperRow({ helper: h, crew, onShow }: { helper: Helper; crew: Helper[]; onShow(s: Shown): void }) {
  const { t } = useI18n();
  const now = useNow(atWork(h));
  const text = useCrewText();
  return (
    <Row
      icon={<UsersThree />}
      end={<Squares helpers={crew.length ? crew : [h]} />}
      onClick={() => onShow({ helper: h.id })}
    >
      <span className="truncate" dir="auto">
        {h.name || t('tasks_helper')}
      </span>
      <span className="truncate text-xs text-muted-foreground tabular-nums">
        {[text(crew.length ? crew : [h], now), h.state === 'working' && h.now ? bareCommand(h.now) : '']
          .filter(Boolean)
          .join(' · ')}
      </span>
    </Row>
  );
}

function List({ live, all, onShow }: { live: LiveTasks | null; all: LiveTasks[]; onShow(s: Shown): void }) {
  const { t } = useI18n();
  const row = (from: Helper[]) => (h: Helper) => (
    <li key={h.id}>
      <HelperRow helper={h} crew={from.filter((x) => x.group === h.id)} onShow={onShow} />
    </li>
  );
  const top = (x: LiveTasks) => x.helpers.filter((h) => !h.group);
  const working = live ? top(live).filter(atWork) : [];
  const done = all
    .flatMap((x) => [
      ...top(x)
        .filter((h) => !atWork(h))
        .map(row(x.helpers)),
      ...[...x.commands].reverse().map((c, i) => (
        <li key={`${all.indexOf(x)}.${i}`}>
          <Row icon={<Terminal />} onClick={() => onShow({ command: c })}>
            <span className="flex min-w-0 items-center gap-1.5">
              <CommandLine ran={c} />
            </span>
          </Row>
        </li>
      )),
    ])
    .slice(0, LISTED);
  const running = working.length + (live?.doing ? 1 : 0);
  if (!running && !done.length)
    return (
      <EmptyState className="m-4" icon={<UsersThree />} title={t('tasks_none')} description={t('tasks_none_text')} />
    );
  const heading = 'px-2 pb-1 text-xs font-medium text-muted-foreground';
  return (
    <div className="grid min-h-0 flex-1 content-start gap-5 overflow-y-auto p-3">
      {running ? (
        <section>
          <h3 className={heading}>{t('tasks_now')}</h3>
          <ul>
            {working.map(row(live!.helpers))}
            {live!.doing ? (
              <li>
                <Row icon={<Terminal />}>
                  <span dir="ltr" className="truncate text-start font-mono text-xs">
                    {live!.doing}
                  </span>
                </Row>
              </li>
            ) : null}
          </ul>
        </section>
      ) : null}
      {done.length ? (
        <section>
          <h3 className={heading}>{t('tasks_over')}</h3>
          <ul>{done}</ul>
        </section>
      ) : null}
    </div>
  );
}

function HelperView({
  projectId,
  cid,
  helper: h,
  crew,
  live,
  onShow,
}: {
  projectId: string;
  cid?: string;
  helper: Helper;
  crew: Helper[];
  live: boolean;
  onShow(s: Shown): void;
}) {
  const { t, locale } = useI18n();
  const labels = useReplyLabels();
  const elapsed = useElapsed();
  const now = useNow(atWork(h));
  const time = spanOf([h], now);
  const stop = useMutation({
    mutationFn: () =>
      api(`/api/projects/${projectId}/conversations/${cid}/helpers/${encodeURIComponent(h.id)}/stop`, { body: {} }),
    onError: (e) => toast.error(t(errorKey(e))),
  });
  const heading = 'text-xs font-medium text-muted-foreground';
  const facts = [
    t(`tasks_st_${h.state ?? 'waiting'}`),
    time ? elapsed(time) : '',
    h.tokens ? `${new Intl.NumberFormat(locale, { notation: 'compact' }).format(h.tokens)} tokens` : '',
    h.model ?? '',
  ].filter(Boolean);
  const steps = stepsOf(h.steps);
  return (
    <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] content-start gap-5 overflow-y-auto p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Squares helpers={crew.length ? crew : [h]} />
        <p
          role="status"
          className={cn('min-w-0 flex-1 text-muted-foreground', h.state === 'failed' && 'text-destructive')}
        >
          {facts.join(' · ')}
        </p>
        {live && h.stops && atWork(h) ? (
          <Button size="sm" variant="outline" disabled={stop.isPending || stop.isSuccess} onClick={() => stop.mutate()}>
            <StopCircle />
            {t(stop.isPending || stop.isSuccess ? 'tasks_stopping' : 'tasks_stop')}
          </Button>
        ) : null}
      </div>
      {atWork(h) && h.now ? (
        <p dir="auto" className="truncate text-muted-foreground">
          {bareCommand(h.now)}
        </p>
      ) : null}
      {crew.length ? (
        <section className="grid gap-1">
          <h3 className={heading}>{t('tasks_helpers', { n: crew.length })}</h3>
          <ul className="-mx-2">
            {crew.map((x) => (
              <li key={x.id}>
                <HelperRow helper={x} crew={[]} onShow={onShow} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {h.task ? (
        <section className="grid gap-1.5">
          <h3 className={heading}>{t('tasks_asked')}</h3>
          <p
            dir="auto"
            className="max-h-60 overflow-y-auto rounded-lg bg-muted/50 px-3 py-2 whitespace-pre-wrap"
            tabIndex={0}
          >
            {h.task}
          </p>
        </section>
      ) : null}
      {steps.length ? <Steps steps={steps} /> : null}
      {h.tools.length ? (
        <section className="grid gap-1">
          <h3 className={heading}>{t('ai_ran', { n: h.tools.length })}</h3>
          <ul className="-mx-2">
            {h.tools.map((c, i) => (
              <li key={i}>
                <Row icon={<Terminal />} onClick={() => onShow({ command: c })}>
                  <span className="flex min-w-0 items-center gap-1.5">
                    <CommandLine ran={c} />
                  </span>
                </Row>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {h.result ? (
        <section className="grid gap-1.5">
          <h3 className={heading}>{t('tasks_result')}</h3>
          <ReplyMarkdown text={h.result} labels={labels} />
        </section>
      ) : null}
    </div>
  );
}

/** Where a text has some words, whatever their case. */
export function matchesOf(text: string, words: string): number[] {
  if (!words) return [];
  const [low, w] = [text.toLowerCase(), words.toLowerCase()];
  const at: number[] = [];
  for (let i = low.indexOf(w); i >= 0 && at.length < MARKED; i = low.indexOf(w, i + w.length)) at.push(i);
  return at;
}

function CommandView({ projectId, cid, ran }: { projectId: string; cid?: string; ran: Ran }) {
  const { t } = useI18n();
  const whole = useQuery({
    queryKey: ['output', projectId, cid, ran.whole],
    queryFn: () => api<{ output: string }>(`/api/projects/${projectId}/conversations/${cid}/outputs/${ran.whole}`),
    enabled: !!ran.whole && !!cid,
    staleTime: Infinity,
  });
  const text = (whole.data?.output ?? ran.output).trimEnd();
  const { copied, copy } = useCopy({ text });
  const [words, setWords] = useState('');
  const [at, setAt] = useState(0);
  const found = useMemo(() => matchesOf(text, words), [text, words]);
  const current = found.length ? at % found.length : 0;
  const box = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (words) box.current?.querySelector('[data-current]')?.scrollIntoView?.({ block: 'center' });
  }, [words, current, text]);
  const parts: ReactNode[] = [];
  let from = 0;
  found.forEach((i, n) => {
    parts.push(text.slice(from, i));
    from = i + words.length;
    parts.push(
      <mark
        key={n}
        data-current={n === current || undefined}
        className="rounded-xs bg-primary/25 text-foreground data-current:bg-primary data-current:text-primary-foreground"
      >
        {text.slice(i, from)}
      </mark>,
    );
  });
  parts.push(text.slice(from));
  const label = t(copied ? 'copied' : 'ai_tool_copy');
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <pre
        dir="ltr"
        tabIndex={0}
        aria-label={t('tasks_command')}
        className="max-h-32 shrink-0 overflow-auto border-b px-4 py-3 text-start font-mono text-xs break-words whitespace-pre-wrap"
      >
        $ {bareCommand(ran.command)}
      </pre>
      <div className="flex shrink-0 items-center gap-2 border-b px-3 py-2">
        <Input
          icon={<MagnifyingGlass />}
          className="min-w-0 flex-1"
          value={words}
          onChange={(e) => {
            setWords(e.target.value);
            setAt(0);
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || !found.length) return;
            e.preventDefault();
            setAt((current + (e.shiftKey ? found.length - 1 : 1)) % found.length);
          }}
          placeholder={t('tasks_search')}
          aria-label={t('tasks_search')}
        />
        {words ? (
          <span role="status" className="shrink-0 text-xs text-muted-foreground tabular-nums">
            {found.length ? t('tasks_match', { n: current + 1, total: found.length }) : t('tasks_no_match')}
          </span>
        ) : null}
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={label}
          title={label}
          disabled={!text}
          onClick={() => void copy()}
        >
          {copied ? <Check /> : <Copy />}
        </Button>
      </div>
      {ran.whole && whole.isError ? (
        <p className="shrink-0 border-b px-4 py-2 text-xs text-muted-foreground">{t('tasks_cut')}</p>
      ) : null}
      <pre
        ref={box}
        dir="ltr"
        tabIndex={0}
        aria-label={t('ai_ran_output')}
        aria-busy={whole.isFetching || undefined}
        className="min-h-0 flex-1 overflow-auto px-4 py-3 text-start font-mono text-xs leading-relaxed break-words whitespace-pre-wrap text-muted-foreground"
      >
        {text ? parts : t('ai_tool_no_output')}
      </pre>
    </div>
  );
}
