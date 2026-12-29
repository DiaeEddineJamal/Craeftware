/*
 * The speech models to choose from (DECISIONS.md D193), the same list at the first launch, in the settings and from the
 * microphone: what each knows, how large and how good it is, and its download, which can be paused, given up, and goes
 * on by itself after a lost connection.
 */
import {
  ArrowClockwise,
  ArrowSquareOut,
  Check,
  CloudSlash,
  DownloadSimple,
  Pause,
  Play,
  Trash,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Button } from '@craeftware/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@craeftware/ui/dialog';
import { cn } from '@craeftware/ui/lib/utils';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey, PlatformError } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { UI_LOCALES } from '@/i18n/messages';
import { SpeechSkeleton } from '@/Skeletons';

type Locale = 'fr' | 'en' | 'ar';
export type SpeechModel = {
  id: string;
  name: string;
  by: string;
  license: string;
  page: string;
  languages: number;
  knows: Locale[];
  rating: { overall: number; accuracy: Partial<Record<Locale, number>>; speed: number; dictation: number };
  about?: true;
  recommended?: Locale[];
  size: number;
  installed: boolean;
  /** Bytes an earlier try left. */
  came: number;
};
type Fetching = {
  id: string;
  state: 'running' | 'waiting' | 'checking' | 'paused' | 'failed';
  done: number;
  speed: number;
  error?: string;
};
export type SpeechState = {
  models: SpeechModel[];
  model: string | null;
  language: 'auto' | Locale;
  fetching: Fetching | null;
};

const KEY = ['speech'];
const moving = (f?: Fetching | null) => !!f && ['running', 'waiting', 'checking'].includes(f.state);
export function useSpeech(enabled = true) {
  return useQuery({
    queryKey: KEY,
    queryFn: () => api<SpeechState>('/api/speech'),
    enabled,
    staleTime: 10_000,
    // followed while one is on its way, from whichever place it was asked
    refetchInterval: (q) => (moving(q.state.data?.fetching) ? 500 : false),
  });
}

export function SpeechModels({ onReady }: { onReady?(): void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const speech = useSpeech();
  const [removing, setRemoving] = useState<SpeechModel | null>(null);
  const act = (path: string, o?: { method?: string; body?: unknown }) =>
    api<SpeechState>(`/api/speech${path && `/${path}`}`, { body: {}, ...o })
      .then((s) => qc.setQueryData(KEY, s))
      .catch((e) => toast.error(t(errorKey(e))));
  if (speech.isPending) return <SpeechSkeleton />;
  if (!speech.data) return <p className="text-sm text-muted-foreground">{t(errorKey(speech.error))}</p>;
  const { models, model, fetching } = speech.data;
  return (
    <>
      <ul className="grid gap-2.5">
        {models.map((m) => (
          <ModelCard
            key={m.id}
            model={m}
            used={m.id === model}
            fetching={fetching?.id === m.id ? fetching : null}
            // one at a time
            blocked={moving(fetching) && fetching?.id !== m.id}
            onInstall={() => void act('install', { body: { id: m.id } })}
            onPause={() => void act('pause')}
            onCancel={() => void act('cancel', { body: { id: m.id } })}
            onUse={() => void act('', { method: 'PUT', body: { model: m.id } }).then(() => onReady?.())}
            onRemove={() => setRemoving(m)}
          />
        ))}
      </ul>
      <p className="text-xs text-pretty text-foreground-subtle">{t('speech_sources')}</p>
      <AlertDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('speech_remove_title', { name: removing?.name ?? '' })}</AlertDialogTitle>
            <AlertDialogDescription>{t('speech_remove_lead')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void act(`models/${removing!.id}`, { method: 'DELETE', body: undefined })}
            >
              {t('speech_remove')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function ModelCard({
  model: m,
  used,
  fetching: f,
  blocked,
  onInstall,
  onPause,
  onCancel,
  onUse,
  onRemove,
}: {
  model: SpeechModel;
  used: boolean;
  fetching: Fetching | null;
  blocked: boolean;
  onInstall(): void;
  onPause(): void;
  onCancel(): void;
  onUse(): void;
  onRemove(): void;
}) {
  const { t, locale } = useI18n();
  const mega = new Intl.NumberFormat(locale, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 0 });
  const recommended = !!m.recommended?.includes(locale as Locale);
  const left = m.came > 0 && !m.installed;
  const mine = m.rating.accuracy[locale as Locale];
  return (
    <li
      aria-label={m.name}
      className={cn(
        '@container grid gap-4 rounded-xl border bg-card p-4 transition-colors duration-150',
        used && 'border-primary/50 bg-primary/[0.03]',
      )}
    >
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <div className="min-w-0 flex-[1_1_16rem]">
          <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
            <bdi>{m.name}</bdi>
            {recommended ? (
              <span className="rounded-full border border-primary/40 px-2 py-px text-[11px] font-medium text-primary-ink">
                {t('speech_recommended')}
              </span>
            ) : null}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            <bdi>{m.by}</bdi> · {mega.format(m.size / 1e6)} · {/* a single one is told by its label below */}
            {m.languages > 1 ? `${t('speech_languages', { n: m.languages })} · ` : null}
            <a
              href={m.page}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center gap-0.5 underline underline-offset-2 hover:text-foreground"
            >
              <bdi>{m.license}</bdi>
              <ArrowSquareOut aria-hidden className="size-3" />
            </a>
          </p>
          <div className="mt-2 flex items-center gap-1 text-xs">
            <span className="sr-only">{t('speech_knows')}</span>
            {UI_LOCALES.map((l) => {
              const knows = m.knows.includes(l.code as Locale);
              return (
                <span
                  key={l.code}
                  lang={l.code}
                  className={cn(
                    'rounded-md border px-1.5 py-0.5',
                    knows ? 'text-foreground' : 'text-muted-foreground line-through',
                  )}
                >
                  {l.label}
                  {knows ? null : <span className="sr-only"> ({t('speech_not_known')})</span>}
                </span>
              );
            })}
          </div>
        </div>
        <span className="flex shrink-0 items-center gap-1.5">
          {used ? (
            <span className="flex h-8 items-center gap-1.5 text-xs text-success">
              <Check aria-hidden weight="bold" className="size-3.5" />
              {t('speech_used')}
            </span>
          ) : m.installed ? (
            <Button size="sm" variant="outline" onClick={onUse}>
              {t('speech_use')}
            </Button>
          ) : !f ? (
            <Button size="sm" variant={recommended ? 'default' : 'outline'} disabled={blocked} onClick={onInstall}>
              {left ? <Play /> : <DownloadSimple />}
              {t(left ? 'speech_resume' : 'speech_install')}
            </Button>
          ) : null}
          {m.installed ? (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t('speech_remove_title', { name: m.name })}
              title={t('speech_remove')}
              onClick={onRemove}
            >
              <Trash />
            </Button>
          ) : left && !f ? (
            <Button size="sm" variant="ghost" onClick={onCancel}>
              {t('cancel')}
            </Button>
          ) : null}
        </span>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs @md:grid-cols-4">
        <Score name={t('speech_overall')} value={m.rating.overall} />
        <Score
          name={t('speech_accuracy', { language: UI_LOCALES.find((l) => l.code === locale)?.label ?? '' })}
          value={mine ?? null}
          none={t('speech_not_known')}
        />
        <Score name={t('speech_speed')} value={m.rating.speed} about={m.about ? t('speech_about') : undefined} />
        <Score name={t('speech_dictation')} value={m.rating.dictation} />
      </dl>

      {f ? <Progress model={m} f={f} onInstall={onInstall} onPause={onPause} onCancel={onCancel} /> : null}
    </li>
  );
}

/** Five marks, filled to a half; the figure beside them for everyone. */
function Score({ name, value, none, about }: { name: string; value: number | null; none?: string; about?: string }) {
  const { locale } = useI18n();
  return (
    <div className="grid content-start gap-1.5" title={about}>
      <dt className="text-muted-foreground">{name}</dt>
      <dd className="flex items-center gap-1.5">
        {value === null ? (
          <span className="text-foreground-subtle">{none}</span>
        ) : (
          <>
            <span aria-hidden className="flex gap-0.5">
              {[0, 1, 2, 3, 4].map((i) => (
                <span key={i} className="h-1.5 w-3 overflow-hidden rounded-full bg-foreground/10">
                  <span
                    className="block h-full rounded-full bg-foreground/70"
                    style={{ width: `${Math.max(0, Math.min(1, value - i)) * 100}%` }}
                  />
                </span>
              ))}
            </span>
            <span className="tabular-nums">
              {new Intl.NumberFormat(locale).format(value)}
              {about ? <span aria-hidden> *</span> : null}
              {about ? <span className="sr-only"> ({about})</span> : null}
            </span>
          </>
        )}
      </dd>
    </div>
  );
}

function Progress({
  model: m,
  f,
  onInstall,
  onPause,
  onCancel,
}: {
  model: SpeechModel;
  f: Fetching;
  onInstall(): void;
  onPause(): void;
  onCancel(): void;
}) {
  const { t, locale } = useI18n();
  const mega = new Intl.NumberFormat(locale, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 0 });
  const part = Math.min(1, f.done / m.size);
  const seconds = f.speed ? (m.size - f.done) / f.speed : null;
  const time =
    seconds === null
      ? null
      : new Intl.NumberFormat(locale, {
          ...{ style: 'unit', unit: seconds < 90 ? 'second' : 'minute', unitDisplay: 'long', maximumFractionDigits: 0 },
        }).format(Math.max(1, seconds < 90 ? Math.ceil(seconds / 5) * 5 : Math.round(seconds / 60)));
  const said: Record<Fetching['state'], ReactNode> = {
    running: [`${mega.format(f.done / 1e6)} / ${mega.format(m.size / 1e6)}`, time && t('speech_left', { time })]
      .filter(Boolean)
      .join(' · '),
    checking: t('speech_checking'),
    waiting: t('speech_waiting'),
    paused: t('speech_paused', { part: new Intl.NumberFormat(locale, { style: 'percent' }).format(part) }),
    failed: t(errorKey(new PlatformError(0, f.error ?? ''))),
  };
  return (
    <div className="grid gap-2 border-t pt-3">
      <div
        role="progressbar"
        aria-label={t('speech_progress', { name: m.name })}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(part * 100)}
        className="h-1.5 overflow-hidden rounded-full bg-foreground/10"
      >
        <div
          className={cn(
            'h-full rounded-full transition-[width] duration-300 ease-out motion-reduce:transition-none',
            f.state === 'failed' ? 'bg-destructive' : f.state === 'running' ? 'bg-primary' : 'bg-primary/50',
          )}
          style={{ width: `${part * 100}%` }}
        />
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p
          role={f.state === 'running' ? undefined : 'status'}
          className={cn(
            'flex min-w-0 flex-[1_1_12rem] items-center gap-1.5 text-xs text-pretty tabular-nums text-muted-foreground',
            f.state === 'failed' && 'text-destructive',
          )}
        >
          {f.state === 'waiting' ? <CloudSlash aria-hidden className="size-4 shrink-0" /> : null}
          {f.state === 'failed' ? <WarningCircle aria-hidden weight="fill" className="size-4 shrink-0" /> : null}
          {said[f.state]}
        </p>
        <span className="flex gap-1.5">
          {f.state === 'running' ? (
            <Button size="sm" variant="ghost" onClick={onPause}>
              <Pause />
              {t('speech_pause')}
            </Button>
          ) : f.state !== 'checking' ? (
            <Button size="sm" variant="outline" onClick={onInstall}>
              {f.state === 'paused' ? <Play /> : <ArrowClockwise />}
              {t(f.state === 'paused' ? 'speech_resume' : 'speech_retry')}
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" onClick={onCancel}>
            <X />
            {t('cancel')}
          </Button>
        </span>
      </div>
    </div>
  );
}
