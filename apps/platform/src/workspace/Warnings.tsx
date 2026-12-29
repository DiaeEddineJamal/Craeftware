/*
 * What is about to stand in the way (DECISIONS.md D207), under the message box: the AI's sign-in ending, a usage limit
 * nearly reached, a Claude Code that Auto will refuse. One at a time, the nearest first, and only what the AI's own
 * program says: nothing is guessed.
 */
import { WarningCircle } from '@phosphor-icons/react';
import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Button } from '@craeftware/ui/button';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey, PlatformError } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { useJob } from '@/jobs';
import type { CliName } from './Choices';
import { restarted, useLimits } from './Usage';

const DAY = 86_400_000;
/** From this share of a limit used. */
const NEAR = 0.9;

export type Seen = { name: CliName; label: string; expiresAt?: string; oldForAuto?: boolean };

export function Warnings({
  cli,
  permission,
  signIn,
}: {
  cli: Seen;
  /** The one picked; none in a chat. */
  permission?: string;
  /** The way to sign in afresh. */
  signIn: ReactNode;
}) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const limits = useLimits();
  // read again every minute
  const now = limits.dataUpdatedAt;
  const updating = useJob((e) => {
    void qc.invalidateQueries({ queryKey: ['ai'] });
    if (e.type === 'failed') toast.error(t(errorKey(new PlatformError(0, e.error))));
  });
  const when = (ms: number) =>
    new Intl.DateTimeFormat(locale, { weekday: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
  const line = (words: string, action?: ReactNode) => (
    <p
      role="status"
      className="mt-2 flex flex-wrap items-center justify-center gap-x-1.5 text-xs text-muted-foreground"
    >
      <WarningCircle aria-hidden className="size-3.5 shrink-0" />
      <span className="text-pretty">{words}</span>
      {action}
    </p>
  );
  const ends = cli.expiresAt ? Date.parse(cli.expiresAt) : NaN;
  if (ends > now && ends - now < 3 * DAY) return line(t('warn_sign_in', { cli: cli.label, when: when(ends) }), signIn);
  const near = (limits.data?.[cli.name]?.windows ?? [])
    .filter((w) => w.used >= NEAR && !restarted(w, now))
    .sort((a, b) => b.used - a.used)[0];
  if (near) {
    const share = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(near.used);
    return line(
      near.resetsAt
        ? t('warn_limit', { cli: cli.label, share, when: when(near.resetsAt) })
        : t('warn_limit_only', { cli: cli.label, share }),
    );
  }
  if (cli.oldForAuto && permission === 'auto')
    return line(
      t('warn_auto'),
      <Button
        size="xs"
        variant="link"
        disabled={updating.running}
        onClick={() =>
          void api<{ job: string }>('/api/ai/claude/update', { body: {} })
            .then((r) => updating.follow(r.job))
            .catch((e) => toast.error(t(errorKey(e))))
        }
      >
        {t(updating.running ? 'warn_updating' : 'warn_update')}
      </Button>,
    );
  return null;
}
