/*
 * Connectors (DECISIONS.md D115): MCP servers for every project, in Settings → Connectors, with
 * a catalogue grouped by type (ConnectorCatalog) and one's own; and in the Atelier's composer, the ones switched on for this project's
 * conversations (kept per project). Secrets are typed here and never shown again.
 */
import { ArrowsClockwise, ArrowUpRight, CaretRight, Check, MagnifyingGlass, Plug, Plus } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@craeftware/ui/button';
import { Checkbox } from '@craeftware/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@craeftware/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@craeftware/ui/dropdown-menu';
import { Input } from '@craeftware/ui/input';
import { Label } from '@craeftware/ui/label';
import { cn } from '@craeftware/ui/lib/utils';
import { Segmented } from '@craeftware/ui/segmented';
import { Switch } from '@craeftware/ui/switch';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey } from '@/api';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import {
  CATALOG,
  CATEGORIES,
  catalogOf,
  catalogOfFound,
  CLAUDE_CONNECTORS_PAGE,
  nameOfFound,
  ServiceMark,
  type CatalogItem,
  type Category,
  type Found,
} from './ConnectorCatalog';
import { ConnectorDialog, type Managed } from './ConnectorDialog';
import { Spinner } from '@craeftware/ui/loader';
import { useForgeSettings, useSaveForgeSettings } from './forge-settings';

export type Connector = {
  name: string;
  kind: 'stdio' | 'http';
  command?: string;
  args?: string[];
  url?: string;
  tokenEnv?: string;
  env?: Record<string, string>;
  enabled: boolean;
};

/** The connectors already set up in Claude Code and Codex (D116); asking Claude Code takes a moment. */
export const useFoundConnectors = () =>
  useQuery({
    queryKey: ['connectors-found'],
    queryFn: () => api<Found[]>('/api/connectors/found'),
    staleTime: 120_000,
  });

export const linkButton =
  'inline-flex h-8 w-fit items-center gap-1.5 rounded-md border bg-background px-3 text-xs font-medium transition-colors hover:bg-accent';

/** A connector's row: its name is the button, stretched over the whole row; the switch stays above it. */
const rowClass =
  'relative flex items-center gap-3 px-3 py-2.5 transition-colors first:rounded-t-xl last:rounded-b-xl hover:bg-accent/40';
const rowButton =
  'min-w-0 flex-1 text-start outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset';
const caret = 'size-3.5 shrink-0 text-foreground-subtle rtl:-scale-x-100';

export const useConnectors = () =>
  useQuery({ queryKey: ['connectors'], queryFn: () => api<Connector[]>('/api/connectors') });

/** Switches a connector on or off for new conversations. */
export function useConnectorSwitch() {
  const { t } = useI18n();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (c: Connector) =>
      api(`/api/connectors/${c.name}`, { method: 'PUT', body: { ...c, enabled: !c.enabled } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['connectors'] }),
    onError: (e) => toast.error(t(errorKey(e))),
  });
}

/** A connector of one's own: its fields, and its secret if it has one. */
function AddConnector({ onDone }: { onDone(): void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'stdio' | 'http'>('stdio');
  const [command, setCommand] = useState('');
  const [args, setArgs] = useState('');
  const [url, setUrl] = useState('');
  const [secretName, setSecretName] = useState('');
  const [secret, setSecret] = useState('');
  const save = useMutation({
    mutationFn: () =>
      api('/api/connectors', {
        body: {
          name,
          kind,
          ...(kind === 'stdio'
            ? { command, args: args.split(/\s+/).filter(Boolean) }
            : { url, ...(secretName ? { tokenEnv: secretName } : {}) }),
          ...(secretName && secret ? { env: { [secretName]: secret } } : {}),
          enabled: true,
        },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['connectors'] });
      toast.success(t('conn_saved', { name }));
      onDone();
    },
    onError: (e) => toast.error(t(errorKey(e))),
  });
  return (
    <form
      className="grid gap-4 px-4 py-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="grid gap-1.5">
        <Label htmlFor="conn-name">{t('conn_name')}</Label>
        <Input
          id="conn-name"
          dir="ltr"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="playwright"
        />
      </div>
      <Segmented
        label={t('conn_kind')}
        value={kind}
        onChange={(v) => setKind(v)}
        options={[
          { value: 'stdio', label: t('conn_kind_stdio') },
          { value: 'http', label: t('conn_kind_http') },
        ]}
      />
      {kind === 'stdio' ? (
        <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
          <div className="grid gap-1.5">
            <Label htmlFor="conn-command">{t('conn_command')}</Label>
            <Input
              id="conn-command"
              dir="ltr"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder="npx"
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="conn-args">{t('conn_args')}</Label>
            <Input
              id="conn-args"
              dir="ltr"
              value={args}
              onChange={(e) => setArgs(e.target.value)}
              placeholder="-y @playwright/mcp@latest"
            />
          </div>
        </div>
      ) : (
        <div className="grid gap-1.5">
          <Label htmlFor="conn-url">{t('conn_url')}</Label>
          <Input id="conn-url" dir="ltr" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-[14rem_1fr]">
        <div className="grid gap-1.5">
          <Label htmlFor="conn-secret-name">{t('conn_secret_name')}</Label>
          <Input
            id="conn-secret-name"
            dir="ltr"
            value={secretName}
            onChange={(e) => setSecretName(e.target.value.toUpperCase())}
            placeholder="API_KEY"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="conn-secret">{t('conn_secret')}</Label>
          <Input
            id="conn-secret"
            dir="ltr"
            type="password"
            autoComplete="off"
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
          />
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onDone}>
          {t('cancel')}
        </Button>
        <Button type="submit" size="sm" disabled={!name.trim() || save.isPending}>
          {t('save')}
        </Button>
      </div>
    </form>
  );
}

/** Connecting one from the catalogue: its key when it needs one, then it is saved for every project. */
function ConnectDialog({ item, onClose }: { item: CatalogItem | null; onClose(): void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [secret, setSecret] = useState('');
  const save = useMutation({
    mutationFn: (it: CatalogItem) => {
      const { secret: secretName, ...value } = it.value;
      return api('/api/connectors', {
        body: { ...value, ...(secretName && secret ? { env: { [secretName]: secret } } : {}), enabled: true },
      });
    },
    onSuccess: (_r, it) => {
      void qc.invalidateQueries({ queryKey: ['connectors'] });
      toast.success(t('conn_saved', { name: it.label }));
      setSecret('');
      onClose();
    },
    onError: (e) => toast.error(t(errorKey(e))),
  });
  return (
    <Dialog
      open={!!item}
      onOpenChange={(o) => {
        if (!o) {
          setSecret('');
          onClose();
        }
      }}
    >
      <DialogContent>
        {item ? (
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate(item);
            }}
          >
            <DialogHeader>
              <div className="flex items-center gap-3">
                <ServiceMark item={item} name={item.value.name} className="size-11" />
                <div className="grid gap-0.5">
                  <DialogTitle>{t('cat_connect_title', { name: item.label })}</DialogTitle>
                  <DialogDescription>{t(item.lead)}</DialogDescription>
                </div>
              </div>
            </DialogHeader>
            {item.account ? (
              <div className="grid gap-2 rounded-lg border p-3">
                <p className="text-sm font-medium">{t('cat_sign_in_title')}</p>
                <p className="text-xs text-pretty text-muted-foreground">
                  {t('cat_sign_in_lead', { name: item.label })}
                </p>
                <a href={CLAUDE_CONNECTORS_PAGE} target="_blank" rel="noreferrer noopener" className={linkButton}>
                  {t('cat_sign_in', { name: item.label })}
                  <ArrowUpRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
                </a>
              </div>
            ) : null}
            {!item.keyUrl && item.guide ? (
              <p className="rounded-lg bg-muted px-3 py-2 text-xs text-pretty text-muted-foreground">{t(item.guide)}</p>
            ) : null}
            {item.value.secret ? (
              <div className="grid gap-1.5">
                {item.account ? <p className="text-xs font-medium text-muted-foreground">{t('cat_or_key')}</p> : null}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label htmlFor="cat-secret">{t('cat_key', { name: item.value.secret })}</Label>
                  {item.keyUrl ? (
                    <a
                      href={item.keyUrl}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary-ink hover:underline"
                    >
                      {t('cat_get_key', { name: item.label })}
                      <ArrowUpRight aria-hidden className="size-3 rtl:-scale-x-100" />
                    </a>
                  ) : null}
                </div>
                <Input
                  id="cat-secret"
                  dir="ltr"
                  type="password"
                  autoComplete="off"
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                />
                <p className="text-xs text-foreground-subtle">{t('cat_key_kept')}</p>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">{t('cat_no_key')}</p>
            )}
            <p className="truncate font-mono text-[11px] text-foreground-subtle" dir="ltr">
              {item.value.kind === 'stdio'
                ? [item.value.command, ...(item.value.args ?? [])].join(' ')
                : item.value.url}
            </p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={onClose}>
                {t('cancel')}
              </Button>
              <Button type="submit" size="sm" disabled={save.isPending || (!!item.value.secret && !secret.trim())}>
                {t('cat_connect')}
              </Button>
            </div>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Settings → Connectors (D116), laid out like Claude's desktop app: the connectors added, each with its
 * service's mark and a switch for new conversations, a click on any opening it (D174); then a catalogue of useful ones grouped by type,
 * searchable; and a connector of one's own.
 */
export function ConnectorsSettings() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const list = useConnectors();
  const found = useFoundConnectors();
  const [custom, setCustom] = useState(false);
  const [connecting, setConnecting] = useState<CatalogItem | null>(null);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<Category | 'all'>('all');
  const [shownNow, setShown] = useState<Managed | null>(null);
  const toggle = useConnectorSwitch();
  const saved = list.data ?? [];
  // the one open follows the list: signed in or out, it says so
  const opened: Managed | null =
    shownNow && 'found' in shownNow
      ? {
          found:
            (found.data ?? []).find((f) => f.source === shownNow.found.source && f.name === shownNow.found.name) ??
            shownNow.found,
        }
      : shownNow;
  const q = query.trim().toLowerCase();
  const matches = (label: string, lead: string) =>
    !q || label.toLowerCase().includes(q) || lead.toLowerCase().includes(q);
  const shown = CATALOG.filter((c) => (category === 'all' || c.category === category) && matches(c.label, t(c.lead)));
  return (
    <div className="grid grid-cols-1 gap-6">
      <div className="grid grid-cols-1 gap-3">
        <p className="text-sm text-pretty text-muted-foreground">{t('conn_lead')}</p>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex h-9 min-w-0 flex-[1_1_12rem] items-center gap-2 rounded-lg border bg-background px-3 focus-within:ring-2 focus-within:ring-ring">
            <MagnifyingGlass aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('cat_search')}
              aria-label={t('cat_search')}
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-foreground-subtle"
            />
          </label>
          <Button size="sm" variant="outline" onClick={() => setCustom(true)}>
            <Plus />
            {t('cat_custom')}
          </Button>
        </div>
      </div>

      {saved.length ? (
        <section className="grid gap-2" aria-labelledby="conn-yours">
          <h3 id="conn-yours" className="text-xs font-medium text-muted-foreground">
            {t('cat_yours')}
          </h3>
          <div className="divide-y rounded-xl border">
            {saved
              .filter((c) => matches(c.name, catalogOf(c.name)?.label ?? ''))
              .map((c) => {
                const item = catalogOf(c.name);
                return (
                  <div key={c.name} className={rowClass}>
                    <ServiceMark item={item} name={c.name} target={c.url} />
                    <button type="button" onClick={() => setShown({ saved: c })} className={rowButton}>
                      <span className="block truncate text-sm font-medium">{item?.label ?? c.name}</span>
                      <span className="block truncate font-mono text-[11px] text-foreground-subtle" dir="ltr">
                        {c.kind === 'stdio' ? [c.command, ...(c.args ?? [])].join(' ') : c.url}
                      </span>
                    </button>
                    <span className="relative z-10 flex">
                      <Switch
                        checked={c.enabled}
                        aria-label={t('conn_enabled', { name: c.name })}
                        onCheckedChange={() => toggle.mutate(c)}
                      />
                    </span>
                    <CaretRight aria-hidden className={caret} />
                  </div>
                );
              })}
          </div>
        </section>
      ) : null}

      <section className="grid gap-2" aria-labelledby="conn-found">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="conn-found" className="text-xs font-medium text-muted-foreground">
            {t('cat_found')}
          </h3>
          <button
            type="button"
            onClick={() =>
              void qc.fetchQuery({
                queryKey: ['connectors-found'],
                queryFn: () => api<Found[]>('/api/connectors/found?refresh=1'),
              })
            }
            className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowsClockwise aria-hidden className={cn('size-3.5', found.isFetching && 'motion-safe:animate-spin')} />
            {t('cat_found_refresh')}
          </button>
        </div>
        {found.isPending ? (
          <p className="flex items-center gap-2 rounded-xl border px-3 py-3 text-xs text-muted-foreground">
            <Spinner size={12} />
            {t('cat_found_reading')}
          </p>
        ) : (found.data ?? []).length ? (
          <div className="divide-y rounded-xl border">
            {(found.data ?? [])
              .filter((f) => matches(nameOfFound(f), catalogOfFound(f)?.label ?? ''))
              .map((f) => {
                const item = catalogOfFound(f);
                return (
                  <div key={`${f.source}:${f.name}`} className={rowClass}>
                    <ServiceMark item={item} name={nameOfFound(f)} target={f.target} />
                    <button type="button" onClick={() => setShown({ found: f })} className={rowButton}>
                      <span className="block truncate text-sm font-medium">{nameOfFound(f)}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {t(`cat_source_${f.source.replace(/-/g, '_')}` as MessageKey)}
                      </span>
                    </button>
                    {f.state === 'connected' ? (
                      <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                        <span aria-hidden className="size-1.5 rounded-full bg-success" />
                        {t('cat_state_connected')}
                      </span>
                    ) : (
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {t(`cat_state_${f.state.replace(/-/g, '_')}` as MessageKey)}
                      </span>
                    )}
                    <CaretRight aria-hidden className={caret} />
                  </div>
                );
              })}
          </div>
        ) : (
          <p className="rounded-xl border px-3 py-3 text-xs text-muted-foreground">{t('cat_found_none')}</p>
        )}
      </section>

      <section className="grid gap-3" aria-labelledby="conn-browse">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="conn-browse" className="text-xs font-medium text-muted-foreground">
            {t('cat_browse')}
          </h3>
        </div>
        <div role="tablist" aria-label={t('cat_browse')} className="flex flex-wrap gap-1">
          {(['all', ...CATEGORIES] as const).map((c) => (
            <button
              key={c}
              type="button"
              role="tab"
              aria-selected={category === c}
              onClick={() => setCategory(c)}
              className={cn(
                'h-7 rounded-full px-3 text-xs transition-colors',
                category === c
                  ? 'bg-foreground text-background'
                  : 'text-muted-foreground hover:bg-accent hover:text-foreground',
              )}
            >
              {t(`cat_type_${c}` as MessageKey)}
            </button>
          ))}
        </div>
        {(category === 'all' ? CATEGORIES : [category]).map((cat) => {
          const items = shown.filter((c) => c.category === cat);
          if (!items.length) return null;
          return (
            <div key={cat} className="grid gap-2">
              {category === 'all' ? (
                <p className="text-[11px] font-medium text-foreground-subtle">{t(`cat_type_${cat}` as MessageKey)}</p>
              ) : null}
              <div className="grid gap-2 sm:grid-cols-2">
                {items.map((item) => {
                  const on = saved.find((c) => c.name === item.value.name);
                  const already = (found.data ?? []).find(
                    (f) => f.state === 'connected' && catalogOfFound(f)?.id === item.id,
                  );
                  return (
                    <div
                      key={item.id}
                      className="relative flex items-start gap-3 rounded-xl border p-3 transition-colors hover:bg-accent/40"
                    >
                      <ServiceMark item={item} name={item.value.name} />
                      <button
                        type="button"
                        onClick={() =>
                          on ? setShown({ saved: on }) : already ? setShown({ found: already }) : setConnecting(item)
                        }
                        className={rowButton}
                      >
                        <span className="block truncate text-sm font-medium">{item.label}</span>
                        <span className="line-clamp-2 text-xs text-pretty text-muted-foreground">{t(item.lead)}</span>
                      </button>
                      {on || already ? (
                        <span className="flex h-7 shrink-0 items-center gap-1 text-xs text-muted-foreground">
                          <Check aria-hidden weight="bold" className="size-3.5 text-primary" />
                          {on ? t('cat_added') : t('cat_state_connected')}
                        </span>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          className="relative z-10 h-7 shrink-0"
                          onClick={() => setConnecting(item)}
                        >
                          {t('cat_connect')}
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
        {!shown.length ? <p className="py-6 text-center text-sm text-muted-foreground">{t('cat_none')}</p> : null}
      </section>

      <ConnectDialog item={connecting} onClose={() => setConnecting(null)} />
      <ConnectorDialog shown={opened} onClose={() => setShown(null)} onKey={setConnecting} />
      <Dialog open={custom} onOpenChange={setCustom}>
        <DialogContent className="max-w-[40rem] p-0">
          <DialogHeader className="px-5 pt-5">
            <DialogTitle>{t('cat_custom')}</DialogTitle>
            <DialogDescription>{t('cat_custom_lead')}</DialogDescription>
          </DialogHeader>
          <AddConnector onDone={() => setCustom(false)} />
        </DialogContent>
      </Dialog>
    </div>
  );
}

/**
 * The connectors this project's conversations use: picked for the project in Forge's settings (D134),
 * or those switched on for every project until one is picked.
 */
export function useActiveConnectors(projectId: string) {
  const list = useConnectors();
  const picked = useForgeSettings(projectId).effective.connectors;
  const save = useSaveForgeSettings();
  const found = useFoundConnectors();
  // the person's connected claude.ai connectors join the list for Claude Code, off until switched on (D116)
  const account: Connector[] = (found.data ?? [])
    .filter((f) => f.source === 'claude-account' && f.state === 'connected')
    .map((f) => ({ name: `claude.ai:${f.name}`, kind: 'http', url: f.target, enabled: false }));
  const all = [...(list.data ?? []), ...account];
  const active = picked ?? all.filter((c) => c.enabled).map((c) => c.name);
  const names = active.filter((n) => all.some((c) => c.name === n));
  const toggle = (name: string) => {
    const next = names.includes(name) ? names.filter((n) => n !== name) : [...names, name];
    void save(projectId, { connectors: next });
  };
  return { all, names, toggle };
}

/** In the composer: which connectors this conversation can use. */
export function ConnectorsMenu({ active }: { active: ReturnType<typeof useActiveConnectors> }) {
  const { t } = useI18n();
  if (!active.all.length) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger>
        <button
          type="button"
          aria-label={t('conn_menu', { n: active.names.length })}
          className={cn(
            'flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
            active.names.length
              ? 'bg-primary/12 text-primary'
              : 'text-muted-foreground hover:bg-accent hover:text-foreground',
          )}
        >
          <Plug className="size-4" />
          {active.names.length ? <span className="font-mono text-xs">{active.names.length}</span> : null}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>{t('conn_title')}</DropdownMenuLabel>
        <div className="grid gap-1 px-2 pb-2">
          {active.all.map((c) => (
            <Checkbox
              key={c.name}
              checked={active.names.includes(c.name)}
              onCheckedChange={() => active.toggle(c.name)}
              label={c.name}
            />
          ))}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
