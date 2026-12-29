/*
 * The versions of a document, in words: who saved, when, what changed, which one went online.
 * Taking one back puts it in the editor: nothing is stored, and the site doesn't change.
 */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, ApiError } from '@/api/client';
import { withLocale } from '@/app/contentLocale';
import { formatDate, timeAgo } from '@/app/format';
import { useI18n } from '@/i18n/i18n';
import { Button } from '@craeftware/ui/button';
import { EmptyState, Skeleton } from '@craeftware/ui/empty-state';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@craeftware/ui/sheet';
import { toast } from '@craeftware/ui/toast';
import { ClockCounterClockwise, X } from '@phosphor-icons/react';
import { useChanges, type Named } from './changes';

type Version = {
  id: number;
  created_at: string;
  created_by: string | null;
  changes: string[] | null;
  locale: string | null;
  original: boolean;
  published: string | null;
  current: boolean;
};
export type VersionData = { data: Record<string, any>; seo?: Record<string, any> };

export function HistorySheet({
  open,
  onOpenChange,
  kind,
  refId,
  locale,
  named,
  dirty,
  onLoad,
}: {
  open: boolean;
  onOpenChange(o: boolean): void;
  kind: string;
  refId: string;
  locale: string;
  named: Named;
  /** Something is typed and not saved: the version on screen can be taken back too. */
  dirty: boolean;
  onLoad(v: VersionData): void;
}) {
  const { t, locale: ui } = useI18n();
  const words = useChanges(named);
  const [loading, setLoading] = useState<number | null>(null);
  const list = useQuery({
    queryKey: ['revisions', kind, refId, locale],
    queryFn: () => api<Version[]>(withLocale(`/api/admin/revisions/${kind}/${encodeURIComponent(refId)}`, locale)),
    enabled: open,
    // opened after a save: always the latest
    staleTime: 0,
  });
  const take = async (v: Version) => {
    setLoading(v.id);
    try {
      onLoad(await api<VersionData>(withLocale(`/api/admin/revision/${v.id}`, locale)));
      onOpenChange(false);
      toast(t('version_loaded'));
    } catch (e) {
      toast.error(e instanceof ApiError && e.message ? e.message : t('error_network'));
    } finally {
      setLoading(null);
    }
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full max-w-full p-0 sm:max-w-md">
        <SheetHeader className="p-5 pb-0">
          <div className="flex items-center gap-2">
            <SheetTitle className="me-auto">{t('history')}</SheetTitle>
            <Button
              variant="ghost"
              size="icon-lg"
              className="-my-1.5 -me-2"
              aria-label={t('close')}
              onClick={() => onOpenChange(false)}
            >
              <X />
            </Button>
          </div>
          <SheetDescription>{t('history_lead')}</SheetDescription>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto px-5 pb-5">
          {list.isPending ? (
            <div className="flex flex-col gap-2" role="status" aria-label={t('loading')}>
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : list.isError ? (
            <EmptyState
              icon={<ClockCounterClockwise />}
              title={t('loading_failed')}
              action={
                <Button size="sm" variant="outline" onClick={() => void list.refetch()}>
                  {t('retry')}
                </Button>
              }
            />
          ) : !list.data.length ? (
            <EmptyState icon={<ClockCounterClockwise />} title={t('history_empty')} />
          ) : (
            <ol className="divide-y rounded-lg border">
              {list.data.map((v, i) => {
                const first = i === list.data.length - 1;
                const what = v.original
                  ? t('version_original')
                  : words(v.changes) || (first && v.changes ? t('version_created') : '');
                return (
                  <li key={v.id} className="flex items-center gap-3 px-3.5 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium" dir="auto">
                        {what || formatDate(v.created_at, ui)}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        <time dateTime={v.created_at} title={formatDate(v.created_at, ui)}>
                          {timeAgo(v.created_at, ui)}
                        </time>
                        {v.created_by ? (
                          <>
                            {' · '}
                            <bdi>{v.created_by}</bdi>
                          </>
                        ) : null}
                        {v.locale ? (
                          <>
                            {' · '}
                            <bdi className="font-mono text-[11px] uppercase">{v.locale}</bdi>
                          </>
                        ) : null}
                      </p>
                      {v.published ? (
                        <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                          <span aria-hidden className="size-1.5 rounded-full bg-success" />
                          {t('version_published', { ago: timeAgo(v.published, ui) })}
                        </p>
                      ) : null}
                    </div>
                    {v.current && !dirty ? (
                      <span className="shrink-0 text-xs text-foreground-subtle">{t('version_current')}</span>
                    ) : (
                      <Button size="sm" variant="outline" disabled={loading !== null} onClick={() => void take(v)}>
                        {t('load')}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
