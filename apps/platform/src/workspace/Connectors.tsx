/*
 * Connectors (DECISIONS.md D115): MCP servers for every project, in Settings → Connectors, with
 * presets and a short guide; and in the Atelier's composer, the ones switched on for this project's
 * conversations (kept per project). Secrets are typed here and never shown again.
 */
import { Plug, Plus, Trash } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@frescokit/ui/button';
import { Checkbox } from '@frescokit/ui/checkbox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuTrigger } from '@frescokit/ui/dropdown-menu';
import { Input } from '@frescokit/ui/input';
import { Label } from '@frescokit/ui/label';
import { cn } from '@frescokit/ui/lib/utils';
import { Segmented } from '@frescokit/ui/segmented';
import { SettingsGroup, SettingsRow } from '@frescokit/ui/settings-dialog';
import { Switch } from '@frescokit/ui/switch';
import { toast } from '@frescokit/ui/toast';
import { api, errorKey } from '@/api';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';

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

export const useConnectors = () =>
  useQuery({ queryKey: ['connectors'], queryFn: () => api<Connector[]>('/api/connectors') });

/** Ready-made connectors: what to fill in, and where its key comes from. */
const PRESETS: { id: string; label: string; guide: MessageKey; value: Partial<Connector> & { secret?: string } }[] = [
  {
    id: 'playwright',
    label: 'Playwright',
    guide: 'conn_guide_playwright',
    value: { name: 'playwright', kind: 'stdio', command: 'npx', args: ['-y', '@playwright/mcp@latest'] },
  },
  {
    id: 'supabase',
    label: 'Supabase',
    guide: 'conn_guide_supabase',
    value: {
      name: 'supabase',
      kind: 'stdio',
      command: 'npx',
      args: ['-y', '@supabase/mcp-server-supabase@latest'],
      secret: 'SUPABASE_ACCESS_TOKEN',
    },
  },
  {
    id: 'neon',
    label: 'Neon',
    guide: 'conn_guide_neon',
    value: {
      name: 'neon',
      kind: 'http',
      url: 'https://mcp.neon.tech/mcp',
      tokenEnv: 'NEON_API_KEY',
      secret: 'NEON_API_KEY',
    },
  },
  {
    id: 'github',
    label: 'GitHub',
    guide: 'conn_guide_github',
    value: {
      name: 'github',
      kind: 'http',
      url: 'https://api.githubcopilot.com/mcp/',
      tokenEnv: 'GITHUB_PERSONAL_ACCESS_TOKEN',
      secret: 'GITHUB_PERSONAL_ACCESS_TOKEN',
    },
  },
];

/** Adding a connector: a preset or one's own, its fields, and its secret if it has one. */
function AddConnector({ onDone }: { onDone(): void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [preset, setPreset] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'stdio' | 'http'>('stdio');
  const [command, setCommand] = useState('');
  const [args, setArgs] = useState('');
  const [url, setUrl] = useState('');
  const [secretName, setSecretName] = useState('');
  const [secret, setSecret] = useState('');
  const choose = (id: string) => {
    const p = PRESETS.find((x) => x.id === id)!;
    setPreset(id);
    setName(p.value.name ?? '');
    setKind(p.value.kind ?? 'stdio');
    setCommand(p.value.command ?? '');
    setArgs((p.value.args ?? []).join(' '));
    setUrl(p.value.url ?? '');
    setSecretName(p.value.secret ?? '');
    setSecret('');
  };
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
  const guide = PRESETS.find((p) => p.id === preset)?.guide;
  return (
    <form
      className="grid gap-4 px-4 py-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="flex flex-wrap gap-2">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => choose(p.id)}
            className={cn(
              'rounded-full border px-3 py-1 text-xs transition-colors hover:bg-accent',
              preset === p.id && 'border-primary/50 bg-primary/8 text-foreground',
            )}
          >
            {p.label}
          </button>
        ))}
      </div>
      {guide ? <p className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">{t(guide)}</p> : null}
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

/** Settings → Connectors: the list, switched on or off for new conversations, and adding one. */
export function ConnectorsSettings() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const list = useConnectors();
  const [adding, setAdding] = useState(false);
  const toggle = useMutation({
    mutationFn: (c: Connector) =>
      api(`/api/connectors/${c.name}`, { method: 'PUT', body: { ...c, enabled: !c.enabled } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['connectors'] }),
    onError: (e) => toast.error(t(errorKey(e))),
  });
  const remove = useMutation({
    mutationFn: (name: string) => api(`/api/connectors/${name}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['connectors'] }),
    onError: (e) => toast.error(t(errorKey(e))),
  });
  return (
    <>
      <p className="mb-3 text-sm text-muted-foreground">{t('conn_lead')}</p>
      <SettingsGroup>
        {(list.data ?? []).map((c) => (
          <SettingsRow
            key={c.name}
            label={
              <span className="flex items-center gap-2">
                <Plug aria-hidden className="size-3.5 text-muted-foreground" />
                {c.name}
              </span>
            }
            description={
              <span className="font-mono text-xs" dir="ltr">
                {c.kind === 'stdio' ? [c.command, ...(c.args ?? [])].join(' ') : c.url}
              </span>
            }
          >
            <span className="flex items-center gap-1">
              <Switch
                checked={c.enabled}
                aria-label={t('conn_enabled', { name: c.name })}
                onCheckedChange={() => toggle.mutate(c)}
              />
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={t('conn_remove', { name: c.name })}
                onClick={() => remove.mutate(c.name)}
              >
                <Trash />
              </Button>
            </span>
          </SettingsRow>
        ))}
        {adding ? (
          <AddConnector onDone={() => setAdding(false)} />
        ) : (
          <div className="flex justify-between gap-2 px-4 py-3">
            <p className="text-xs text-muted-foreground">{list.data?.length ? '' : t('conn_none')}</p>
            <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
              <Plus />
              {t('conn_add')}
            </Button>
          </div>
        )}
      </SettingsGroup>
    </>
  );
}

/** The connectors switched on for a project's conversations: those enabled in Settings, unless changed here. */
export function useActiveConnectors(projectId: string) {
  const list = useConnectors();
  const key = `fk-atelier-connectors-${projectId}`;
  const [picked, setPicked] = useState<string[] | null>(() => {
    try {
      const v = localStorage.getItem(key);
      return v ? JSON.parse(v) : null;
    } catch {
      return null;
    }
  });
  const all = list.data ?? [];
  const active = picked ?? all.filter((c) => c.enabled).map((c) => c.name);
  const names = active.filter((n) => all.some((c) => c.name === n));
  const toggle = (name: string) => {
    const next = names.includes(name) ? names.filter((n) => n !== name) : [...names, name];
    setPicked(next);
    localStorage.setItem(key, JSON.stringify(next));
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
