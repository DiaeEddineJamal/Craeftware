/*
 * A project's back office, from its page (D109). "Back office" runs the project here (the platform's
 * own PostgreSQL, a free port, its first administrator made for local runs) and opens /admin; the
 * panel shows the state, the administrator to sign in with, the sign-in codes the project sent (they
 * go to the platform's mail catcher, not to a real inbox), the server's log, and the production
 * back office when the project has an address. The sign-in values are not shown in the panel: Reveal
 * credentials opens them on a scratch card in the project's own colour (D125).
 */
import { ArrowSquareOut, Desktop, Globe, Key, X } from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@craeftware/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@craeftware/ui/dialog';
import { Spinner } from '@craeftware/ui/loader';
import ScratchCard, { type ScratchValue } from '@craeftware/ui/rare/scratch-card';
import { Popover, PopoverContent, PopoverTrigger } from '@craeftware/ui/popover';
import { cn } from '@craeftware/ui/lib/utils';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey, type ProjectSummary } from '@/api';
import { relativeTime } from '@/format';
import { useI18n } from '@/i18n/i18n';
import { messages, type MessageKey } from '@/i18n/messages';
import { JobLog } from '@/jobs';
import { Logo } from '@/Logo';

export type RunStatus = {
  state: 'stopped' | 'starting' | 'running' | 'failed';
  port: number | null;
  url: string | null;
  admin: { email: string; password: string } | null;
  log: string[];
  mails: { at: string; to: string; subject: string; code: string | null }[];
  error: string | null;
  embeddable: boolean;
  /** When its server started: it reads the client's identity then, once (D167). */
  startedAt?: string | null;
};

/** The platform's accent (D95), for a project whose colour cannot be read. */
const ACCENT = '#b4532a';

/** White or near-black, whichever reads better on a hex colour (WCAG relative luminance). */
export function inkOn(hex: string): '#ffffff' | '#171717' {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const l = 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  // contrast with white (1.05 / (l + 0.05)) against contrast with #171717 (l ≈ 0.0089)
  return 1.05 / (l + 0.05) >= (l + 0.05) / 0.0589 ? '#ffffff' : '#171717';
}

/**
 * The credentials card (D125): centred over a blurred page, in the project's own colour with
 * Cræftware's mark at its top-start corner. One Rare UI card holds the e-mail, password and sign-in code
 * (Luzi, 2026-12-21): scratched, its strip scrolls from one to the next, each copyable; a button shows
 * them without scratching, and under reduced motion they are simply there. Escape closes it.
 */
export function CredentialsCard({
  open,
  onOpenChange,
  name,
  primary,
  admin,
  code,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  name: string;
  primary: string | null;
  admin: { email: string; password: string };
  code: { at: string; code: string } | null;
}) {
  const { t, locale } = useI18n();
  // under reduced motion the values are simply there, with nothing to scratch (D125)
  const [revealed, setRevealed] = useState(reducedMotion);
  // covered again each time it opens (not on closing, so the cover does not come back as it folds away)
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setRevealed(reducedMotion());
  }
  const colour = primary ?? ACCENT;
  // "Show without scratching" goes away once shown: its focus goes to the strip, which the arrows scroll (D128)
  const cards = useRef<HTMLDivElement>(null);
  const focusStrip = useRef(false);
  useEffect(() => {
    if (!focusStrip.current || !revealed) return;
    focusStrip.current = false;
    cards.current?.querySelector<HTMLElement>('[data-slot="scratch-card"] [role="group"]')?.focus();
  }, [revealed]);
  const values: ScratchValue[] = [
    {
      label: t('bo_email'),
      value: admin.email,
      copyLabel: t('copy_value', { label: t('bo_email') }),
      className: 'text-[13px]',
    },
    {
      label: t('bo_password'),
      value: admin.password,
      copyLabel: t('copy_value', { label: t('bo_password') }),
      className: 'text-[17px]',
    },
    ...(code ? [{ label: t('bo_code'), value: code.code, copyLabel: t('copy_value', { label: t('bo_code') }) }] : []),
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="max-h-[92svh] w-auto max-w-[calc(100vw-2rem)] gap-0 overflow-y-auto border-0 bg-transparent p-0 shadow-none"
      >
        <div ref={cards} data-slot="credentials-card" className="grid justify-items-center gap-3 p-1">
          <div className="flex w-80 items-center gap-2 rounded-xl border bg-popover/95 py-1.5 ps-3 pe-1.5 text-popover-foreground">
            <DialogTitle className="min-w-0 flex-1 truncate text-sm">{t('bo_card_title', { name })}</DialogTitle>
            <button
              type="button"
              aria-label={t('bo_card_close')}
              onClick={() => onOpenChange(false)}
              className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-4" />
            </button>
          </div>
          <ScratchCard
            brand={
              // Rare UI's brand slot: Cræftware's mark and the project's name, in the ink that reads on the metal
              <span className="flex items-center gap-2 text-[15px] leading-5 font-semibold">
                <Logo mono small className="size-4 shrink-0" />
                <span className="truncate">{name}</span>
              </span>
            }
            color={colour}
            ink={inkOn(colour)}
            label={t('bo_scratch_all')}
            values={values}
            valuesLabel={t('bo_scratch_values')}
            revealed={revealed}
            onReveal={() => setRevealed(true)}
            copiedLabel={t('copied')}
            revealLabel={t('bo_reveal')}
            className="w-80"
          />
          <div className="grid w-80 justify-items-center gap-1.5 rounded-xl border bg-popover/95 px-3 py-2 text-center text-popover-foreground">
            <p className="text-[11px] text-muted-foreground">
              {code ? t('bo_code_lead', { when: relativeTime(code.at, locale) }) : t('bo_code_none')}
            </p>
            {revealed ? null : (
              <button
                type="button"
                onClick={() => {
                  setRevealed(true);
                  focusStrip.current = true;
                }}
                className="rounded-md px-2 py-1 text-xs font-medium underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {t('bo_reveal_now')}
              </button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const reducedMotion = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Why a run failed: a code of the catalogue in the person's language, else what the program said. */
const runError = (t: ReturnType<typeof useI18n>['t'], error: string) =>
  `error_${error}` in messages ? t(`error_${error}` as MessageKey) : error;

export function BackOfficeButton({ project }: { project: ProjectSummary }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [card, setCard] = useState(false);
  const key = ['run', project.id];
  const run = useQuery({
    queryKey: key,
    queryFn: () => api<RunStatus>(`/api/projects/${project.id}/run`),
    // followed closely while it starts or the panel or the card is open (a new code may arrive)
    refetchInterval: (q) => (q.state.data?.state === 'starting' || open || card ? 1500 : false),
  });
  // the project's own colour, from its site definition (D125), read once the panel opens
  const brand = useQuery({
    queryKey: ['brand', project.id],
    queryFn: () => api<{ primary: string | null }>(`/api/projects/${project.id}/brand`),
    enabled: open || card,
    staleTime: 60_000,
  });
  const s = run.data;
  const act = (path: string) =>
    api<RunStatus>(`/api/projects/${project.id}/${path}`, { body: {} })
      .then((r) => qc.setQueryData(key, r))
      .catch((e) => toast.error(t(errorKey(e))));
  const adminUrl = s?.url ? `${s.url}/admin` : null;
  const production = project.health?.url ? `${project.health.url.replace(/\/+$/, '')}/admin` : null;
  const code = s?.mails.find((m) => m.code);
  const state = s?.state ?? 'stopped';

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm">
            {state === 'starting' ? (
              <Spinner size={14} className="text-current" />
            ) : (
              <span
                aria-hidden
                className={cn(
                  'size-2 rounded-full',
                  state === 'running' ? 'bg-success' : state === 'failed' ? 'bg-destructive' : 'bg-foreground-subtle',
                )}
              />
            )}
            {t('bo_button')}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-[26rem] p-0">
          <div className="grid gap-3 border-b p-4">
            <div className="flex items-start gap-3">
              <Desktop aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <div className="grid min-w-0 flex-1 gap-0.5">
                <p className="text-sm font-medium">{t('bo_local')}</p>
                <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
                  {state === 'running'
                    ? t('bo_running', { port: s?.port ?? '' })
                    : state === 'starting'
                      ? t('bo_starting')
                      : state === 'failed'
                        ? t('bo_failed')
                        : t('bo_stopped')}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {state === 'running' && adminUrl ? (
                <>
                  <Button size="sm" asChild>
                    <a href={adminUrl} target="_blank" rel="noreferrer">
                      <ArrowSquareOut />
                      {t('bo_open')}
                    </a>
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => void act('run?restart=1')}>
                    {t('bo_restart')}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => void act('run/stop')}>
                    {t('bo_stop')}
                  </Button>
                </>
              ) : state === 'starting' ? (
                <Button size="sm" variant="ghost" onClick={() => void act('run/stop')}>
                  {t('bo_stop')}
                </Button>
              ) : (
                <Button size="sm" onClick={() => void act('run')}>
                  {state === 'failed' ? t('bo_retry') : t('bo_run')}
                </Button>
              )}
            </div>
            {state === 'stopped' && !s?.admin ? (
              <p className="text-xs text-muted-foreground">{t('bo_first_lead')}</p>
            ) : null}
            {s?.error ? <p className="text-xs text-destructive">{runError(t, s.error)}</p> : null}
          </div>

          {s?.admin ? (
            <div className="grid justify-items-start gap-2 border-b p-4">
              <p className="text-xs font-medium">{t('bo_sign_in_with')}</p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setOpen(false);
                  setCard(true);
                }}
              >
                <Key />
                {t('bo_reveal')}
              </Button>
            </div>
          ) : null}

          {s?.log.length ? (
            <div className="border-b p-3 [&_pre]:max-h-40">
              <JobLog lines={s.log} />
            </div>
          ) : null}

          <div className="flex items-center gap-2 p-4 text-xs">
            <Globe aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            {production ? (
              <a
                href={production}
                target="_blank"
                rel="noreferrer"
                className="truncate text-primary-ink underline-offset-4 hover:underline"
                dir="ltr"
              >
                {production}
              </a>
            ) : (
              <span className="text-muted-foreground">{t('bo_no_production')}</span>
            )}
          </div>
        </PopoverContent>
      </Popover>
      {s?.admin ? (
        <CredentialsCard
          open={card}
          onOpenChange={setCard}
          name={project.name}
          primary={brand.data?.primary ?? null}
          admin={s.admin}
          code={code?.code ? { at: code.at, code: code.code } : null}
        />
      ) : null}
    </>
  );
}

/**
 * The Back office tab (D110): the running back office shown in the project's page, for a quick look,
 * with its address, Reload and Open in a new tab for longer work. A project whose core is older
 * than @craeftware/api 0.8.0 refuses to be framed: the tab says so and points to the upgrade.
 */
export function BackOfficeTab({ project }: { project: ProjectSummary }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [reload, setReload] = useState(0);
  const key = ['run', project.id];
  const run = useQuery({
    queryKey: key,
    queryFn: () => api<RunStatus>(`/api/projects/${project.id}/run`),
    refetchInterval: (q) => (q.state.data?.state === 'starting' ? 1500 : false),
  });
  const s = run.data;
  const start = () =>
    void api<RunStatus>(`/api/projects/${project.id}/run`, { body: {} })
      .then((r) => qc.setQueryData(key, r))
      .catch((e) => toast.error(t(errorKey(e))));
  const adminUrl = s?.url ? `${s.url}/admin` : null;

  if (!s || s.state === 'stopped' || s.state === 'failed')
    return (
      <div className="mx-auto grid w-full max-w-lg content-center gap-4 p-6 text-center">
        <Desktop aria-hidden className="mx-auto size-8 text-foreground-subtle" />
        <div className="grid gap-1.5">
          <h2 className="font-medium">{t('bo_tab_title')}</h2>
          <p className="text-pretty text-sm text-muted-foreground">{t('bo_tab_lead')}</p>
        </div>
        {s?.error ? <p className="text-sm text-destructive">{runError(t, s.error)}</p> : null}
        <div>
          <Button onClick={start}>{s?.state === 'failed' ? t('bo_retry') : t('bo_run')}</Button>
        </div>
      </div>
    );

  if (s.state === 'starting')
    return (
      <div
        className="mx-auto grid w-full max-w-lg content-center gap-3 p-6 text-center"
        role="status"
        aria-live="polite"
      >
        <Spinner size={22} className="mx-auto text-primary" />
        <p className="font-medium">{t('bo_starting')}</p>
        <p className="truncate font-mono text-xs text-foreground-subtle" dir="ltr">
          {s.log.at(-1) ?? ''}
        </p>
      </div>
    );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b px-4 py-2">
        <span aria-hidden className="size-2 shrink-0 rounded-full bg-success" />
        <code dir="ltr" className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
          {adminUrl}
        </code>
        {s.admin ? (
          <span className="hidden truncate text-xs text-foreground-subtle lg:inline" dir="ltr">
            {s.admin.email}
          </span>
        ) : null}
        <Button variant="ghost" size="sm" onClick={() => setReload((n) => n + 1)} disabled={!s.embeddable}>
          {t('bo_reload')}
        </Button>
        <Button variant="outline" size="sm" asChild>
          <a href={adminUrl!} target="_blank" rel="noreferrer">
            <ArrowSquareOut />
            {t('bo_new_tab')}
          </a>
        </Button>
      </div>
      {s.embeddable ? (
        <iframe
          key={reload}
          src={adminUrl!}
          title={t('bo_frame_title', { name: project.name })}
          className="min-h-0 w-full flex-1 border-0 bg-background"
        />
      ) : (
        <div className="mx-auto grid w-full max-w-lg content-center gap-2 p-6 text-center">
          <p className="font-medium">{t('bo_not_framable')}</p>
          <p className="text-pretty text-sm text-muted-foreground">{t('bo_not_framable_lead')}</p>
        </div>
      )}
    </div>
  );
}
