/*
 * Personal data under law 09-08 (DECISIONS.md D21): one person's data (find, export, correct through
 * Submissions, erase), the register of requests with their due dates, and the processing register.
 * Needs the `privacy` permission, like the API.
 */
import { DownloadSimple, MagnifyingGlass, Plus, Trash, WarningCircle } from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { api, ApiError } from '@/api/client';
import { download } from '@/api/download';
import { useCrumbs } from '@/app/crumbs';
import { formatDate } from '@/app/format';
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
import { Checkbox } from '@/ui/base/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/base/dialog';
import { Input } from '@/ui/base/input';
import { Label } from '@/ui/base/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/base/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/base/tabs';
import { Textarea } from '@/ui/base/textarea';
import { Loader } from '@/ui/loader';

const errorText = (e: unknown, fallback: string) => (e instanceof ApiError && e.message ? e.message : fallback);
const KINDS: [string, MessageKey][] = [
  ['access', 'kind_access'],
  ['rectification', 'kind_rectification'],
  ['opposition', 'kind_opposition'],
  ['erasure', 'kind_erasure'],
];
const REQ_STATUSES: [string, MessageKey][] = [
  ['open', 'req_open'],
  ['done', 'req_done'],
  ['refused', 'req_refused'],
];

export function Privacy() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'person';
  useCrumbs([{ label: t('nav_privacy') }]);
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{t('nav_privacy')}</h1>
        <p className="mt-1 text-muted-foreground">{t('privacy_lead')}</p>
      </div>
      <Tabs
        value={tab}
        onValueChange={(v) =>
          setParams((p) => {
            p.set('tab', v);
            return p;
          })
        }
      >
        <TabsList>
          <TabsTrigger value="person">{t('tab_person')}</TabsTrigger>
          <TabsTrigger value="requests">{t('tab_requests')}</TabsTrigger>
          <TabsTrigger value="register">{t('tab_register')}</TabsTrigger>
        </TabsList>
        <TabsContent value="person" className="pt-4">
          <Person />
        </TabsContent>
        <TabsContent value="requests" className="pt-4">
          <Requests />
        </TabsContent>
        <TabsContent value="register" className="pt-4">
          <Register />
        </TabsContent>
      </Tabs>
    </div>
  );
}

/* ------------------------------------------------------------------ one person */

type PersonFile = {
  email: string;
  submissions: {
    id: number;
    ref: string | null;
    type: string;
    form: string;
    receivedAt: string;
    status: string;
    answers: { key: string; label: string; value: unknown }[];
    deleteAfter: string | null;
  }[];
  unsubscribedFrom: string[];
  requests: Request[];
};

function Person() {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const preset = (params.get('email') ?? '').trim().toLowerCase();
  const [email, setEmail] = useState(preset);
  const [query, setQuery] = useState(preset);
  const [confirm, setConfirm] = useState(false);
  const file = useQuery({
    queryKey: ['privacy-person', query],
    queryFn: () => api<PersonFile>(`/api/admin/privacy/subject?email=${encodeURIComponent(query)}`),
    enabled: !!query,
    retry: false,
  });
  const find = (e: FormEvent) => {
    e.preventDefault();
    setQuery(email.trim().toLowerCase());
  };
  const f = file.data;
  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={find} className="flex max-w-lg gap-2">
        <div className="relative flex-1">
          <MagnifyingGlass className="pointer-events-none absolute inset-y-0 start-2.5 my-auto text-muted-foreground" />
          <Input
            type="email"
            dir="ltr"
            required
            className="ps-8"
            placeholder={t('person_search')}
            aria-label={t('person_search')}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <Button type="submit">{t('find')}</Button>
      </form>
      {file.isFetching ? <Loader /> : null}
      {file.isError ? <p className="text-destructive">{errorText(file.error, t('error_network'))}</p> : null}
      {f ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <p className="me-auto text-muted-foreground">
              {f.submissions.length ? t('person_found', { n: f.submissions.length }) : t('person_none')}
            </p>
            <Button
              variant="outline"
              onClick={() =>
                void download(
                  `/api/admin/privacy/subject/export?email=${encodeURIComponent(f.email)}`,
                  'personal-data.json',
                ).catch((e) => toast.error(errorText(e, t('error_network'))))
              }
            >
              <DownloadSimple data-icon="inline-start" />
              {t('export_json')}
            </Button>
            {f.submissions.length ? (
              <Button variant="destructive" onClick={() => setConfirm(true)}>
                <Trash data-icon="inline-start" />
                {t('erase_all')}
              </Button>
            ) : null}
          </div>
          {f.unsubscribedFrom.length ? (
            <p className="text-sm text-muted-foreground">
              {t('unsubscribed_from', { list: f.unsubscribedFrom.join(', ') })}
            </p>
          ) : null}
          <ul className="divide-y rounded-xl border">
            {f.submissions.map((s) => (
              <li key={s.id} className="flex flex-col gap-1 px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Link to={`/submissions?open=${s.id}`} className="me-auto font-medium hover:underline">
                    {s.form}
                  </Link>
                  <span className="text-xs text-muted-foreground">{formatDate(s.receivedAt, locale)}</span>
                </div>
                <p className="line-clamp-2 text-sm text-muted-foreground" dir="auto">
                  {s.answers.map((a) => `${a.label}: ${String(a.value)}`).join(' · ')}
                </p>
                {s.deleteAfter ? (
                  <p className="text-xs text-muted-foreground">
                    {t('delete_after', { date: formatDate(s.deleteAfter, locale) })}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
          <AlertDialog open={confirm} onOpenChange={setConfirm}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t('erase_title', { email: f.email })}</AlertDialogTitle>
                <AlertDialogDescription>{t('erase_text')}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  onClick={async () => {
                    try {
                      const r = await api<{ deleted: number; anonymised: number }>('/api/admin/privacy/subject/erase', {
                        body: { email: f.email },
                      });
                      toast.success(t('erased', r));
                      void qc.invalidateQueries({ queryKey: ['privacy-person'] });
                      void qc.invalidateQueries({ queryKey: ['submissions'] });
                      void qc.invalidateQueries({ queryKey: ['stats'] });
                    } catch (e) {
                      toast.error(errorText(e, t('error_network')));
                    }
                  }}
                >
                  {t('erase_all')}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ requests register */

type Request = {
  id: number;
  kind: string;
  email: string;
  receivedAt: string;
  dueAt: string;
  status: string;
  overdue: boolean;
  identityChecked: boolean;
  outcome: string | null;
  notes: string | null;
  closedAt: string | null;
};

function Requests() {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<Request | null>(null);
  const list = useQuery({
    queryKey: ['privacy-requests'],
    queryFn: () => api<Request[]>('/api/admin/privacy/requests'),
  });
  const kindName = (k: string) => t(KINDS.find(([v]) => v === k)?.[1] ?? 'kind_access');
  const statusName = (s: string) => t(REQ_STATUSES.find(([v]) => v === s)?.[1] ?? 'req_open');
  const refresh = () => qc.invalidateQueries({ queryKey: ['privacy-requests'] });
  return (
    <div className="flex flex-col gap-4">
      <Button className="self-start" onClick={() => setAdding(true)}>
        <Plus data-icon="inline-start" />
        {t('new_request')}
      </Button>
      {list.isPending ? (
        <Loader />
      ) : !list.data?.length ? (
        <p className="rounded-xl border px-4 py-10 text-center text-muted-foreground">{t('no_requests')}</p>
      ) : (
        <ul className="divide-y rounded-xl border">
          {list.data.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => setOpen(r)}
                className="flex w-full flex-wrap items-center gap-3 px-4 py-2.5 text-start hover:bg-accent"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium" dir="ltr">
                    {r.email}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {kindName(r.kind)} · {formatDate(r.receivedAt, locale)}
                  </span>
                </span>
                {r.overdue ? (
                  <Badge variant="destructive">
                    <WarningCircle />
                    {t('overdue')}
                  </Badge>
                ) : null}
                <span className="text-xs text-muted-foreground">
                  {r.status === 'open' ? t('due_on', { date: formatDate(r.dueAt, locale) }) : statusName(r.status)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <NewRequest open={adding} onOpenChange={setAdding} onCreated={() => void refresh()} />
      <RequestDialog request={open} onClose={() => setOpen(null)} onSaved={() => void refresh()} kindName={kindName} />
    </div>
  );
}

function NewRequest({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange(o: boolean): void;
  onCreated(): void;
}) {
  const { t } = useI18n();
  const today = new Date().toISOString().slice(0, 10);
  const [kind, setKind] = useState('access');
  const [email, setEmail] = useState('');
  const [receivedAt, setReceivedAt] = useState(today);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form
          className="flex flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setError('');
            try {
              await api('/api/admin/privacy/requests', { body: { kind, email, receivedAt, notes } });
              onCreated();
              onOpenChange(false);
              setEmail('');
              setNotes('');
            } catch (x) {
              setError(errorText(x, t('error_network')));
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('new_request')}</DialogTitle>
            <DialogDescription className="sr-only">{t('privacy_lead')}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="rq-kind">{t('request_kind')}</Label>
            <Select value={kind} onValueChange={setKind}>
              <SelectTrigger id="rq-kind" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {KINDS.map(([v, k]) => (
                  <SelectItem key={v} value={v}>
                    {t(k)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="rq-email">{t('email')}</Label>
            <Input
              id="rq-email"
              type="email"
              dir="ltr"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="rq-date">{t('received_on')}</Label>
            <Input
              id="rq-date"
              type="date"
              dir="ltr"
              className="w-48"
              max={today}
              value={receivedAt}
              onChange={(e) => setReceivedAt(e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="rq-notes">{t('notes')}</Label>
            <Textarea id="rq-notes" dir="auto" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          {error ? (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="submit">{t('save')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RequestDialog({
  request: r,
  onClose,
  onSaved,
  kindName,
}: {
  request: Request | null;
  onClose(): void;
  onSaved(): void;
  kindName(k: string): string;
}) {
  const { t, locale } = useI18n();
  const [shown, setShown] = useState<Request | null>(null);
  const [status, setStatus] = useState('open');
  const [identity, setIdentity] = useState(false);
  const [outcome, setOutcome] = useState('');
  const [notes, setNotes] = useState('');
  if (r && r !== shown) {
    setShown(r);
    setStatus(r.status);
    setIdentity(r.identityChecked);
    setOutcome(r.outcome ?? '');
    setNotes(r.notes ?? '');
  }
  return (
    <Dialog open={!!r} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        {r ? (
          <form
            className="flex flex-col gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await api(`/api/admin/privacy/requests/${r.id}`, {
                  method: 'PATCH',
                  body: { status, identityChecked: identity, outcome, notes },
                });
                toast.success(t('saved'));
                onSaved();
                onClose();
              } catch (x) {
                toast.error(errorText(x, t('error_network')));
              }
            }}
          >
            <DialogHeader>
              <DialogTitle dir="auto">
                {kindName(r.kind)} · {r.email}
              </DialogTitle>
              <DialogDescription>
                {t('received_on')} {formatDate(r.receivedAt, locale)} ·{' '}
                {t('due_on', { date: formatDate(r.dueAt, locale) })}
              </DialogDescription>
            </DialogHeader>
            <Link
              className="text-sm text-primary underline"
              to={`/privacy?tab=person&email=${encodeURIComponent(r.email)}`}
              onClick={onClose}
            >
              {t('tab_person')}
            </Link>
            <div className="grid gap-1.5">
              <Label htmlFor="rq-status">{t('status')}</Label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger id="rq-status" className="w-48">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {REQ_STATUSES.map(([v, k]) => (
                    <SelectItem key={v} value={v}>
                      {t(k)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={identity} onCheckedChange={(v) => setIdentity(v === true)} />
              {t('identity_checked')}
            </label>
            <div className="grid gap-1.5">
              <Label htmlFor="rq-outcome">{t('outcome')}</Label>
              <Textarea id="rq-outcome" dir="auto" value={outcome} onChange={(e) => setOutcome(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="rq-notes2">{t('notes')}</Label>
              <Textarea id="rq-notes2" dir="auto" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
            <DialogFooter>
              <Button type="submit">{t('save')}</Button>
            </DialogFooter>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ processing register */

type RegisterData = {
  controller: { name: string; address?: string; email: string } | null;
  rightsContact: string | null;
  hosting: { country: string; processors: { name: string; role: string; country?: string }[] } | null;
  processings: {
    type: string;
    name: string;
    purpose: string;
    legalBasisText: string;
    recipients: string | null;
    retention: string;
    cndpReceipt: string | null;
    held: number;
    legalHold: number;
  }[];
  activityLog: { anonymiseAfterDays: number; deleteAfterDays: number };
};

function Register() {
  const { t } = useI18n();
  const reg = useQuery({
    queryKey: ['privacy-register'],
    queryFn: () => api<RegisterData>('/api/admin/privacy/register'),
  });
  if (reg.isPending) return <Loader />;
  if (reg.isError || !reg.data) return <p className="text-destructive">{errorText(reg.error, t('error_network'))}</p>;
  const r = reg.data;
  const missing = <span className="text-destructive">{t('missing')}</span>;
  return (
    <div className="flex flex-col gap-5">
      <dl className="grid gap-y-1.5 rounded-xl border p-4 text-sm sm:grid-cols-[12rem_1fr]">
        <dt className="text-muted-foreground">{t('controller')}</dt>
        <dd>
          {r.controller
            ? `${r.controller.name}${r.controller.address ? ` · ${r.controller.address}` : ''} · ${r.controller.email}`
            : missing}
        </dd>
        <dt className="text-muted-foreground">{t('rights_contact')}</dt>
        <dd dir="auto">{r.rightsContact ?? missing}</dd>
        <dt className="text-muted-foreground">{t('hosting')}</dt>
        <dd>
          {r.hosting
            ? [
                r.hosting.country,
                ...r.hosting.processors.map((p) => `${p.name} (${p.role}${p.country ? `, ${p.country}` : ''})`),
              ].join(' · ')
            : missing}
        </dd>
      </dl>
      <ul className="flex flex-col gap-3">
        {r.processings.map((p) => (
          <li key={p.type} className="rounded-xl border p-4">
            <h3 className="font-medium">{p.name}</h3>
            <dl className="mt-2 grid gap-y-1 text-sm sm:grid-cols-[12rem_1fr]">
              <dt className="text-muted-foreground">{t('purpose')}</dt>
              <dd>{p.purpose}</dd>
              <dt className="text-muted-foreground">{t('legal_basis')}</dt>
              <dd>{p.legalBasisText}</dd>
              {p.recipients ? (
                <>
                  <dt className="text-muted-foreground">{t('recipients')}</dt>
                  <dd>{p.recipients}</dd>
                </>
              ) : null}
              <dt className="text-muted-foreground">{t('retention')}</dt>
              <dd>{p.retention}</dd>
              <dt className="text-muted-foreground">{t('cndp_receipt')}</dt>
              <dd>{p.cndpReceipt ?? missing}</dd>
            </dl>
            <p className="mt-2 text-xs text-muted-foreground">{t('stored_now', { n: p.held, held: p.legalHold })}</p>
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted-foreground">
        {t('activity_log_rule', { a: r.activityLog.anonymiseAfterDays, d: r.activityLog.deleteAfterDays })}
      </p>
    </div>
  );
}
