/*
 * The bin: items and built pages someone deleted, one press away from coming back. A restored one is
 * off the site until it is published.
 */
import { ArrowCounterClockwise, Trash } from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { api, ApiError } from '@/api/client';
import { useCrumbs } from '@/app/crumbs';
import { timeAgo } from '@/app/format';
import { ListSkeleton, LoadError } from '@/editor/skeletons';
import { useI18n } from '@/i18n/i18n';
import { Button } from '@craeftware/ui/button';
import { EmptyState } from '@craeftware/ui/empty-state';
import { toast } from '@craeftware/ui/toast';

type Deleted = {
  id: number;
  kind: 'entry' | 'custom-page';
  title: string;
  collectionLabel?: string;
  locale?: string;
  deletedAt: string;
  deletedBy: string | null;
};
type Restored = { kind: Deleted['kind']; collection?: string; id: number };

export function Bin() {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<number | null>(null);
  useCrumbs([{ label: t('nav_bin') }]);
  const rows = useQuery({ queryKey: ['bin'], queryFn: () => api<Deleted[]>('/api/admin/bin'), staleTime: 0 });
  if (rows.isPending) return <ListSkeleton />;
  if (rows.isError) return <LoadError error={rows.error} retry={() => void rows.refetch()} />;

  const restore = async (d: Deleted) => {
    setBusy(d.id);
    try {
      const r = await api<Restored>(`/api/admin/bin/${d.id}/restore`, { method: 'POST' });
      const to = r.kind === 'entry' ? `/collections/${r.collection}/${r.id}` : `/custom-pages/${r.id}`;
      toast.success(t('restored'), { action: { label: t('open'), onClick: () => void navigate(to) } });
    } catch (e) {
      toast.error(e instanceof ApiError && e.message ? e.message : t('error_network'));
    } finally {
      setBusy(null);
      for (const key of ['bin', 'collection', 'custom-pages', 'links', 'stats'])
        void qc.invalidateQueries({ queryKey: [key] });
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-4 md:p-6">
      <p className="text-sm text-muted-foreground">{t('bin_lead')}</p>
      {!rows.data.length ? (
        <EmptyState icon={<Trash />} title={t('bin_empty')} description={t('bin_empty_text')} />
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {rows.data.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <div className="min-w-0 flex-1 basis-48">
                <p className="truncate font-medium" dir="auto">
                  {d.title || t('untitled')}
                </p>
                <p className="text-xs text-muted-foreground">
                  {d.kind === 'entry' ? d.collectionLabel : t('nav_custom_pages')} ·{' '}
                  {t('bin_deleted', {
                    ago: timeAgo(d.deletedAt, locale),
                    by: d.deletedBy ?? t('conflict_someone'),
                  })}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={busy !== null}
                aria-label={t('restore_named', { name: d.title || t('untitled') })}
                onClick={() => void restore(d)}
              >
                <ArrowCounterClockwise data-icon="inline-start" />
                {t('restore')}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
