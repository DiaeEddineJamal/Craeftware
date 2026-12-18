/*
 * What every editor shares: Ctrl+S, the guard against leaving unsaved work, the content language
 * tabs and the history panel.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useBlocker } from 'react-router';
import type { Locale } from '@frescokit/schema';
import { api } from '@/api/client';
import { withLocale } from '@/app/contentLocale';
import { formatDate, timeAgo } from '@/app/format';
import { useI18n } from '@/i18n/i18n';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/ui/base/alert-dialog';
import { Button } from '@/ui/base/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/base/sheet';
import { Tabs, TabsList, TabsTrigger } from '@/ui/base/tabs';
import { Loader } from '@/ui/loader';

/** Ctrl+S / Cmd+S calls the latest `save`. */
export function useSaveShortcut(save: () => unknown) {
  const ref = useRef(save);
  useEffect(() => {
    ref.current = save;
  }, [save]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void ref.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** Never lose work: closing the tab asks the browser; leaving the screen (or language) asks us. */
export function UnsavedGuard({ dirty }: { dirty: boolean }) {
  const { t } = useI18n();
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const blocker = useBlocker(
    ({ currentLocation: a, nextLocation: b }) =>
      dirty && !(b.state as { force?: boolean } | null)?.force && (a.pathname !== b.pathname || a.search !== b.search),
  );
  return (
    <AlertDialog open={blocker.state === 'blocked'}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('unsaved')}</AlertDialogTitle>
          <AlertDialogDescription>{t('unsaved_text')}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => blocker.reset?.()}>{t('stay')}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => blocker.proceed?.()}>
            {t('leave')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** The content language being edited; hidden for a site in one language. */
export function LanguageTabs({
  locales,
  value,
  onChange,
}: {
  locales: Locale[];
  value: string;
  onChange(code: string): void;
}) {
  const { t } = useI18n();
  if (locales.length < 2) return null;
  return (
    <Tabs value={value} onValueChange={onChange} aria-label={t('content_language')}>
      <TabsList>
        {locales.map((l) => (
          <TabsTrigger key={l.code} value={l.code} lang={l.code}>
            {l.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

export function HistorySheet({
  open,
  onOpenChange,
  kind,
  refId,
  locale,
  onLoad,
}: {
  open: boolean;
  onOpenChange(o: boolean): void;
  kind: string;
  refId: string;
  locale: string;
  onLoad(data: Record<string, any>): void;
}) {
  const { t, locale: ui } = useI18n();
  const list = useQuery({
    queryKey: ['revisions', kind, refId, locale],
    queryFn: () =>
      api<{ id: number; created_at: string; created_by: string | null }[]>(
        withLocale(`/api/admin/revisions/${kind}/${encodeURIComponent(refId)}`, locale),
      ),
    enabled: open,
  });
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{t('history')}</SheetTitle>
          <SheetDescription>{t('history_lead')}</SheetDescription>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto px-4 pb-4">
          {list.isPending ? (
            <Loader />
          ) : !list.data?.length ? (
            <p className="py-6 text-center text-muted-foreground">{t('history_empty')}</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {list.data.map((r) => (
                <li key={r.id} className="flex items-center gap-3 px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block" title={formatDate(r.created_at, ui)}>
                      {timeAgo(r.created_at, ui)}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">{r.created_by ?? ''}</span>
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      const rev = await api<{ data: Record<string, any> }>(
                        withLocale(`/api/admin/revision/${r.id}`, locale),
                      );
                      onLoad(rev.data);
                    }}
                  >
                    {t('load')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
