/*
 * The core seal (DECISIONS.md D95): Craeftware's signature detail. Next to a project's name, it says
 * whether the core the platform owns is as generated (BRIEF §2.2). Quiet when intact, a warning with
 * its count when someone edited core/. Used on the dashboard card and the workspace header only.
 */
import { SealCheck, SealWarning } from '@phosphor-icons/react';
import { useI18n } from '@/i18n/i18n';

export function CoreSeal({ intact, problems }: { intact: boolean; problems: number }) {
  const { t } = useI18n();
  return intact ? (
    <span className="inline-flex shrink-0 text-foreground-subtle" title={t('core_intact')}>
      <SealCheck aria-hidden className="size-4" />
      <span className="sr-only">{t('core_intact')}</span>
    </span>
  ) : (
    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-warning">
      <SealWarning aria-hidden className="size-4" />
      {t('core_changed', { n: problems })}
    </span>
  );
}

/** A project's state at a glance: online, down, or not deployed yet (hollow). Never animated. */
export function StatusDot({ state }: { state: 'up' | 'down' | 'none' }) {
  return (
    <span
      aria-hidden
      className={
        state === 'up'
          ? 'size-2 shrink-0 rounded-full bg-success'
          : state === 'down'
            ? 'size-2 shrink-0 rounded-full bg-destructive'
            : 'size-2 shrink-0 rounded-full border border-foreground-subtle'
      }
    />
  );
}
