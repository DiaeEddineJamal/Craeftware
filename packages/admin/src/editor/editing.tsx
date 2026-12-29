/*
 * What every editor shares: Ctrl+S, the guard against leaving unsaved work and the content
 * language tabs.
 */
import { useEffect, useRef } from 'react';
import { useBlocker } from 'react-router';
import type { Locale } from '@craeftware/schema';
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
} from '@craeftware/ui/dialog';
import { LanguageMark, type LanguageCount } from './translations';
import { Segmented } from '@craeftware/ui/segmented';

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
  states,
}: {
  locales: Locale[];
  value: string;
  /** What is left to translate, by language. */
  states?: Record<string, LanguageCount>;
  onChange(code: string): void;
}) {
  const { t } = useI18n();
  if (locales.length < 2) return null;
  return (
    <Segmented
      label={t('content_language')}
      value={value}
      onChange={onChange}
      className="shrink-0 flex-nowrap"
      options={locales.map((l) => ({
        value: l.code,
        label: l.label,
        lang: l.code,
        mark: states?.[l.code] ? <LanguageMark count={states[l.code]!} /> : undefined,
      }))}
    />
  );
}
