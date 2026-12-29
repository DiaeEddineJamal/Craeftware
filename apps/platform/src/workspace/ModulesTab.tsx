/*
 * The module builder (BRIEF §2.4, DECISIONS.md D51–D56): a project's modules, and an editor for one:
 * its key and labels in the site's languages, its fields and relations, its back-office screen,
 * its public route, whether editors see it, its code slot. Modules can be promoted to Craeftware
 * and added from it. The main rules are checked here, in the interface's language; the server
 * checks them all again.
 */
import { Code, Plus, ShareNetwork, Trash, UploadSimple } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, buttonClass } from '@craeftware/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@craeftware/ui/dialog';
import { Input } from '@craeftware/ui/input';
import { Label } from '@craeftware/ui/label';
import { Loader } from '@craeftware/ui/loader';
import { Checkbox } from '@craeftware/ui/motion/checkbox';
import { Badge } from '@craeftware/ui/reui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@craeftware/ui/select';
import { Switch } from '@craeftware/ui/switch';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey, PlatformError } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { TabSkeleton } from '@/Skeletons';
import type { MessageKey } from '@/i18n/messages';

type L10n = Record<string, string>;
export type BuilderField = {
  type: string;
  name: string;
  label: L10n;
  options?: { value: string; label: string }[];
  collection?: string;
  multiple?: boolean;
  fields?: BuilderField[];
};
export type Spec = {
  name: string;
  version?: string;
  label: L10n;
  singular: L10n;
  fields: BuilderField[];
  screen: { titleField: string; imageField?: string; subtitleField?: string };
  route?: string;
  access: { editors: boolean };
  shared?: { name: string; version: string };
};
type ProjectModule = { spec: Spec; slot: boolean };
type Locale = { code: string; label: string; dir: 'ltr' | 'rtl' };

export const TYPES = [
  'text',
  'textarea',
  'richtext',
  'number',
  'date',
  'boolean',
  'select',
  'image',
  'video',
  'link',
  'url',
  'color',
  'reference',
  'list',
] as const;
const NAME = /^[a-z][a-z0-9-]{0,39}$/;
const FIELD_NAME = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

/** test-drives → TestDrives, as the generators name a module's classes. */
const pascal = (name: string) =>
  name
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join('');
const filled = (l: L10n) => Object.values(l).some((v) => v.trim());

/** What to fix before saving, as message keys (the server checks everything again). */
export function problems(spec: Spec, isNew: boolean, taken: string[]): MessageKey[] {
  const out: MessageKey[] = [];
  if (!NAME.test(spec.name) || (isNew && taken.includes(spec.name))) out.push('module_key_help');
  if (!filled(spec.label) || !filled(spec.singular)) out.push('module_label');
  if (!spec.fields.length) out.push('field_add');
  const bad = (fs: BuilderField[]): boolean =>
    fs.some(
      (f) =>
        !FIELD_NAME.test(f.name) ||
        !filled(f.label) ||
        (f.type === 'reference' && !f.collection) ||
        (f.type === 'select' && !f.options?.length) ||
        (f.type === 'list' && (!f.fields?.length || bad(f.fields))),
    );
  if (bad(spec.fields) || new Set(spec.fields.map((f) => f.name)).size !== spec.fields.length)
    out.push('module_fields');
  const title = spec.fields.find((f) => f.name === spec.screen.titleField);
  if (!title || !['text', 'textarea'].includes(title.type)) out.push('module_title_field');
  return out;
}

/** The spec the server gets: empty labels and options dropped, list fields one level deep. */
export function toSpec(spec: Spec) {
  const label = (l: L10n) => Object.fromEntries(Object.entries(l).filter(([, v]) => v.trim()));
  const field = (f: BuilderField): Record<string, unknown> => ({
    type: f.type,
    name: f.name,
    label: label(f.label),
    ...(f.type === 'select' ? { options: f.options } : {}),
    ...(f.type === 'reference' ? { collection: f.collection, ...(f.multiple ? { multiple: true } : {}) } : {}),
    ...(f.type === 'list' ? { fields: (f.fields ?? []).map(field) } : {}),
  });
  return {
    label: label(spec.label),
    singular: label(spec.singular),
    fields: spec.fields.map(field),
    screen: Object.fromEntries(Object.entries(spec.screen).filter(([, v]) => v)),
    ...(spec.route?.trim() ? { route: spec.route.trim() } : {}),
    access: spec.access,
    ...(spec.shared ? { shared: spec.shared } : {}),
  };
}

const empty = (locales: Locale[]): L10n => Object.fromEntries(locales.map((l) => [l.code, '']));

/** A version at least `min` (major.minor.patch, compared number by number). */
export const atLeast = (version: string | null, min: string) => {
  const [a, b] = [(version ?? '0').split('.').map(Number), min.split('.').map(Number)];
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return true;
};

type Included = {
  collections: { name: string; label: Record<string, string>; fields: number }[];
  forms: { name: string; label: Record<string, string>; fields: number }[];
  pages: number;
  platform: string[];
};

/** What the project came with (D116): its collections and forms, and the platform's own sections. */
function Included({ projectId }: { projectId: string }) {
  const { t, locale } = useI18n();
  const included = useQuery({
    queryKey: ['modules-included', projectId],
    queryFn: () => api<Included>(`/api/projects/${projectId}/modules/included`),
  });
  const d = included.data;
  if (!d) return null;
  const label = (l: Record<string, string>) => l[locale] ?? Object.values(l).find(Boolean) ?? '';
  const items = [
    ...d.collections.map((c) => ({
      key: `c:${c.name}`,
      title: label(c.label),
      sub: t('module_kind_collection', { n: c.fields }),
    })),
    ...d.forms.map((f) => ({ key: `f:${f.name}`, title: label(f.label), sub: t('module_kind_form', { n: f.fields }) })),
    ...d.platform.map((name) => ({
      key: `p:${name}`,
      title: t(`module_platform_${name}` as MessageKey),
      sub: t('module_kind_platform'),
    })),
  ];
  return (
    <section className="grid gap-3">
      <h2 className="text-sm font-medium">{t('modules_included')}</h2>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((x) => (
          <li key={x.key} className="flex items-center gap-3 rounded-lg border bg-background-subtle/40 px-3 py-2.5">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{x.title}</span>
              <span className="block truncate text-xs text-muted-foreground">{x.sub}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function ModulesTab({
  projectId,
  craeftware,
  backend = 'express',
  locales,
  collections,
}: {
  projectId: string;
  /** The project's Craeftware: modules need 0.2.0's core. */
  craeftware: string | null;
  /** On Nest and Spring Boot, a module's code slot is its generated service's subclass (D60, D75). */
  backend?: string;
  locales: Locale[];
  /** The site's own collections, for relations. */
  collections: string[];
}) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const modules = useQuery({
    queryKey: ['modules', projectId],
    queryFn: () => api<ProjectModule[]>(`/api/projects/${projectId}/modules`),
  });
  const [editing, setEditing] = useState<{ module: ProjectModule; isNew: boolean } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [promoting, setPromoting] = useState<string | null>(null);
  const [library, setLibrary] = useState(false);
  const changed = () => {
    void qc.invalidateQueries({ queryKey: ['modules', projectId] });
    void qc.invalidateQueries({ queryKey: ['project', projectId] });
  };

  const fresh = (): ProjectModule => ({
    slot: false,
    spec: {
      name: '',
      label: empty(locales),
      singular: empty(locales),
      fields: [{ type: 'text', name: 'title', label: empty(locales) }],
      screen: { titleField: 'title' },
      access: { editors: true },
    },
  });

  if (!atLeast(craeftware, '0.2.0'))
    return (
      <p className="m-6 rounded-lg border border-warning/40 bg-warning/5 p-4 text-sm">{t('modules_need_upgrade')}</p>
    );
  if (modules.isPending) return <TabSkeleton tab="modules" />;
  if (modules.error) return <p className="p-6 text-destructive">{t(errorKey(modules.error))}</p>;
  if (editing)
    return (
      <ModuleEditor
        key={editing.module.spec.name || 'new'}
        projectId={projectId}
        initial={editing.module}
        isNew={editing.isNew}
        locales={locales}
        collections={[...collections, ...modules.data.map((m) => m.spec.name)]}
        taken={[...collections, ...modules.data.map((m) => m.spec.name)]}
        backend={backend}
        onDone={(saved) => {
          setEditing(null);
          if (saved) changed();
        }}
      />
    );

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-6">
      <header className="flex flex-wrap items-end gap-3">
        <p className="max-w-2xl flex-1 text-sm text-muted-foreground">{t('builder_lead')}</p>
        <Button variant="outline" onClick={() => setLibrary(true)}>
          <UploadSimple />
          {t('module_from_library')}
        </Button>
        <Button onClick={() => setEditing({ module: fresh(), isNew: true })}>
          <Plus />
          {t('module_new')}
        </Button>
      </header>
      <Included projectId={projectId} />
      <h2 className="text-sm font-medium">{t('modules_yours')}</h2>
      {!modules.data.length ? (
        <p className="rounded-lg border border-dashed px-6 py-12 text-center text-muted-foreground">
          {t('modules_none')}
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {modules.data.map((m) => (
            <li key={m.spec.name} className="flex flex-col gap-2 rounded-lg border p-4">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <h3 className="truncate font-medium">{Object.values(m.spec.label).find(Boolean)}</h3>
                  <p className="text-xs text-muted-foreground" dir="ltr">
                    {m.spec.name} · v{m.spec.version}
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={() => setEditing({ module: m, isNew: false })}>
                  {t('module_edit')}
                </Button>
              </div>
              <div className="flex flex-wrap gap-1">
                <Badge variant="outline">{t('fields_n', { n: m.spec.fields.length })}</Badge>
                {m.slot ? (
                  <Badge variant="outline">
                    <Code />
                    {t('module_has_slot')}
                  </Badge>
                ) : null}
                {m.spec.shared ? <Badge variant="outline">{t('module_shared')}</Badge> : null}
                {!m.spec.access.editors ? <Badge variant="warning-light">{t('module_admins_only')}</Badge> : null}
              </div>
              <div className="mt-auto flex gap-1">
                <Button size="sm" variant="ghost" onClick={() => setPromoting(m.spec.name)}>
                  <ShareNetwork />
                  {t('module_promote')}
                </Button>
                <button
                  type="button"
                  className={`${buttonClass('ghost', 'icon-sm')} ms-auto text-destructive`}
                  aria-label={`${t('module_remove')}: ${m.spec.name}`}
                  onClick={() => setRemoving(m.spec.name)}
                >
                  <Trash className="size-4" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <AlertDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('module_remove_title', { name: removing ?? '' })}</AlertDialogTitle>
            <AlertDialogDescription>{t('module_remove_text')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() =>
                void api<{ retired?: { file: string; to: string | null }[] }>(
                  `/api/projects/${projectId}/modules/${removing}`,
                  { method: 'DELETE' },
                )
                  .then((r) => {
                    const aside = r.retired?.find((x) => x.to);
                    toast.success(aside ? t('module_removed_aside', { to: aside.to! }) : t('module_removed'));
                    changed();
                  })
                  .catch((e) => toast.error(t(errorKey(e))))
              }
            >
              {t('module_remove')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!promoting} onOpenChange={(o) => !o && setPromoting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('module_promote_title', { name: promoting ?? '' })}</AlertDialogTitle>
            <AlertDialogDescription>{t('module_promote_text')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                void api<{ path: string }>(`/api/projects/${projectId}/modules/${promoting}/promote`, {
                  method: 'POST',
                })
                  .then((r) => toast.success(t('module_promoted', { path: r.path })))
                  .catch((e) => toast.error(t(errorKey(e))))
              }
            >
              {t('module_promote')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Library open={library} onClose={() => setLibrary(false)} projectId={projectId} onAdded={changed} />
    </div>
  );
}

function Library({
  open,
  onClose,
  projectId,
  onAdded,
}: {
  open: boolean;
  onClose(): void;
  projectId: string;
  onAdded(): void;
}) {
  const { t } = useI18n();
  const shared = useQuery({
    queryKey: ['library'],
    queryFn: () => api<{ spec: Spec; slot: boolean }[]>('/api/library'),
    enabled: open,
  });
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('module_from_library')}</DialogTitle>
          <DialogDescription>{t('module_promote_text')}</DialogDescription>
        </DialogHeader>
        {shared.isPending ? (
          <Loader />
        ) : !shared.data?.length ? (
          <p className="text-sm text-muted-foreground">{t('module_library_none')}</p>
        ) : (
          <ul className="grid gap-2">
            {shared.data.map((m) => (
              <li key={m.spec.name} className="flex items-center gap-2 rounded-md border p-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{Object.values(m.spec.label).find(Boolean)}</p>
                  <p className="text-xs text-muted-foreground" dir="ltr">
                    {m.spec.name} · v{m.spec.version}
                  </p>
                </div>
                <Button
                  size="sm"
                  onClick={() =>
                    void api(`/api/projects/${projectId}/modules/from-library`, { body: { name: m.spec.name } })
                      .then(() => {
                        toast.success(t('module_added'));
                        onAdded();
                        onClose();
                      })
                      .catch((e) => toast.error(t(errorKey(e))))
                  }
                >
                  {t('add')}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Labels({
  id,
  label,
  value,
  locales,
  onChange,
}: {
  id: string;
  label: string;
  value: L10n;
  locales: Locale[];
  onChange(v: L10n): void;
}) {
  return (
    <fieldset className="grid gap-1.5">
      <legend className="mb-1.5 text-sm font-medium">{label}</legend>
      <div className="grid gap-2 sm:grid-cols-3">
        {locales.map((l) => (
          <Input
            key={l.code}
            id={`${id}-${l.code}`}
            aria-label={`${label} (${l.label})`}
            dir={l.dir}
            lang={l.code}
            placeholder={l.label}
            value={value[l.code] ?? ''}
            onChange={(e) => onChange({ ...value, [l.code]: e.target.value })}
          />
        ))}
      </div>
    </fieldset>
  );
}

function FieldRows({
  fields,
  onChange,
  locales,
  collections,
  nested,
  idPrefix,
}: {
  fields: BuilderField[];
  onChange(f: BuilderField[]): void;
  locales: Locale[];
  collections: string[];
  nested?: boolean;
  idPrefix: string;
}) {
  const { t } = useI18n();
  const set = (i: number, f: Partial<BuilderField>) => onChange(fields.map((x, j) => (j === i ? { ...x, ...f } : x)));
  const types = nested ? TYPES.filter((x) => x !== 'list') : TYPES;
  return (
    <ol className={`grid gap-3 ${nested ? 'ms-4 border-s ps-4' : ''}`}>
      {fields.map((f, i) => {
        const id = `${idPrefix}-${i}`;
        return (
          <li key={i} className="grid gap-3 rounded-md border p-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor={`${id}-name`}>{t('field_name')}</Label>
                <Input
                  id={`${id}-name`}
                  dir="ltr"
                  className="w-44"
                  value={f.name}
                  onChange={(e) => set(i, { name: e.target.value })}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor={`${id}-type`}>{t('field_type')}</Label>
                <Select
                  id={`${id}-type`}
                  value={f.type}
                  onValueChange={(type) =>
                    set(i, {
                      type,
                      ...(type === 'list' && !f.fields?.length
                        ? { fields: [{ type: 'text', name: 'text', label: empty(locales) }] }
                        : {}),
                    })
                  }
                >
                  <SelectTrigger className="w-44">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {types.map((x) => (
                      <SelectItem key={x} value={x}>
                        {t(`type_${x}` as MessageKey)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <button
                type="button"
                className={`${buttonClass('ghost', 'icon-sm')} ms-auto`}
                aria-label={t('field_remove', { name: f.name || '…' })}
                onClick={() => onChange(fields.filter((_, j) => j !== i))}
              >
                <Trash className="size-4" />
              </button>
            </div>
            <Labels
              id={`${id}-label`}
              label={t('field_label')}
              value={f.label}
              locales={locales}
              onChange={(label) => set(i, { label })}
            />
            {f.type === 'select' ? (
              <div className="grid gap-1.5">
                <Label htmlFor={`${id}-options`}>{t('field_options')}</Label>
                <Input
                  id={`${id}-options`}
                  value={(f.options ?? []).map((o) => o.value).join(', ')}
                  onChange={(e) =>
                    set(i, {
                      options: e.target.value
                        .split(',')
                        .map((v) => v.trim())
                        .filter(Boolean)
                        .map((v) => ({ value: v, label: v })),
                    })
                  }
                />
              </div>
            ) : null}
            {f.type === 'reference' ? (
              <div className="flex flex-wrap items-end gap-3">
                <div className="grid gap-1.5">
                  <Label htmlFor={`${id}-target`}>{t('field_target')}</Label>
                  <Select
                    id={`${id}-target`}
                    value={f.collection ?? ''}
                    onValueChange={(collection) => set(i, { collection })}
                  >
                    <SelectTrigger className="w-52">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {collections.map((c) => (
                        <SelectItem key={c} value={c}>
                          {c}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Checkbox
                  checked={!!f.multiple}
                  onCheckedChange={(multiple) => set(i, { multiple })}
                  label={t('field_multiple')}
                />
              </div>
            ) : null}
            {f.type === 'list' ? (
              <div className="grid gap-2">
                <p className="text-sm font-medium">{t('field_subfields')}</p>
                <FieldRows
                  fields={f.fields ?? []}
                  onChange={(sub) => set(i, { fields: sub })}
                  locales={locales}
                  collections={collections}
                  nested
                  idPrefix={id}
                />
              </div>
            ) : null}
          </li>
        );
      })}
      <li>
        <Button
          variant="outline"
          size="sm"
          onClick={() => onChange([...fields, { type: 'text', name: '', label: empty(locales) }])}
        >
          <Plus />
          {t('field_add')}
        </Button>
      </li>
    </ol>
  );
}

function ModuleEditor({
  projectId,
  initial,
  isNew,
  locales,
  collections,
  taken,
  backend,
  onDone,
}: {
  projectId: string;
  initial: ProjectModule;
  isNew: boolean;
  locales: Locale[];
  collections: string[];
  taken: string[];
  backend: string;
  onDone(saved: boolean): void;
}) {
  const { t } = useI18n();
  const [spec, setSpec] = useState<Spec>(initial.spec);
  const [slot, setSlot] = useState(initial.slot);
  const [tried, setTried] = useState(false);
  const todo = problems(spec, isNew, taken);
  const save = useMutation({
    mutationFn: () =>
      api<ProjectModule>(`/api/projects/${projectId}/modules/${spec.name}`, {
        method: 'PUT',
        body: { spec: toSpec(spec), slot },
      }),
    onSuccess: (m) => {
      toast.success(t('module_saved', { version: m.spec.version ?? '' }));
      toast(t('module_rebuild'));
      onDone(true);
    },
  });
  const serverProblems: string[] =
    save.error instanceof PlatformError && Array.isArray(save.error.details.problems)
      ? save.error.details.problems
      : [];
  const byType = (types: string[]) => spec.fields.filter((f) => types.includes(f.type) && f.name);

  return (
    <form
      className="mx-auto flex w-full max-w-4xl flex-col gap-6 p-6"
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (!todo.length) save.mutate();
      }}
    >
      <header className="flex items-center gap-3">
        <h2 className="flex-1 text-lg font-medium">{isNew ? t('module_new') : spec.name}</h2>
        <Button type="button" variant="outline" onClick={() => onDone(false)}>
          {t('cancel')}
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {t('save')}
        </Button>
      </header>

      {tried && (todo.length || save.error) ? (
        <div role="alert" className="rounded-lg border border-warning/40 bg-warning/5 p-4 text-sm">
          <p className="font-medium">{t('error_module_invalid')}</p>
          <ul className="ms-5 list-disc">
            {todo.map((k) => (
              <li key={k}>{t(k)}</li>
            ))}
            {serverProblems.map((p) => (
              <li key={p} dir="ltr">
                {p}
              </li>
            ))}
            {save.error && !serverProblems.length ? <li>{t(errorKey(save.error))}</li> : null}
          </ul>
        </div>
      ) : null}

      {isNew ? (
        <div className="grid gap-1.5">
          <Label htmlFor="module-key">{t('module_key')}</Label>
          <Input
            id="module-key"
            dir="ltr"
            className="w-64"
            placeholder="test-drives"
            value={spec.name}
            onChange={(e) => setSpec({ ...spec, name: e.target.value.toLowerCase() })}
          />
          <p className="text-xs text-muted-foreground">{t('module_key_help')}</p>
        </div>
      ) : null}
      <Labels
        id="module-label"
        label={t('module_label')}
        value={spec.label}
        locales={locales}
        onChange={(label) => setSpec({ ...spec, label })}
      />
      <Labels
        id="module-singular"
        label={t('module_singular')}
        value={spec.singular}
        locales={locales}
        onChange={(singular) => setSpec({ ...spec, singular })}
      />

      <section className="grid gap-3">
        <h3 className="font-medium">{t('module_fields')}</h3>
        <FieldRows
          fields={spec.fields}
          onChange={(fields) => setSpec({ ...spec, fields })}
          locales={locales}
          collections={collections}
          idPrefix="field"
        />
      </section>

      <section className="grid gap-3">
        <h3 className="font-medium">{t('module_screen')}</h3>
        <div className="flex flex-wrap gap-4">
          {(
            [
              ['titleField', 'module_title_field', ['text', 'textarea'], false],
              ['imageField', 'module_image_field', ['image'], true],
              ['subtitleField', 'module_subtitle_field', TYPES as readonly string[], true],
            ] as const
          ).map(([key, label, types, optional]) => (
            <div key={key} className="grid gap-1.5">
              <Label htmlFor={`screen-${key}`}>{t(label)}</Label>
              <Select
                id={`screen-${key}`}
                value={spec.screen[key] ?? '-'}
                onValueChange={(v) =>
                  setSpec({ ...spec, screen: { ...spec.screen, [key]: v === '-' ? undefined : v } })
                }
              >
                <SelectTrigger className="w-48">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {optional ? <SelectItem value="-">{t('none')}</SelectItem> : null}
                  {byType([...types]).map((f) => (
                    <SelectItem key={f.name} value={f.name}>
                      {f.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ))}
        </div>
      </section>

      <div className="grid gap-1.5">
        <Label htmlFor="module-route">{t('module_route')}</Label>
        <Input
          id="module-route"
          dir="ltr"
          className="w-72"
          placeholder={`/${spec.name || 'module'}/:slug`}
          value={spec.route ?? ''}
          onChange={(e) => setSpec({ ...spec, route: e.target.value })}
        />
      </div>

      <div className="grid gap-1">
        <Switch
          checked={spec.access.editors}
          onCheckedChange={(editors) => setSpec({ ...spec, access: { editors } })}
          label={t('module_editors')}
        />
        <p className="text-xs text-muted-foreground">{t('module_editors_lead')}</p>
      </div>

      {backend === 'nest' || backend === 'spring' ? (
        <div className="grid gap-1 rounded-md border p-3">
          <p className="text-sm font-medium">{t(backend === 'nest' ? 'module_service' : 'module_service_spring')}</p>
          <p className="text-xs text-muted-foreground">
            {backend === 'nest'
              ? t('module_service_lead', { name: spec.name || '…' })
              : t('module_service_spring_lead', { name: spec.name || '…', Name: pascal(spec.name) || '…' })}
          </p>
        </div>
      ) : (
        <div className="grid gap-1">
          <Checkbox
            checked={slot}
            disabled={initial.slot}
            onCheckedChange={setSlot}
            label={t('module_slot')}
            description={t('module_slot_lead')}
          />
        </div>
      )}
    </form>
  );
}
