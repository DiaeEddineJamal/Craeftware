/*
 * Where each translation stands, the same marks in the lists and in the editors: complete, texts
 * missing, or older than the default language (packages/api/src/translations.ts).
 */
import { ArrowDown, Check } from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import type { Locale } from '@craeftware/schema';
import { api, ApiError } from '@/api/client';
import { useSchema, type AdminSchema } from '@/api/schema';
import { useI18n } from '@/i18n/i18n';
import { Button } from '@craeftware/ui/button';
import { toast } from '@craeftware/ui/toast';
import { cn } from '@craeftware/ui/lib/utils';

export type TranslationKind = 'page' | 'custom-page' | 'entry' | 'settings';
export type LanguageCount = { missing: number; outdated: number };
type Listed = { ref: string; title: string; version: number; languages: Record<string, LanguageCount> };
type Detail = {
  ref: string;
  version: number;
  languages: Record<string, { missing: string[]; outdated: string[] }>;
};
/** The counts of a document whose texts are known one by one. */
export const countsOf = (d: Detail | undefined): Record<string, LanguageCount> | undefined =>
  d &&
  Object.fromEntries(
    Object.entries(d.languages).map(([l, s]) => [l, { missing: s.missing.length, outdated: s.outdated.length }]),
  );
/** Where a document is edited; `ref` is the ID of a built page's version, not its group. */
export function editorOf(d: { kind: TranslationKind; ref: string | number; collection?: string }, lang?: string) {
  const at = {
    page: `/pages/${d.ref}`,
    'custom-page': `/custom-pages/${d.ref}`,
    entry: `/collections/${d.collection}/${d.ref}`,
    settings: `/settings/${d.ref}`,
  }[d.kind];
  return lang && d.kind !== 'custom-page' ? `${at}?lang=${lang}` : at;
}
export type DocRef = { kind: TranslationKind; ref: string; collection?: string };

const query = (o: Record<string, string | undefined>) =>
  new URLSearchParams(Object.entries(o).filter((x): x is [string, string] => !!x[1])).toString();

/** The state of every document of a list, by its reference; empty until it is known. */
export function useTranslations(kind: TranslationKind, collection?: string, enabled = true) {
  const { data: schema } = useSchema();
  const { data } = useQuery({
    queryKey: ['translations', kind, collection],
    queryFn: () => api<Listed[]>(`/api/admin/translations?${query({ kind, collection })}`),
    enabled: enabled && (schema?.locales.length ?? 0) > 1,
    select: (rows) => new Map(rows.map((r) => [r.ref, r.languages])),
  });
  return data;
}

/** One document's, with where each text is. */
export function useTranslation(doc: DocRef | null) {
  const { data: schema } = useSchema();
  const { data } = useQuery({
    queryKey: ['translations', doc?.kind, doc?.collection, doc?.ref],
    queryFn: () => api<Detail[]>(`/api/admin/translations?${query(doc!)}`),
    enabled: !!doc && (schema?.locales.length ?? 0) > 1,
  });
  return data?.[0];
}

type State = 'complete' | 'missing' | 'outdated';
export const stateOf = (c: LanguageCount): State => (c.missing ? 'missing' : c.outdated ? 'outdated' : 'complete');
const DOT: Record<State, string> = {
  complete: 'bg-success',
  outdated: 'bg-warning',
  missing: 'border border-foreground-subtle',
};

/** "3 textes à traduire, 1 à revoir" */
export function useTranslationWords() {
  const { t } = useI18n();
  return (c: LanguageCount) =>
    [c.missing ? t('tr_missing', { n: c.missing }) : '', c.outdated ? t('tr_outdated', { n: c.outdated }) : '']
      .filter(Boolean)
      .join(t('comma')) || t('tr_complete');
}

/** The mark of one language; `words` for those who can't see its colour. */
export function LanguageMark({ count }: { count: LanguageCount }) {
  const words = useTranslationWords();
  return (
    <>
      <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', DOT[stateOf(count)])} />
      <span className="sr-only">{words(count)}</span>
    </>
  );
}

/** Every language of a document in a list, each a way to the editor in that language. */
export function LanguageMarks({
  schema,
  name,
  counts,
  to,
  whole,
  className,
}: {
  schema: AdminSchema;
  name: string;
  counts: Record<string, LanguageCount> | undefined;
  /** Where a language is edited; none when it has no page to open. */
  to(code: string): string | null;
  /** A page kept whole in each language (a built page). */
  whole?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const texts = useTranslationWords();
  const words = (c: LanguageCount) =>
    !whole || stateOf(c) === 'complete' ? texts(c) : t(c.missing ? 'tr_page_missing' : 'tr_page_old');
  if (schema.locales.length < 2) return null;
  return (
    <ul aria-label={t('tr_languages', { name })} className={cn('flex items-center gap-1', className)}>
      {schema.locales.map((l) => {
        // the default language is the one the others are compared with
        const count = counts?.[l.code] ?? (l.code === schema.defaultLocale ? { missing: 0, outdated: 0 } : undefined);
        const label = t('about', { name: l.label, text: count ? words(count) : '…' });
        const href = to(l.code);
        const inside = (
          <>
            <span
              aria-hidden
              className={cn('size-1.5 shrink-0 rounded-full', count ? DOT[stateOf(count)] : 'bg-transparent')}
            />
            <span aria-hidden>{l.code}</span>
            <span className="sr-only">{label}</span>
          </>
        );
        const look =
          'inline-flex h-6 items-center gap-1 rounded-md px-1.5 font-mono text-[11px] uppercase text-muted-foreground';
        return (
          <li key={l.code}>
            {href ? (
              <Link
                to={href}
                title={label}
                className={cn(
                  look,
                  'outline-none transition-colors duration-100 hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
                )}
              >
                {inside}
              </Link>
            ) : (
              <span title={label} className={look}>
                {inside}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Over a translation being edited: how much is left, the way to the next text, and "still fits" for
 * a translation the default language left behind. Nothing when it is complete.
 */
export function TranslationBar({
  doc,
  locale,
  missing,
  onReveal,
  whole,
}: {
  doc: DocRef;
  locale: Locale;
  /** The texts missing as the form stands now, which the server doesn't know yet. */
  missing?: string[];
  onReveal?(path: string): void;
  /** A page kept whole in each language: what is older is the page, not one of its texts. */
  whole?: boolean;
}) {
  const { t, label } = useI18n();
  const { data: schema } = useSchema();
  const qc = useQueryClient();
  const detail = useTranslation(doc);
  const last = useRef<{ path: string; i: number }>({ path: '', i: -1 });
  const [busy, setBusy] = useState(false);
  const own = detail?.languages[locale.code];
  if (!own || !schema) return null;
  // what the form can't show (a page's blocks) is as the server says
  const gaps = missing ? [...missing, ...own.missing.filter((p) => p === '_blocks')] : own.missing;
  const todo = [...gaps, ...own.outdated.filter((p) => !gaps.includes(p))];
  if (!todo.length) return null;
  const source = label(schema.locales.find((l) => l.code === schema.defaultLocale)?.label);
  const next = () => {
    const at = todo.indexOf(last.current.path);
    // a text just filled in left the list: the next one took its place
    const i = at >= 0 ? (at + 1) % todo.length : Math.max(0, last.current.i) % todo.length;
    last.current = { path: todo[i]!, i };
    onReveal?.(todo[i]!);
  };
  const fits = async () => {
    setBusy(true);
    try {
      await api('/api/admin/translations/checked', { body: { ...doc, locale: locale.code, version: detail.version } });
      await qc.invalidateQueries({ queryKey: ['translations'] });
      toast.success(t('tr_checked'));
    } catch (e) {
      toast.error(e instanceof ApiError && e.message ? e.message : t('error_network'));
    }
    setBusy(false);
  };
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-card px-4 py-2.5 text-sm">
      <p className="me-auto min-w-0">
        <span
          aria-hidden
          className={cn('me-2 inline-block size-2 rounded-full', DOT[gaps.length ? 'missing' : 'outdated'])}
        />
        {gaps.length ? <span className="font-medium">{t('tr_missing', { n: gaps.length })}</span> : null}
        {gaps.length && own.outdated.length ? t('comma') : null}
        {own.outdated.length ? (
          <span className={cn(!gaps.length && 'font-medium')}>
            {whole
              ? t('tr_page_outdated', { language: source })
              : t('tr_outdated_since', { n: own.outdated.length, language: source })}
          </span>
        ) : null}
      </p>
      <span className="-ms-2.5 flex flex-wrap items-center gap-2 sm:ms-0">
        {own.outdated.length ? (
          <Button variant="ghost" size="sm" onClick={() => void fits()} disabled={busy}>
            <Check data-icon="inline-start" />
            {t('tr_still_fits')}
          </Button>
        ) : null}
        {onReveal ? (
          <Button variant="outline" size="sm" onClick={next}>
            <ArrowDown data-icon="inline-start" />
            {t('tr_next')}
          </Button>
        ) : null}
      </span>
    </div>
  );
}
