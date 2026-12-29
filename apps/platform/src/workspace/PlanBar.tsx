/*
 * Under a plan (DECISIONS.md D189): the word that starts the work, given to the AI that wrote it or to another one.
 * To change it, the person writes in the message box as ever: the AI answers with the plan again.
 */
import { ListChecks, Play } from '@phosphor-icons/react';
import { Button } from '@craeftware/ui/button';
import { useI18n } from '@/i18n/i18n';
import type { CliName } from './Choices';
import { ProviderIcon } from './ProviderIcons';
import { CLI_LABEL } from './Thread';

export function PlanBar({
  by,
  clis,
  busy,
  onApprove,
}: {
  /** Who wrote it. */
  by: CliName;
  /** The AIs that can carry it out. */
  clis: CliName[];
  busy: boolean;
  onApprove(cli: CliName): void;
}) {
  const { t } = useI18n();
  const first = clis.includes(by) ? by : clis[0]!;
  const others = clis.filter((c) => c !== first);
  return (
    <section
      aria-label={t('plan_waits')}
      className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border bg-card px-4 py-3"
    >
      <ListChecks aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <p className="min-w-0 flex-[1_1_11rem] text-sm">
        {t('plan_waits')}
        <span className="block text-xs text-pretty text-muted-foreground">{t('plan_change_hint')}</span>
      </p>
      <span className="flex flex-wrap gap-2">
        {others.map((c) => (
          <Button key={c} size="sm" variant="outline" disabled={busy} onClick={() => onApprove(c)}>
            <ProviderIcon cli={c} className="size-3.5" aria-hidden />
            {t('plan_approve_with', { name: CLI_LABEL[c] })}
          </Button>
        ))}
        <Button size="sm" disabled={busy} onClick={() => onApprove(first)}>
          <Play />
          {t('plan_approve')}
        </Button>
      </span>
    </section>
  );
}
