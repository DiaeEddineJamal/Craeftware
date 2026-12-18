/*
 * Form submissions: a list by form and status beside the one being read, with its answers, the
 * proof of consent, when it will be deleted (law 09-08), its status, corrections and deletion.
 */
import { DownloadSimple, MagnifyingGlass, PencilSimple, Trash } from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { api, ApiError } from '@/api/client';
import { download } from '@/api/download';
import { useSchema, type AdminSchema } from '@/api/schema';
import { useCrumbs } from '@/app/crumbs';
import { formatDate, timeAgo } from '@/app/format';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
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
import { Badge } from '@/ui/base/badge';
import { Button } from '@/ui/base/button';
import { Input } from '@/ui/base/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/base/select';
import { Textarea } from '@/ui/base/textarea';
import { Loader } from '@/ui/loader';
import { cn } from 'cn';
import { submitterOf } from './Dashboard';

type Proof = { at: string; locale: string; version: string; text: string } | null;
export type Submission = {
  id: number;
  type: string;
  data: Record<string, any>;
  status: string;
  created_at: string;
  locale: string | null;
  consent: Proof;
  marketing: Proof;
  retain_until: string | null;
  held_until: string | null;
  anonymised_at: string | null;
};

const STATUSES: [string, MessageKey][] = [
  ['new', 'status_new'],
  ['read', 'status_read'],
  ['done', 'status_done'],
  ['archived', 'status_archived'],
];
const BUILDER = 'form';
const errorText = (e: unknown, fallback: string) => (e instanceof ApiError && e.message ? e.message : fallback);

/** The label of each answer: the form's declared fields, or the labels a page form stored with its answers. */
export function answerLabels(schema: AdminSchema, s: Pick<Submission, 'type' | 'data'>, label: (l: any) => string) {
  const def = schema.forms.find((f) => f.type === s.type);
  return def
    ? Object.fromEntries(def.fields.map((f) => [f.name, label(f.label)]))
    : ((s.data?._fields as Record<string, string>) ?? {});
}

export function Submissions() {
  const { t, label } = useI18n();
  const { data: schema } = useSchema();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const type = params.get('type') ?? '';
  const openId = Number(params.get('open')) || 0;
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  useCrumbs([{ label: t('nav_submissions') }]);
  const list = useQuery({
    queryKey: ['submissions', type],
    queryFn: () => api<Submission[]>(`/api/admin/submissions${type ? `?type=${encodeURIComponent(type)}` : ''}`),
  });
  if (!schema || list.isPending) return <Loader className="flex-1" />;

  const formName = (ty: string) =>
    ty === BUILDER ? t('page_forms') : label(schema.forms.find((f) => f.type === ty)?.label ?? ty);
  const types = [...schema.forms.map((f) => f.type), ...(schema.builder ? [BUILDER] : [])];
  const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const rows = (list.data ?? []).filter(
    (s) =>
      (!status || s.status === status) &&
      (!q || norm(`${submitterOf(s.data)} ${s.data?.email ?? ''} ${s.data?._ref ?? ''}`).includes(norm(q))),
  );
  const open = (list.data ?? []).find((s) => s.id === openId) ?? null;
  const select = (id: number) =>
    setParams(
      (p) => {
        p.set('open', String(id));
        return p;
      },
      { replace: true },
    );
  const setType = (v: string) =>
    setParams((p) => {
      if (v) p.set('type', v);
      else p.delete('type');
      p.delete('open');
      return p;
    });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['submissions'] });
    void qc.invalidateQueries({ queryKey: ['stats'] });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 p-6">
      <div className="flex flex-wrap items-end gap-3">
        <div className="me-auto">
          <h1 className="text-xl font-semibold tracking-tight">{t('nav_submissions')}</h1>
          <p className="mt-1 text-muted-foreground">{t('submissions_lead')}</p>
        </div>
        <Button
          variant="outline"
          onClick={() =>
            void download(
              `/api/admin/submissions.csv${type ? `?type=${encodeURIComponent(type)}` : ''}`,
              'submissions.csv',
            ).catch((e) => toast.error(errorText(e, t('error_network'))))
          }
        >
          <DownloadSimple data-icon="inline-start" />
          {t('export_csv')}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={type || 'all'} onValueChange={(v) => setType(v === 'all' ? '' : v)}>
          <SelectTrigger className="w-56" aria-label={t('nav_submissions')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('all')}</SelectItem>
            {types.map((ty) => (
              <SelectItem key={ty} value={ty}>
                {formName(ty)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={status || 'all'} onValueChange={(v) => setStatus(v === 'all' ? '' : v)}>
          <SelectTrigger className="w-40" aria-label={t('status')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('all')}</SelectItem>
            {STATUSES.map(([v, k]) => (
              <SelectItem key={v} value={v}>
                {t(k)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="relative w-full sm:w-64">
          <MagnifyingGlass className="pointer-events-none absolute inset-y-0 start-2.5 my-auto text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('filter')}
            aria-label={t('filter')}
            className="ps-8"
          />
        </div>
      </div>
      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <List rows={rows} openId={openId} onOpen={select} formName={formName} />
        {open ? (
          <Detail key={open.id} s={open} schema={schema} formName={formName(open.type)} onChange={refresh} />
        ) : (
          <p className="hidden items-center justify-center rounded-xl border border-dashed text-muted-foreground lg:flex">
            {t('select_submission')}
          </p>
        )}
      </div>
    </div>
  );
}

function List({
  rows,
  openId,
  onOpen,
  formName,
}: {
  rows: Submission[];
  openId: number;
  onOpen(id: number): void;
  formName(type: string): string;
}) {
  const { t, locale } = useI18n();
  if (!rows.length)
    return <p className="rounded-xl border px-4 py-10 text-center text-muted-foreground">{t('no_submissions')}</p>;
  return (
    <ul className="divide-y self-start overflow-hidden rounded-xl border lg:max-h-[calc(100svh-14rem)] lg:overflow-y-auto">
      {rows.map((s) => (
        <li key={s.id}>
          <button
            type="button"
            onClick={() => onOpen(s.id)}
            aria-current={s.id === openId}
            className={cn(
              'flex w-full items-center gap-3 px-4 py-2.5 text-start hover:bg-accent',
              s.id === openId && 'bg-accent',
            )}
          >
            <span
              className={cn('size-2 shrink-0 rounded-full', s.status === 'new' ? 'bg-primary' : 'bg-transparent')}
            />
            <span className="min-w-0 flex-1">
              <span className={cn('block truncate', s.status === 'new' && 'font-semibold')}>
                {submitterOf(s.data) || '—'}
              </span>
              <span className="block truncate text-xs text-muted-foreground">{formName(s.type)}</span>
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(s.created_at, locale)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Detail({
  s,
  schema,
  formName,
  onChange,
}: {
  s: Submission;
  schema: AdminSchema;
  formName: string;
  onChange(): void;
}) {
  const { t, label, locale } = useI18n();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState(false);
  const labels = answerLabels(schema, s, label);
  const keys = [...new Set([...Object.keys(labels), ...Object.keys(s.data ?? {})])].filter((k) => !k.startsWith('_'));
  const answers = keys.filter((k) => s.data?.[k] !== undefined && s.data?.[k] !== '');
  const localeName = (code: string | null) => schema.locales.find((l) => l.code === code)?.label ?? code ?? '';

  // opening a new submission marks it as read
  const [marked, setMarked] = useState(false);
  if (s.status === 'new' && !marked) {
    setMarked(true);
    void api(`/api/admin/submissions/${s.id}`, { method: 'PATCH', body: { status: 'read' } }).then(onChange, () => {});
  }
  const patch = async (body: Record<string, unknown>) => {
    try {
      await api(`/api/admin/submissions/${s.id}`, { method: 'PATCH', body });
      onChange();
      toast.success(t('saved'));
      return true;
    } catch (e) {
      toast.error(errorText(e, t('error_network')));
      return false;
    }
  };

  return (
    <article className="flex min-w-0 flex-col gap-5 self-start rounded-xl border bg-card p-5">
      <header className="flex flex-wrap items-start gap-3">
        <div className="me-auto min-w-0">
          <h2 className="truncate text-lg font-semibold">{submitterOf(s.data) || '—'}</h2>
          <p className="text-muted-foreground">
            {s.type === BUILDER && s.data?.form ? `${formName} · ${s.data.form}` : formName}
          </p>
        </div>
        <Select value={s.status} onValueChange={(v) => void patch({ status: v })}>
          <SelectTrigger className="w-36" aria-label={t('status')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUSES.map(([v, k]) => (
              <SelectItem key={v} value={v}>
                {t(k)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="ghost" size="icon-sm" aria-label={t('delete')} onClick={() => setConfirm(true)}>
          <Trash />
        </Button>
      </header>

      <dl className="grid grid-cols-[8rem_1fr] gap-y-1.5 text-sm">
        <dt className="text-muted-foreground">{t('received')}</dt>
        <dd>{formatDate(s.created_at, locale)}</dd>
        {s.data?._ref ? (
          <>
            <dt className="text-muted-foreground">{t('reference')}</dt>
            <dd className="font-mono" dir="ltr">
              {s.data._ref}
            </dd>
          </>
        ) : null}
        {s.locale ? (
          <>
            <dt className="text-muted-foreground">{t('answer_language')}</dt>
            <dd>{localeName(s.locale)}</dd>
          </>
        ) : null}
      </dl>

      <section className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <h3 className="me-auto font-medium">{t('answers')}</h3>
          {!s.anonymised_at && !editing ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setDraft(
                  Object.fromEntries(
                    keys.map((k) => [k, typeof s.data?.[k] === 'string' ? s.data[k] : String(s.data?.[k] ?? '')]),
                  ),
                );
                setEditing(true);
              }}
            >
              <PencilSimple data-icon="inline-start" />
              {t('edit_answers')}
            </Button>
          ) : null}
        </div>
        {editing ? (
          <form
            className="flex flex-col gap-3"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await patch({ data: draft })) setEditing(false);
            }}
          >
            <p className="text-xs text-muted-foreground">{t('correction_note')}</p>
            {keys
              .filter((k) => typeof s.data?.[k] !== 'boolean' && !Array.isArray(s.data?.[k]))
              .map((k) => (
                <label key={k} className="grid gap-1">
                  <span className="text-sm font-medium">{labels[k] ?? k}</span>
                  <Textarea
                    dir="auto"
                    rows={1}
                    className="field-sizing-content min-h-9"
                    value={draft[k] ?? ''}
                    onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value }))}
                  />
                </label>
              ))}
            <div className="flex gap-2">
              <Button type="submit">{t('save')}</Button>
              <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                {t('cancel')}
              </Button>
            </div>
          </form>
        ) : (
          <dl className="divide-y rounded-lg border">
            {answers.map((k) => (
              <div key={k} className="grid gap-1 px-3 py-2 sm:grid-cols-[12rem_1fr]">
                <dt className="text-muted-foreground">{labels[k] ?? k}</dt>
                <dd className="min-w-0 whitespace-pre-wrap wrap-anywhere" dir="auto">
                  {formatAnswer(s.data[k])}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      {s.consent ? <ProofBlock title={t('consent_proof')} proof={s.consent} localeName={localeName} /> : null}
      {s.marketing ? <ProofBlock title={t('marketing_proof')} proof={s.marketing} localeName={localeName} /> : null}
      {s.anonymised_at && s.held_until ? (
        <Badge variant="outline" className="self-start">
          {t('kept_anonymised', { date: formatDate(s.held_until, locale) })}
        </Badge>
      ) : s.retain_until ? (
        <p className="text-xs text-muted-foreground">
          {t('delete_after', { date: formatDate(s.retain_until, locale) })}
        </p>
      ) : null}

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('delete_title', { name: submitterOf(s.data) || formName })}</AlertDialogTitle>
            <AlertDialogDescription>{t('submission_delete_text')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={async () => {
                try {
                  await api(`/api/admin/submissions/${s.id}`, { method: 'DELETE' });
                  toast.success(t('deleted'));
                  onChange();
                } catch (e) {
                  toast.error(errorText(e, t('error_network')));
                }
              }}
            >
              {t('delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </article>
  );
}

const formatAnswer = (v: unknown): string =>
  Array.isArray(v)
    ? v.map(formatAnswer).join(', ')
    : typeof v === 'boolean'
      ? v
        ? '✓'
        : '—'
      : typeof v === 'object' && v
        ? JSON.stringify(v)
        : String(v ?? '');

function ProofBlock({
  title,
  proof,
  localeName,
}: {
  title: string;
  proof: NonNullable<Proof>;
  localeName(c: string): string;
}) {
  const { t, locale } = useI18n();
  return (
    <section className="flex flex-col gap-1.5 rounded-lg bg-muted px-3 py-2.5 text-sm">
      <h3 className="font-medium">{title}</h3>
      <p className="text-muted-foreground">
        {t('consent_given', {
          date: formatDate(proof.at, locale),
          language: localeName(proof.locale),
          version: proof.version,
        })}
      </p>
      <blockquote className="border-s-2 ps-3" dir="auto">
        {proof.text}
      </blockquote>
    </section>
  );
}
