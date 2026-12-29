/*
 * Settings → Forge (DECISIONS.md D134): Forge's own settings, t3code's way. A picker at the top chooses
 * "All projects" (the global values) or one project (its overrides: each field says "Same as all
 * projects" until it is changed, and a Reset takes it back). The AIs (programs, data folders, sign-in,
 * Codex's own configuration), the runs and the sounds are global; what a new conversation starts with
 * is both. The working copy, the setup, dev and check commands are a project's only (D135).
 */
import { ArrowCounterClockwise, ArrowsClockwise, Plus, X } from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Button } from '@craeftware/ui/button';
import { Input } from '@craeftware/ui/input';
import { setSoundsMuted } from '@craeftware/ui/lib/sound';
import { Segmented } from '@craeftware/ui/segmented';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@craeftware/ui/select';
import { SettingsGroup, SettingsRow } from '@craeftware/ui/settings-dialog';
import { Switch } from '@craeftware/ui/switch';
import { api, useProjects } from '@/api';
import { inDesktop } from '@/desktop';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { SignInButton, type Cli } from './AiHelper';
import { effortName, modelIn, useModels, type CliName } from './Choices';
import {
  useForgeSettings,
  useSaveForgeSettings,
  type ForgeEffective,
  type ForgeKey,
  type ForgeValues,
  type Permission,
} from './forge-settings';
import { EnvVarsRow, HistoryGroup, NotificationsGroup, StorageGroup } from './ForgeExtras';
import { ProviderIcon } from './ProviderIcons';

const CLIS: { name: CliName; label: string; home: string }[] = [
  { name: 'claude', label: 'Claude Code', home: 'CLAUDE_CONFIG_DIR' },
  { name: 'codex', label: 'Codex', home: 'CODEX_HOME' },
];
const PERMISSIONS: Permission[] = ['read', 'edit', 'auto', 'full'];
const DEFAULT = '__default';
const EFFORTS: Record<CliName, string[]> = {
  claude: ['low', 'medium', 'high', 'xhigh', 'max'],
  codex: ['low', 'medium', 'high', 'xhigh'],
};

/** `initialScope`: a project's id to open on (Forge's menu opens on the project worked on), else all projects. */
export function ForgeSettings({ initialScope }: { initialScope?: string }) {
  const { t } = useI18n();
  const projects = useProjects();
  const [scope, setScope] = useState(initialScope ?? 'global');
  const found = (projects.data ?? []).filter((p) => p.found);
  const scratch = found.find((p) => p.id === scope)?.kind === 'scratch';
  // a project that went away: back to all projects
  const shown = scope === 'global' || found.some((p) => p.id === scope) || projects.isPending ? scope : 'global';
  const project = shown === 'global' ? null : shown;
  const settings = useForgeSettings(project);
  const save = useSaveForgeSettings();
  const e = settings.effective;
  const own = (project ? settings.data?.project : settings.data?.global) ?? {};
  // a typed value (the inactivity limit) waits for the server, so a refused one stays in its field
  const set = (values: Partial<Record<ForgeKey, unknown>>, quiet = false) =>
    save(shown, values, { quiet, optimistic: !quiet });

  const scoped: Scoped = { project: project !== null, own, reset: (k) => void set({ [k]: null }) };

  return (
    <>
      <SettingsGroup>
        <SettingsRow label={t('forge_scope')} description={t('forge_scope_lead')}>
          <Select value={shown} onValueChange={(v) => setScope(v)}>
            <SelectTrigger className="w-56" aria-label={t('forge_scope')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="global">{t('forge_scope_all')}</SelectItem>
              {found.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsRow>
      </SettingsGroup>

      {project ? null : <AisSettings />}

      <SettingsGroup title={t('forge_new')}>
        <ScopedRow scoped={scoped} k="cli" label={t('forge_default_ai')} description={t('forge_default_ai_lead')}>
          <Segmented
            label={t('forge_default_ai')}
            value={e.cli}
            onChange={(v) => void set({ cli: v })}
            options={CLIS.map((c) => ({ value: c.name, label: c.label }))}
          />
        </ScopedRow>
        <ScopedRow
          scoped={scoped}
          k="permission"
          label={t('ai_permissions')}
          description={t(`ai_perm_${e.permission}_desc` as MessageKey)}
        >
          <Select value={e.permission} onValueChange={(v) => void set({ permission: v })}>
            <SelectTrigger className="w-48" aria-label={t('ai_permissions')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PERMISSIONS.map((p) => (
                <SelectItem key={p} value={p}>
                  {t(`ai_perm_${p}` as MessageKey)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </ScopedRow>
        <ScopedRow scoped={scoped} k="web" label={t('forge_web')} description={t('forge_web_lead')}>
          <Switch checked={e.web} onCheckedChange={(v) => void set({ web: v })} aria-label={t('forge_web')} />
        </ScopedRow>
        <ScopedRow scoped={scoped} k="commands" label={t('forge_commands')} description={t('forge_commands_lead')}>
          <Switch
            checked={e.commands}
            onCheckedChange={(v) => void set({ commands: v })}
            aria-label={t('forge_commands')}
          />
        </ScopedRow>
      </SettingsGroup>

      {CLIS.map((c) => (
        <CliDefaults key={c.name} cli={c.name} label={c.label} values={e} set={set} scoped={scoped} />
      ))}

      {project ? (
        <>
          <ProjectCommands key={project} values={e} scratch={scratch} set={set} />
          <SettingsGroup title={t('forge_env_group')}>
            <EnvVarsRow projectId={project} names={settings.data?.vars ?? []} />
            <ListRow
              k="allowedCommands"
              label={t('forge_allowed')}
              description={t('forge_allowed_lead')}
              placeholder="npm test"
              addLabel={t('forge_allowed_add_label')}
              removeLabel={(command) => t('forge_allowed_remove', { command })}
              addButtonLabel={t('forge_allowed_add_button')}
              value={e.allowedCommands}
              save={(v) => set({ allowedCommands: v }, true)}
            />
          </SettingsGroup>
          <HistoryGroup projectId={project} />
          <p className="text-xs text-pretty text-muted-foreground">{t('forge_project_note')}</p>
        </>
      ) : (
        <>
          <SettingsGroup title={t('forge_runs')}>
            <MinutesRow value={e.idleMinutes} fixed={!!settings.data?.fixed.idleMinutes} set={set} />
            <SettingsRow
              label={t('forge_max_runs')}
              description={
                settings.data?.fixed.maxRuns
                  ? t('forge_fixed_env', { name: 'CRAEFTWARE_AI_MAX_RUNS' })
                  : t('forge_max_runs_lead')
              }
            >
              <Select value={String(e.maxRuns)} onValueChange={(v) => void set({ maxRuns: Number(v) })}>
                <SelectTrigger className="w-20" aria-label={t('forge_max_runs')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {String(n)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </SettingsRow>
          </SettingsGroup>
          <SettingsGroup title={t('forge_sounds')}>
            <SettingsRow label={t('forge_sounds_switch')} description={t('forge_sounds_lead')}>
              <Switch
                checked={e.sounds}
                aria-label={t('forge_sounds_switch')}
                onCheckedChange={(v) => {
                  // heard (or not) at once, wherever Forge is open
                  setSoundsMuted(!v);
                  void set({ sounds: v });
                }}
              />
            </SettingsRow>
          </SettingsGroup>
          <SettingsGroup title={t('forge_archive_group')}>
            <SettingsRow label={t('forge_archive_merged')} description={t('forge_archive_merged_lead')}>
              <Switch
                checked={e.archiveMerged}
                onCheckedChange={(v) => void set({ archiveMerged: v })}
                aria-label={t('forge_archive_merged')}
              />
            </SettingsRow>
          </SettingsGroup>
          <SettingsGroup title={t('forge_env_group')}>
            <SettingsRow label={t('forge_whole_env')} description={t('forge_whole_env_lead')}>
              <Switch
                checked={e.wholeEnv}
                onCheckedChange={(v) => void set({ wholeEnv: v })}
                aria-label={t('forge_whole_env')}
              />
            </SettingsRow>
          </SettingsGroup>
          <SettingsGroup title={t('forge_awake_group')}>
            <SettingsRow label={t('forge_awake')} description={t('forge_awake_lead')}>
              <Switch
                checked={e.keepAwake}
                onCheckedChange={(v) => void set({ keepAwake: v })}
                aria-label={t('forge_awake')}
              />
            </SettingsRow>
            {inDesktop() ? (
              <SettingsRow label={t('tray_keep')} description={t('tray_keep_lead')}>
                <Switch checked={e.tray} onCheckedChange={(v) => void set({ tray: v })} aria-label={t('tray_keep')} />
              </SettingsRow>
            ) : null}
          </SettingsGroup>
          <NotificationsGroup />
          <StorageGroup />
          <HistoryGroup projectId={null} />
          <p className="text-xs text-pretty text-muted-foreground" data-note="per-project">
            {t('forge_per_project_note')}
          </p>
        </>
      )}
    </>
  );
}

type Save = (values: Partial<Record<ForgeKey, unknown>>, quiet?: boolean) => Promise<MessageKey | null>;

/**
 * A project's own settings (D135): what its working copies leave out and how they are set up, how it runs
 * (a project from scratch's dev server) and its checks. No "same as all projects": these have no global value.
 */
function ProjectCommands({ values, scratch, set }: { values: ForgeEffective; scratch: boolean; set: Save }) {
  const { t } = useI18n();
  // typed values wait for the server, so a refused one stays in its field with the reason under it
  const save = (k: ForgeKey) => (v: unknown) => set({ [k]: v }, true);
  return (
    <>
      <SettingsGroup title={t('forge_wc')}>
        <ExcludeRow value={values.exclude} save={save('exclude')} />
        <TextRow
          k="setupCommand"
          label={t('forge_setup')}
          description={t('forge_setup_lead')}
          placeholder="npm ci"
          value={values.setupCommand}
          save={save('setupCommand')}
        />
      </SettingsGroup>
      <SettingsGroup title={t('forge_running')}>
        {scratch ? (
          <>
            <TextRow
              k="devCommand"
              label={t('forge_dev')}
              description={t('forge_dev_lead')}
              placeholder="npm run dev"
              value={values.devCommand}
              save={save('devCommand')}
            />
            <TextRow
              k="devUrl"
              label={t('forge_dev_url')}
              description={t('forge_dev_url_lead')}
              placeholder="http://localhost:5173"
              value={values.devUrl}
              save={save('devUrl')}
            />
          </>
        ) : (
          <SettingsRow label={t('forge_running_template')} description={t('forge_running_template_lead')} />
        )}
      </SettingsGroup>
      <SettingsGroup title={t('forge_checks')}>
        <TextRow
          k="checkCommand"
          label={t('forge_check')}
          description={t('forge_check_lead')}
          placeholder="npm test"
          value={values.checkCommand}
          save={save('checkCommand')}
        />
      </SettingsGroup>
    </>
  );
}

/** A command or an address, typed in full under its label and saved when the field is left; empty is none. */
function TextRow({
  k,
  label,
  description,
  placeholder,
  value,
  save,
}: {
  k: ForgeKey;
  label: string;
  description: string;
  placeholder: string;
  value: string;
  save(value: string | null): Promise<MessageKey | null>;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<MessageKey | null>(null);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(value);
  }
  const commit = async () => {
    if (draft.trim() === value) return setError(null);
    setError(await save(draft.trim() || null));
  };
  return (
    <SettingsRow label={label} description={description} stacked>
      <Input
        data-setting={k}
        value={draft}
        onChange={(x) => setDraft(x.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(x) => {
          if (x.key === 'Enter') void commit();
        }}
        placeholder={placeholder}
        aria-label={label}
        spellCheck={false}
        autoComplete="off"
        dir="ltr"
        error={error ? t(error) : false}
        inputClassName="font-mono text-xs"
      />
    </SettingsRow>
  );
}

/**
 * What the project's working copies leave out (D135), beyond what always stays out: one pattern per entry
 * (a folder, a file or a glob, as in a .gitignore), removed with its ×, added with the field under them.
 */
function ExcludeRow({ value, save }: { value: string[]; save(value: string[] | null): Promise<MessageKey | null> }) {
  const { t } = useI18n();
  return (
    <ListRow
      k="exclude"
      label={t('forge_exclude')}
      description={t('forge_exclude_lead')}
      placeholder="coverage/"
      addLabel={t('forge_exclude_add_label')}
      removeLabel={(pattern) => t('forge_exclude_remove', { pattern })}
      value={value}
      save={save}
    />
  );
}

/** A list of entries typed one by one (D135, D136): each removed with its ×, added with the field under them. */
export function ListRow({
  k,
  label,
  description,
  placeholder,
  addLabel,
  removeLabel,
  addButtonLabel,
  value,
  save,
}: {
  k: string;
  label: string;
  description: ReactNode;
  placeholder: string;
  addLabel: string;
  removeLabel(entry: string): string;
  /** The add button's accessible name, when "Add" alone would be ambiguous on the page. */
  addButtonLabel?: string;
  value: string[];
  save(value: string[] | null): Promise<MessageKey | null>;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<MessageKey | null>(null);
  const add = async () => {
    const p = draft.trim();
    if (!p) return;
    if (value.includes(p)) return setDraft('');
    const refused = await save([...value, p]);
    setError(refused);
    if (!refused) setDraft('');
  };
  const remove = async (p: string) => {
    const next = value.filter((x) => x !== p);
    setError(await save(next.length ? next : null));
  };
  return (
    <SettingsRow label={label} description={description} stacked>
      <div className="grid gap-2">
        {value.length ? (
          <ul className="flex flex-wrap gap-1.5" aria-label={label}>
            {value.map((p) => (
              <li
                key={p}
                className="flex items-center gap-1 rounded-md border bg-muted/40 ps-2 pe-0.5 font-mono text-xs"
                dir="ltr"
              >
                <bdi>{p}</bdi>
                <button
                  type="button"
                  onClick={() => void remove(p)}
                  aria-label={removeLabel(p)}
                  className="grid size-5 place-items-center rounded text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X aria-hidden className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex items-start gap-2">
          <Input
            data-setting={k}
            value={draft}
            onChange={(x) => setDraft(x.target.value)}
            onKeyDown={(x) => {
              if (x.key === 'Enter') void add();
            }}
            placeholder={placeholder}
            aria-label={addLabel}
            spellCheck={false}
            autoComplete="off"
            dir="ltr"
            error={error ? t(error) : false}
            className="flex-1"
            inputClassName="font-mono text-xs"
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => void add()}
            disabled={!draft.trim()}
            aria-label={addButtonLabel}
          >
            <Plus />
            {t('forge_exclude_add')}
          </Button>
        </div>
      </div>
    </SettingsRow>
  );
}

type RowProps = { k: keyof ForgeValues; label: string; description?: ReactNode; children: ReactNode };
type Scoped = { project: boolean; own: Partial<ForgeValues>; reset(k: keyof ForgeValues): void };

/** A setting's row: in a project, whether it is the project's own (with Reset) or the same as all projects. */
function ScopedRow({ k, label, description, children, scoped }: RowProps & { scoped: Scoped }) {
  const { t } = useI18n();
  const mine = scoped.project && scoped.own[k] !== undefined;
  return (
    <SettingsRow
      label={label}
      description={
        <>
          {description}
          {scoped.project ? (
            <span className="mt-1 flex items-center gap-1.5" data-scope={mine ? 'own' : 'inherited'}>
              <span className={mine ? 'text-primary-ink' : 'text-foreground-subtle'}>
                {t(mine ? 'forge_own' : 'forge_same')}
              </span>
              {mine ? (
                <button
                  type="button"
                  onClick={() => scoped.reset(k)}
                  aria-label={t('forge_reset_label', { setting: label })}
                  className="inline-flex items-center gap-1 rounded px-1 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ArrowCounterClockwise aria-hidden className="size-3" />
                  {t('forge_reset')}
                </button>
              ) : null}
            </span>
          ) : null}
        </>
      }
    >
      {children}
    </SettingsRow>
  );
}

/** One AI's model, effort, speed and ultracode for new conversations. */
function CliDefaults({
  cli,
  label,
  values,
  set,
  scoped,
}: {
  cli: CliName;
  label: string;
  values: ForgeValues;
  set(values: Partial<Record<ForgeKey, unknown>>): Promise<unknown>;
  scoped: Scoped;
}) {
  const { t } = useI18n();
  const models = useModels();
  const list = (models.data?.[cli] ?? []).filter((m) => m.id !== 'default' && !m.needs);
  const model = values[`${cli}Model`];
  const current = modelIn(list, model);
  const efforts = current ? current.efforts : EFFORTS[cli];
  const effort = values[`${cli}Effort`];
  const modelLabel = `${label} · ${t('ai_model_section')}`;
  const effortLabel = `${label} · ${t('ai_effort')}`;
  const speedLabel = `${label} · ${t('ai_speed')}`;
  const ultraLabel = `${label} · ${t('ai_ultracode')}`;
  return (
    <SettingsGroup title={label}>
      <ScopedRow scoped={scoped} k={`${cli}Model`} label={t('ai_model_section')}>
        <Select
          value={current?.id ?? (model || DEFAULT)}
          onValueChange={(v) => {
            const id = v === DEFAULT ? '' : v;
            const next = list.find((m) => m.id === id);
            // an effort the new model does not have goes back to automatic
            void set({
              [`${cli}Model`]: id,
              ...(effort && next && !next.efforts.includes(effort) ? { [`${cli}Effort`]: '' } : {}),
            });
          }}
        >
          <SelectTrigger className="w-48" aria-label={modelLabel}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={DEFAULT}>{t('ai_model_default')}</SelectItem>
            {/* a model set before but no longer offered still shows, by its id */}
            {model && !current ? <SelectItem value={model}>{model}</SelectItem> : null}
            {list.map((m) => (
              <SelectItem key={m.id} value={m.id}>
                {m.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </ScopedRow>
      {efforts.length ? (
        <ScopedRow scoped={scoped} k={`${cli}Effort`} label={t('ai_effort')}>
          <Select
            value={effort || DEFAULT}
            onValueChange={(v) => void set({ [`${cli}Effort`]: v === DEFAULT ? '' : v })}
          >
            <SelectTrigger className="w-48" aria-label={effortLabel}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={DEFAULT}>{t('ai_effort_auto')}</SelectItem>
              {effort && !efforts.includes(effort) ? (
                <SelectItem value={effort}>{effortName(t, effort)}</SelectItem>
              ) : null}
              {efforts.map((x) => (
                <SelectItem key={x} value={x}>
                  {effortName(t, x)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </ScopedRow>
      ) : null}
      <ScopedRow scoped={scoped} k={`${cli}Speed`} label={t('ai_speed')} description={t('forge_speed_lead')}>
        <Segmented
          label={speedLabel}
          value={values[`${cli}Speed`]}
          onChange={(v) => void set({ [`${cli}Speed`]: v })}
          options={[
            { value: 'standard', label: t('ai_speed_standard') },
            { value: 'fast', label: t('ai_speed_fast') },
          ]}
        />
      </ScopedRow>
      <ScopedRow
        scoped={scoped}
        k={`${cli}Ultracode`}
        label={t('ai_ultracode')}
        description={t(cli === 'claude' ? 'ai_ultracode_desc_claude' : 'ai_ultracode_desc_codex')}
      >
        <Switch
          checked={values[`${cli}Ultracode`]}
          onCheckedChange={(v) => void set({ [`${cli}Ultracode`]: v })}
          aria-label={ultraLabel}
        />
      </ScopedRow>
    </SettingsGroup>
  );
}

/** The inactivity limit: typed in minutes, saved when the field is left or Enter is pressed. */
function MinutesRow({
  value,
  fixed,
  set,
}: {
  value: number;
  fixed: boolean;
  set(values: Partial<Record<ForgeKey, unknown>>, quiet?: boolean): Promise<MessageKey | null>;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(String(value));
  const [error, setError] = useState<MessageKey | null>(null);
  // a value saved elsewhere (another window) replaces the draft
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(String(value));
  }
  const commit = async () => {
    const n = Number(draft);
    if (String(value) === draft.trim()) return setError(null);
    setError(Number.isInteger(n) && n >= 5 && n <= 240 ? await set({ idleMinutes: n }, true) : 'error_forge_setting');
  };
  return (
    <SettingsRow
      label={t('forge_idle')}
      description={fixed ? t('forge_fixed_env', { name: 'CRAEFTWARE_AI_IDLE_MS' }) : t('forge_idle_lead')}
    >
      <span className="flex items-center gap-2">
        <Input
          type="number"
          min={5}
          max={240}
          inputMode="numeric"
          value={draft}
          onChange={(x) => setDraft(x.target.value)}
          onBlur={() => void commit()}
          onKeyDown={(x) => {
            if (x.key === 'Enter') void commit();
          }}
          aria-label={t('forge_idle')}
          error={error ? t(error) : false}
          className="w-20"
          inputClassName="font-mono"
        />
        <span className="text-xs text-muted-foreground">{t('forge_minutes')}</span>
      </span>
    </SettingsRow>
  );
}

/** The AIs (global): each one's state and sign-in, its program, its data folder; Codex's own configuration. */
function AisSettings() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const settings = useForgeSettings(null);
  const save = useSaveForgeSettings();
  const clis = useQuery({ queryKey: ['ai'], queryFn: () => api<Cli[]>('/api/ai'), staleTime: 60_000 });
  const [checking, setChecking] = useState(false);
  const recheck = async () => {
    setChecking(true);
    try {
      qc.setQueryData(['ai'], await api<Cli[]>('/api/ai?refresh=1'));
    } catch {
      // the list stays as it was
    } finally {
      setChecking(false);
    }
  };
  const e = settings.effective;
  return (
    <SettingsGroup title={t('forge_ais')}>
      {CLIS.map((c) => {
        const info = clis.data?.find((x) => x.name === c.name);
        const home = settings.data?.homes[c.name] ?? '';
        const onPath = settings.data?.found[c.name];
        return (
          <div key={c.name} className="grid grid-cols-1" data-cli={c.name}>
            <SettingsRow
              label={
                <span className="flex items-center gap-2 font-medium">
                  <ProviderIcon cli={c.name} aria-hidden className="size-4" />
                  {c.label}
                </span>
              }
              description={
                !info ? (
                  t('ai_not_installed')
                ) : (
                  <span>
                    {info.signedIn ? t('ai_ready') : t('ai_signed_out')}
                    {' · '}
                    {t('forge_version')} {/* the version alone in Geist Mono, left to right inside the Arabic line */}
                    <bdi className="font-mono">{info.version}</bdi>
                    {info.signedIn && info.method ? (
                      <>
                        {' · '}
                        <bdi>{info.method}</bdi>
                      </>
                    ) : null}
                  </span>
                )
              }
            >
              <span className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void recheck()}
                  disabled={checking}
                  title={t('forge_check_again')}
                >
                  <ArrowsClockwise className={checking ? 'animate-spin motion-reduce:animate-none' : undefined} />
                  {t('forge_check_again')}
                </Button>
                {info ? <SignInButton cli={info} again={info.signedIn} /> : null}
              </span>
            </SettingsRow>
            <PathRow
              k={`${c.name}Path`}
              label={`${c.label} · ${t('forge_program')}`}
              shownLabel={t('forge_program')}
              value={e[`${c.name}Path`]}
              placeholder={onPath ?? ''}
              description={onPath ? t('forge_program_found', { path: onPath }) : t('forge_program_none')}
              save={(v) => save('global', { [`${c.name}Path`]: v }, { quiet: true, optimistic: false })}
            />
            <PathRow
              k={`${c.name}Home`}
              label={`${c.label} · ${t('forge_data')}`}
              shownLabel={t('forge_data')}
              value={e[`${c.name}Home`]}
              placeholder={home}
              description={t('forge_data_lead', { name: c.home, path: home })}
              save={(v) => save('global', { [`${c.name}Home`]: v }, { quiet: true, optimistic: false })}
            />
            {c.name === 'codex' ? (
              <SettingsRow label={t('forge_codex_config')} description={t('forge_codex_config_lead')}>
                <Switch
                  checked={e.codexUserConfig}
                  onCheckedChange={(v) => void save('global', { codexUserConfig: v })}
                  aria-label={t('forge_codex_config')}
                />
              </SettingsRow>
            ) : null}
          </div>
        );
      })}
    </SettingsGroup>
  );
}

/** A path typed in full, checked by the server when the field is left; empty is the default. */
function PathRow({
  k,
  label,
  shownLabel,
  value,
  placeholder,
  description,
  save,
}: {
  k: string;
  label: string;
  shownLabel: string;
  value: string;
  placeholder: string;
  description: string;
  save(value: string): Promise<MessageKey | null>;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<MessageKey | null>(null);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(value);
  }
  const commit = async () => {
    if (draft.trim() === value) return setError(null);
    setError(await save(draft.trim()));
  };
  return (
    <SettingsRow
      label={<span className="ps-6">{shownLabel}</span>}
      description={<span className="ps-6 block">{description}</span>}
    >
      <Input
        data-setting={k}
        value={draft}
        onChange={(x) => setDraft(x.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(x) => {
          if (x.key === 'Enter') void commit();
        }}
        placeholder={placeholder}
        aria-label={label}
        spellCheck={false}
        dir="ltr"
        error={error ? t(error) : false}
        className="w-64"
        inputClassName="font-mono text-xs"
      />
    </SettingsRow>
  );
}
