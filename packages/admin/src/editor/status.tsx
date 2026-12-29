/*
 * Where a page, an item or a settings group is: online, online with changes waiting, never
 * published, or taken off the site. The same words and marks on every list and in every editor.
 */
import { timeAgo } from '@/app/format';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { cn } from '@craeftware/ui/lib/utils';

export type DocState = 'published' | 'changed' | 'draft' | 'offline';
export type DocStatus = {
  state: DocState;
  updatedAt: string | null;
  updatedBy: string | null;
  publishedAt: string | null;
};

const LABEL: Record<DocState, MessageKey> = {
  published: 'state_published',
  changed: 'state_changed',
  draft: 'state_draft',
  offline: 'state_offline',
};
/** A full dot is online, a ring is not; amber waits for someone. The words say it too. */
const MARK: Record<DocState, string> = {
  published: 'bg-success',
  changed: 'bg-warning',
  draft: 'border border-foreground-subtle',
  offline: 'border border-foreground-subtle',
};

export function StatusMark({ state }: { state: DocState }) {
  return <span aria-hidden className={cn('size-2 shrink-0 rounded-full', MARK[state])} />;
}

export function useStateLabel() {
  const { t } = useI18n();
  /** `always`: something always online (a page, the menu), so nobody published it yet means its original content shows. */
  return (s: Pick<DocStatus, 'state' | 'publishedAt'>, always = false) =>
    always && s.state === 'published' && !s.publishedAt ? t('state_design') : t(LABEL[s.state]);
}

export function StatusBadge({
  status,
  always,
  className,
}: {
  status: Pick<DocStatus, 'state' | 'publishedAt'>;
  always?: boolean;
  className?: string;
}) {
  const label = useStateLabel();
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-2 text-xs text-muted-foreground', className)}>
      <StatusMark state={status.state} />
      <span className="truncate">{label(status, always)}</span>
    </span>
  );
}

/** "il y a 3 min, par Sara" */
export function useWhen() {
  const { t, locale } = useI18n();
  return (s: Pick<DocStatus, 'updatedAt' | 'updatedBy'>) =>
    !s.updatedAt
      ? ''
      : s.updatedBy
        ? t('state_by', { ago: timeAgo(s.updatedAt, locale), by: s.updatedBy })
        : timeAgo(s.updatedAt, locale);
}
