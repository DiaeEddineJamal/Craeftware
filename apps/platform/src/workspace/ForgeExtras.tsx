/*
 * Settings → Forge, the rest of the harness's own settings (DECISIONS.md D136): a project's variables for
 * the AI (names only once saved), system notifications, what Forge keeps on this computer with Clean up
 * now, and the import of earlier Claude Code and Codex conversations (D127) from here.
 */
import { ArrowsClockwise, Broom, ClockCounterClockwise, Plus, X } from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@craeftware/ui/button';
import { Input } from '@craeftware/ui/input';
import { Spinner } from '@craeftware/ui/loader';
import { SettingsGroup, SettingsRow } from '@craeftware/ui/settings-dialog';
import { Switch } from '@craeftware/ui/switch';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey, useProjects } from '@/api';
import { draftUploads } from './drafts';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { useForgeSettings, useSaveForgeSettings, type ForgeSettings } from './forge-settings';
import { ImportHistoryDialog } from './ImportHistory';
import { allowNotifications, notificationsAvailable } from './notify';

/** Bytes in the reader's language and units (Intl's own kB, MB, GB, in Arabic too). */
export function formatBytes(bytes: number, locale: string) {
  const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte'] as const;
  let n = bytes;
  let i = 0;
  while (n >= 1000 && i < units.length - 1) {
    n /= 1000;
    i += 1;
  }
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: units[i],
    unitDisplay: 'short',
    maximumFractionDigits: n < 10 && i > 0 ? 1 : 0,
  }).format(n);
}

/**
 * A project's variables for the AI (D136): name and value typed, then only the name shows, marked as set;
 * Replace types a new value, the × removes it. A value is never sent back to the page.
 */
export function EnvVarsRow({ projectId, names }: { projectId: string; names: string[] }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [replacing, setReplacing] = useState<string | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const put = async (values: Record<string, string | null>) => {
    try {
      const r = await api<{ vars: string[] }>(`/api/forge/env/${projectId}`, { method: 'PUT', body: { values } });
      qc.setQueryData<ForgeSettings>(['forge-settings', projectId], (old) => (old ? { ...old, vars: r.vars } : old));
      setError(null);
      return true;
    } catch (e) {
      setError(errorKey(e));
      return false;
    }
  };
  const add = async () => {
    const n = (replacing ?? name).trim();
    if (!n) return;
    if (await put({ [n]: value })) {
      setName('');
      setValue('');
      setReplacing(null);
    }
  };
  return (
    <SettingsRow label={t('forge_env')} description={t('forge_env_lead')} stacked>
      <div className="grid gap-2">
        {names.length ? (
          <ul className="grid divide-y rounded-md border" aria-label={t('forge_env')}>
            {names.map((n) => (
              <li key={n} className="flex items-center gap-2 py-1.5 ps-3 pe-1.5" data-var={n}>
                <bdi className="min-w-0 flex-1 truncate font-mono text-xs" dir="ltr">
                  {n}
                </bdi>
                <span className="text-xs text-muted-foreground">{t('forge_env_set')}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setReplacing(n);
                    setValue('');
                  }}
                  aria-label={t('forge_env_replace_label', { name: n })}
                >
                  <ArrowsClockwise />
                  {t('forge_env_replace')}
                </Button>
                <button
                  type="button"
                  onClick={() => void put({ [n]: null })}
                  aria-label={t('forge_env_remove', { name: n })}
                  className="grid size-7 place-items-center rounded text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X aria-hidden className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex flex-wrap items-start gap-2">
          {replacing ? (
            <span className="flex h-8 items-center gap-1 font-mono text-xs" dir="ltr">
              <bdi>{replacing}</bdi>
            </span>
          ) : (
            <Input
              data-setting="env-name"
              value={name}
              onChange={(x) => setName(x.target.value.toUpperCase())}
              placeholder="API_KEY"
              aria-label={t('forge_env_name')}
              spellCheck={false}
              autoComplete="off"
              dir="ltr"
              className="w-44"
              inputClassName="font-mono text-xs"
            />
          )}
          <Input
            data-setting="env-value"
            type="password"
            value={value}
            onChange={(x) => setValue(x.target.value)}
            onKeyDown={(x) => {
              if (x.key === 'Enter') void add();
            }}
            placeholder={t('forge_env_value')}
            aria-label={replacing ? t('forge_env_new_value', { name: replacing }) : t('forge_env_value')}
            spellCheck={false}
            autoComplete="new-password"
            dir="ltr"
            error={error ? t(error) : false}
            className="min-w-40 flex-1"
            inputClassName="font-mono text-xs"
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => void add()}
            disabled={!(replacing ?? name).trim()}
            aria-label={replacing ? undefined : t('forge_env_add_label')}
          >
            <Plus />
            {replacing ? t('forge_env_save') : t('forge_env_add')}
          </Button>
          {replacing ? (
            <Button variant="ghost" size="sm" onClick={() => setReplacing(null)}>
              {t('cancel')}
            </Button>
          ) : null}
        </div>
      </div>
    </SettingsRow>
  );
}

/**
 * System notifications (D136), off until turned on: turning them on asks this browser (or the desktop
 * app) for the permission first, and stays off when it is refused.
 */
export function NotificationsGroup() {
  const { t } = useI18n();
  const settings = useForgeSettings(null);
  const save = useSaveForgeSettings();
  const [refused, setRefused] = useState(false);
  const available = notificationsAvailable();
  return (
    <SettingsGroup title={t('forge_notify')}>
      <SettingsRow
        label={t('forge_notify_switch')}
        description={
          !available ? t('forge_notify_unavailable') : refused ? t('forge_notify_refused') : t('forge_notify_lead')
        }
      >
        <Switch
          checked={settings.effective.notifications}
          disabled={!available}
          aria-label={t('forge_notify_switch')}
          onCheckedChange={async (on) => {
            if (on && !(await allowNotifications())) return setRefused(true);
            setRefused(false);
            void save('global', { notifications: on });
          }}
        />
      </SettingsRow>
    </SettingsGroup>
  );
}

type StorageReport = {
  copies: {
    id: string;
    kind: 'worktree' | 'copy';
    bytes: number;
    project: string | null;
    conversations: { project: string; id: string; title: string }[];
    busy: boolean;
    changes: boolean;
  }[];
  leftovers: { count: number; bytes: number };
  undo: { count: number; bytes: number; unused: number };
  files: { count: number; bytes: number; unused: number };
  freeable: number;
  total: number;
};

/** What Forge keeps on this computer (D136), and Clean up now: only what no conversation references. */
export function StorageGroup() {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const projects = useProjects();
  // with the files unsent messages hold, which only this browser knows of (D205)
  const report = useQuery({
    queryKey: ['forge-storage'],
    queryFn: () => api<StorageReport>('/api/forge/storage', { body: { drafts: draftUploads() } }),
  });
  const [cleaning, setCleaning] = useState(false);
  const size = (n: number) => formatBytes(n, locale);
  const nameOf = (id: string | null) => projects.data?.find((p) => p.id === id)?.name ?? t('forge_storage_no_project');
  const clean = async () => {
    setCleaning(true);
    try {
      const before = report.data?.total ?? 0;
      const r = await api<{ report: StorageReport }>('/api/forge/storage/clean', {
        body: { drafts: draftUploads() },
      });
      qc.setQueryData(['forge-storage'], r.report);
      toast.success(t('forge_storage_freed', { size: size(Math.max(0, before - r.report.total)) }));
    } catch (e) {
      toast.error(t(errorKey(e)));
    } finally {
      setCleaning(false);
    }
  };
  // an older server (or none yet) answers without the report: shown as loading
  const d = Array.isArray(report.data?.copies) ? report.data : undefined;
  return (
    <SettingsGroup title={t('forge_storage')}>
      <SettingsRow label={t('forge_storage_total')} description={t('forge_storage_lead')}>
        <span className="font-mono text-sm tabular-nums" data-storage="total">
          {d ? size(d.total) : '…'}
        </span>
      </SettingsRow>
      <SettingsRow
        label={t('forge_storage_copies')}
        description={t('forge_storage_copies_lead', { count: d?.copies.length ?? 0 })}
        stacked={!!d?.copies.length}
      >
        {d?.copies.length ? (
          <ul className="grid divide-y rounded-md border" aria-label={t('forge_storage_copies')}>
            {d.copies.map((c) => (
              <li key={c.id} className="flex items-center gap-3 px-3 py-2 text-xs" data-copy={c.id}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">
                    {c.conversations.length
                      ? c.conversations.map((x) => x.title || t('ai_conv_untitled')).join(', ')
                      : t('forge_storage_no_conversation')}
                  </span>
                  <span className="text-muted-foreground">
                    {nameOf(c.project)}
                    {' · '}
                    {t(c.kind === 'worktree' ? 'forge_storage_worktree' : 'forge_storage_plain')}
                    {c.busy ? ` · ${t('forge_storage_busy')}` : c.changes ? ` · ${t('forge_storage_changes')}` : ''}
                  </span>
                </span>
                <span className="shrink-0 font-mono tabular-nums text-muted-foreground">{size(c.bytes)}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </SettingsRow>
      {d?.leftovers.count ? (
        <SettingsRow
          label={t('forge_storage_leftovers')}
          description={t('forge_storage_leftovers_lead', { count: d.leftovers.count })}
        >
          <span className="font-mono text-xs tabular-nums text-muted-foreground">{size(d.leftovers.bytes)}</span>
        </SettingsRow>
      ) : null}
      <SettingsRow
        label={t('forge_storage_undo')}
        description={t('forge_storage_unused', { count: d?.undo.count ?? 0, unused: d?.undo.unused ?? 0 })}
      >
        <span className="font-mono text-xs tabular-nums text-muted-foreground">{d ? size(d.undo.bytes) : '…'}</span>
      </SettingsRow>
      <SettingsRow
        label={t('forge_storage_files')}
        description={t('forge_storage_unused', { count: d?.files.count ?? 0, unused: d?.files.unused ?? 0 })}
      >
        <span className="font-mono text-xs tabular-nums text-muted-foreground">{d ? size(d.files.bytes) : '…'}</span>
      </SettingsRow>
      <SettingsRow label={t('forge_storage_clean')} description={t('forge_storage_clean_lead')}>
        <Button variant="outline" size="sm" onClick={() => void clean()} disabled={cleaning || !d}>
          <Broom />
          {d ? t('forge_storage_clean_size', { size: size(d.freeable) }) : t('forge_storage_clean')}
        </Button>
      </SettingsRow>
    </SettingsGroup>
  );
}

type HistoryFolder = {
  path: string;
  name: string;
  claude: number;
  codex: number;
  desktop: number;
  at: string;
  project: string | null;
};

/**
 * The import of earlier Claude Code and Codex conversations, their desktop apps' included, from the settings:
 * one project's (D127), or every folder of this computer that has some (D181), added as a project on the way
 * when it is not one yet.
 */
export function HistoryGroup({ projectId }: { projectId: string | null }) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const folders = useQuery({
    queryKey: ['history-folders'],
    queryFn: () => api<HistoryFolder[]>('/api/history/folders'),
    enabled: !projectId,
    staleTime: 60_000,
  });
  const day = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  const start = async (f: HistoryFolder) => {
    if (f.project) return setOpen(f.project);
    setAdding(f.path);
    try {
      const p = await api<{ id: string }>('/api/projects', { body: { path: f.path } });
      for (const k of ['projects', 'history-folders']) void qc.invalidateQueries({ queryKey: [k] });
      setOpen(p.id);
    } catch (e) {
      toast.error(t(errorKey(e)));
    } finally {
      setAdding(null);
    }
  };
  const list = Array.isArray(folders.data) ? folders.data : [];
  const shown = all ? list : list.slice(0, 6);
  return (
    <SettingsGroup title={t('forge_history')}>
      {projectId ? (
        <SettingsRow label={t('forge_history_import')} description={t('forge_history_lead')}>
          <Button variant="outline" size="sm" onClick={() => setOpen(projectId)}>
            <ClockCounterClockwise />
            {t('forge_history_open')}
          </Button>
        </SettingsRow>
      ) : (
        <>
          <SettingsRow
            label={t('forge_history_import')}
            description={t(
              folders.isPending ? 'forge_history_reading' : list.length ? 'forge_history_all' : 'forge_history_none',
            )}
          />
          {shown.map((f) => (
            <SettingsRow
              key={f.path}
              label={f.name}
              description={
                <>
                  <bdi dir="ltr" className="font-mono text-[11px]">
                    {f.path}
                  </bdi>
                  <span className="block">
                    {[
                      f.claude ? t('forge_history_claude', { n: f.claude }) : '',
                      f.codex ? t('forge_history_codex', { n: f.codex }) : '',
                      f.desktop ? t('forge_history_desktop', { n: f.desktop }) : '',
                      day.format(new Date(f.at)),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </>
              }
            >
              <Button variant="outline" size="sm" disabled={!!adding} onClick={() => void start(f)}>
                {adding === f.path ? <Spinner size={14} /> : <ClockCounterClockwise />}
                {t(f.project ? 'forge_history_open' : 'forge_history_add')}
              </Button>
            </SettingsRow>
          ))}
          {list.length > shown.length ? (
            <div className="px-4 py-2">
              <Button variant="ghost" size="sm" onClick={() => setAll(true)}>
                {t('forge_history_more', { n: list.length - shown.length })}
              </Button>
            </div>
          ) : null}
        </>
      )}
      {open ? <ImportHistoryDialog projectId={open} open onClose={() => setOpen(null)} /> : null}
    </SettingsGroup>
  );
}
