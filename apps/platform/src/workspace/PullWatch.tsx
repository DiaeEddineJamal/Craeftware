/*
 * The two switches of a pull request (DECISIONS.md D191), off until the person turns them on: Auto-fix hands what
 * fails or is asked for to the AI and sends what it changes; Merge when ready merges it once nothing is against it.
 * What was done by itself is listed, and why a switch went off.
 */
import { CheckCircle, GitMerge, Lightning, PaperPlaneTilt, PauseCircle, Wrench } from '@phosphor-icons/react';
import { useState } from 'react';
import { Switch } from '@craeftware/ui/switch';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey, PlatformError } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { messages, type MessageKey } from '@/i18n/messages';
import { LandButton } from './PullLand';

export type WatchNote = {
  at: string;
  did: 'checks' | 'remarks' | 'sent' | 'answered' | 'merged' | 'off';
  what?: 'fix' | 'land';
  why?: string;
  n?: number;
};
export type Watched = { fix: boolean; land: { by: 'github' | 'here'; way: string } | null; log: WatchNote[] };

type T = ReturnType<typeof useI18n>['t'];
const whyOf = (why = ''): MessageKey => {
  const key = `pw_why_${why}`;
  return key in messages ? (key as MessageKey) : errorKey(new PlatformError(0, why));
};
/** What was done, in words. */
export const watchText = (t: T, x: WatchNote) =>
  x.did === 'off'
    ? `${t(x.what === 'land' ? 'pw_land_off' : 'pw_fix_off')} ${t(whyOf(x.why))}`
    : t(`pw_did_${x.did}`, { n: x.n ?? 1 });

const ICONS = {
  ...{ checks: Wrench, remarks: Wrench, sent: PaperPlaneTilt, answered: CheckCircle, merged: GitMerge },
  off: PauseCircle,
};

export function PullWatch({
  url,
  pull,
  onChanged,
  onOpen,
}: {
  url: string;
  pull: { number: number; base: string; state: string; watch?: Watched };
  onChanged(): void;
  /** Its window is open: the card has to stay. */
  onOpen(on: boolean): void;
}) {
  const { t, locale } = useI18n();
  const [busy, setBusy] = useState(false);
  const w = pull.watch;
  const set = async (body: object) => {
    if (busy) return;
    setBusy(true);
    try {
      await api(`${url}/watch`, { method: 'PUT', body });
      onChanged();
    } catch (e) {
      toast.error(t(errorKey(e)));
    } finally {
      setBusy(false);
    }
  };
  const words = { checks: t('pf_ask_checks', { n: pull.number }), remarks: t('pf_ask_remarks', { n: pull.number }) };
  const open = pull.state === 'open';
  const log = (w?.log ?? []).slice(-3).reverse();
  if (!open && !log.length) return null;
  return (
    <div className="grid gap-3 border-t px-4 py-3">
      {open ? (
        <>
          <Row icon={Lightning} title={t('pw_fix')} hint={t('pw_fix_hint')}>
            <Switch
              aria-label={t('pw_fix')}
              checked={!!w?.fix}
              disabled={busy}
              onCheckedChange={(on) => void set({ fix: on ? words : false })}
            />
          </Row>
          <Row
            icon={GitMerge}
            title={t('pw_land')}
            hint={t(w?.land ? `pw_land_by_${w.land.by}` : 'pw_land_hint', { base: pull.base })}
          >
            <LandButton
              url={url}
              pull={pull}
              onDone={onChanged}
              onOpen={onOpen}
              later={{ on: !!w?.land, busy, off: () => void set({ land: false }) }}
            />
          </Row>
        </>
      ) : null}
      {log.length ? (
        <ul aria-label={t('pw_log')} className="grid gap-1.5 text-xs text-muted-foreground">
          {log.map((x) => {
            const Icon = ICONS[x.did];
            return (
              <li key={`${x.at}${x.did}${x.what ?? ''}`} className="flex items-start gap-2">
                <Icon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                <span className="min-w-0 flex-1 text-pretty">{watchText(t, x)}</span>
                <time dateTime={x.at} className="shrink-0 tabular-nums">
                  {new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(new Date(x.at))}
                </time>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

function Row({
  icon: Icon,
  title,
  hint,
  children,
}: {
  icon: typeof Lightning;
  title: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <p className="min-w-0 flex-1 text-sm">
        {title}
        <span className="block text-xs text-pretty text-muted-foreground">{hint}</span>
      </p>
      {children}
    </div>
  );
}
