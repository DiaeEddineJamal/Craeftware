/* What a screen looks like before its content arrives (DECISIONS.md D98): the same shapes, still. */
import type { ReactNode } from 'react';
import { WarningCircle } from '@phosphor-icons/react';
import { ApiError } from '@/api/client';
import { useI18n } from '@/i18n/i18n';
import { Button } from '@craeftware/ui/button';
import { EmptyState, Skeleton } from '@craeftware/ui/empty-state';

function Wait({ children, className }: { children: ReactNode; className: string }) {
  const { t } = useI18n();
  return (
    <div role="status" className={className}>
      <span className="sr-only">{t('loading')}</span>
      {children}
    </div>
  );
}

export function EditorSkeleton() {
  return (
    <Wait className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-4 pt-16 md:px-6">
      {[0, 1].map((i) => (
        <div key={i} className="flex flex-col gap-4 rounded-xl border p-4">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-20 w-full" />
        </div>
      ))}
    </Wait>
  );
}

export function ListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <Wait className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-4 md:p-6">
      <Skeleton className="h-8 w-full sm:w-64" />
      <div className="divide-y rounded-xl border">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center gap-4 px-4 py-3">
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-3 w-1/5" />
            </div>
            <Skeleton className="h-4 w-20" />
          </div>
        ))}
      </div>
    </Wait>
  );
}

/** A screen whose content could not be read: why, and a way to try again. */
export function LoadError({ error, retry }: { error: unknown; retry(): void }) {
  const { t } = useI18n();
  return (
    <div className="p-4 md:p-6">
      <EmptyState
        icon={<WarningCircle />}
        title={t('loading_failed')}
        description={error instanceof ApiError && error.message ? error.message : t('error_network')}
        action={
          <Button size="sm" variant="outline" onClick={retry}>
            {t('retry')}
          </Button>
        }
      />
    </div>
  );
}
