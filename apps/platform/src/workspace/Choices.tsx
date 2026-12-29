/*
 * The Atelier's choices for a request (DECISIONS.md D115): the model and its effort, per CLI and kept
 * for next time, and a skill picked from / in the message box. The server checks every choice
 * against the CLI's own lists before it reaches a command line. Since D134 what is picked is the
 * project's value in Forge's settings, kept in the platform's home rather than in the browser.
 */
import {
  Brain,
  CaretDown,
  CaretUp,
  Check,
  Lightning,
  Lock,
  MagnifyingGlass,
  PencilSimple,
  ShieldCheck,
  ShieldSlash,
  Sparkle,
  UsersThree,
  X,
} from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@craeftware/ui/dropdown-menu';
import { cn } from '@craeftware/ui/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@craeftware/ui/popover';
import { Switch } from '@craeftware/ui/switch';
import { api, errorKey, PlatformError } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { messages, type MessageKey } from '@/i18n/messages';
import { useJob } from '@/jobs';
import { Spinner } from '@craeftware/ui/loader';
import { toast } from '@craeftware/ui/toast';
import type { useMentions } from './Mentions';
import { ProviderIcon } from './ProviderIcons';
import { useForgeSettings, useSaveForgeSettings, type ForgeEffective, type Permission } from './forge-settings';

export type CliName = 'claude' | 'codex';
export type ModelChoice = {
  id: string;
  label: string;
  efforts: string[];
  defaultEffort: string | null;
  contextWindow?: number;
  fast?: boolean;
  alias?: string;
  /** Out, but for a newer Claude Code: the version it needs (D176). */
  needs?: string;
};
/** The model picked, by its id or by the alias it was saved under before (D175). */
export const modelIn = (models: ModelChoice[], id?: string) =>
  id ? models.find((m) => !m.needs && (m.id === id || m.alias === id)) : undefined;

/** A model's name in a reply's header: "claude-opus-5-5" is Opus 5.5, as in the menu (D175). */
export const modelName = (id: string) =>
  id.replace(
    /^claude-([a-z])([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?:-\d{8})?$/,
    (_, a: string, b: string, major: string, minor?: string) =>
      `${a.toUpperCase()}${b} ${major}${minor ? `.${minor}` : ''}`,
  );
export type Skill = { name: string; description: string };
/** Ultracode (D120): agents in parallel at the effort picked, independent of it. */
type Choice = { model?: string; effort?: string; speed?: 'fast'; ultracode?: boolean };

/**
 * A reasoning level's name (D119): the catalogue's when it has one, else the CLI's own word made
 * readable ("persistent" is "Persistent"), never a raw message key.
 */
export function effortName(t: (key: MessageKey) => string, effort: string) {
  const key = `ai_effort_${effort}`;
  if (key in messages) return t(key as MessageKey);
  const words = effort.replace(/[_-]+/g, ' ').trim();
  return words ? words[0]!.toUpperCase() + words.slice(1) : effort;
}

export const useModels = () =>
  useQuery({
    queryKey: ['ai-models'],
    queryFn: () => api<Record<CliName, ModelChoice[]>>('/api/ai/models'),
    staleTime: 5 * 60_000,
  });

export const useSkills = (projectId: string) =>
  useQuery({
    queryKey: ['ai-skills', projectId],
    queryFn: () => api<Record<CliName, Skill[]>>(`/api/projects/${projectId}/ai/skills`),
    staleTime: 60_000,
  });

/** One CLI's picks, as Forge's settings hold them (D134). */
const choiceOf = (e: ForgeEffective, cli: CliName): Choice => ({
  ...(e[`${cli}Model`] ? { model: e[`${cli}Model`] } : {}),
  ...(e[`${cli}Effort`] ? { effort: e[`${cli}Effort`] } : {}),
  ...(e[`${cli}Speed`] === 'fast' ? { speed: 'fast' as const } : {}),
  ...(e[`${cli}Ultracode`] ? { ultracode: true } : {}),
});

/**
 * The model, effort, speed and ultracode for each CLI in a project (D134): Forge's settings for it, and
 * what is picked becomes the project's own value (only what changed), kept for next time.
 */
export function useAtelierChoice(projectId: string) {
  const { effective } = useForgeSettings(projectId);
  const save = useSaveForgeSettings();
  const all: Record<CliName, Choice> = { claude: choiceOf(effective, 'claude'), codex: choiceOf(effective, 'codex') };
  const set = (cli: CliName, next: Choice) => {
    const was = all[cli];
    const values: Record<string, unknown> = {};
    if ((next.model ?? '') !== (was.model ?? '')) values[`${cli}Model`] = next.model ?? '';
    if ((next.effort ?? '') !== (was.effort ?? '')) values[`${cli}Effort`] = next.effort ?? '';
    if (!!next.speed !== !!was.speed) values[`${cli}Speed`] = next.speed === 'fast' ? 'fast' : 'standard';
    if (!!next.ultracode !== !!was.ultracode) values[`${cli}Ultracode`] = !!next.ultracode;
    if (Object.keys(values).length) void save(projectId, values);
  };
  return { all, set };
}

const pill =
  'flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring';

/**
 * The model and its effort in one menu, as Claude's desktop app shows them: "Opus · High".
 * "Default" leaves the choice to the CLI; the efforts are the model's own.
 */
export function ChoiceMenu({
  models,
  fallbackEfforts,
  value,
  onChange,
}: {
  models: ModelChoice[];
  fallbackEfforts: string[];
  value: { model?: string; effort?: string };
  onChange(next: { model?: string; effort?: string }): void;
}) {
  const { t } = useI18n();
  const current = modelIn(models, value.model);
  const efforts = current ? current.efforts : fallbackEfforts;
  const effortLabel = (e: string) => effortName(t, e);
  const label = [
    current?.label ?? t('ai_model_default'),
    value.effort && efforts.includes(value.effort) ? effortLabel(value.effort) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger>
        <button type="button" className={pill} title={t('ai_choose_model', { name: label })}>
          {value.effort === 'low' ? <Lightning className="size-4" /> : <Sparkle className="size-4" />}
          <span className="max-w-40 truncate">{label}</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>{t('ai_model_section')}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={current?.id ?? value.model ?? ''}
          onValueChange={(v: string) => {
            const next = models.find((m) => m.id === v);
            // an effort the new model does not have goes back to the default
            onChange({
              model: v || undefined,
              effort: next && value.effort && !next.efforts.includes(value.effort) ? undefined : value.effort,
            });
          }}
        >
          <DropdownMenuRadioItem value="">{t('ai_model_default')}</DropdownMenuRadioItem>
          {models
            .filter((m) => m.id !== 'default' && !m.needs)
            .map((m) => (
              <DropdownMenuRadioItem key={m.id} value={m.id}>
                {m.label}
              </DropdownMenuRadioItem>
            ))}
        </DropdownMenuRadioGroup>
        {efforts.length ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>
              <span className="flex items-center gap-1.5">
                <Brain className="size-3.5" />
                {t('ai_effort')}
              </span>
            </DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={value.effort ?? ''}
              onValueChange={(v: string) => onChange({ model: value.model, effort: v || undefined })}
            >
              <DropdownMenuRadioItem value="">{t('ai_effort_default')}</DropdownMenuRadioItem>
              {efforts.map((e) => (
                <DropdownMenuRadioItem key={e} value={e}>
                  {effortLabel(e)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The skill picked, as a chip above the message box. */
export function SkillChip({ name, onRemove }: { name: string; onRemove(): void }) {
  const { t } = useI18n();
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 font-mono text-xs">
      /{name}
      <button
        type="button"
        aria-label={t('ai_skill_remove', { name })}
        onClick={onRemove}
        className="-me-1 rounded-full p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <X className="size-3" />
      </button>
    </span>
  );
}

/**
 * The skills that match what follows a / at the start of the message, above the message box; the
 * arrow keys move, Enter or Tab picks, Escape closes.
 */
export function SkillMenu({
  menu,
  prefix = '/',
  label,
}: {
  menu: ReturnType<typeof useMentions>;
  prefix?: string;
  label?: string;
}) {
  const { t } = useI18n();
  if (!menu.open) return null;
  return (
    <div
      role="listbox"
      aria-label={label ?? t('ai_skills')}
      className="absolute inset-x-0 bottom-full z-30 mb-2 overflow-hidden rounded-xl border bg-popover p-1 shadow-lg"
    >
      {menu.matches.map((s, i) => (
        <button
          key={s.name}
          type="button"
          role="option"
          aria-selected={i === menu.active}
          onMouseDown={(e) => {
            e.preventDefault();
            menu.pick(s.name);
          }}
          className={cn(
            'grid w-full gap-0.5 rounded-lg px-3 py-2 text-start',
            i === menu.active ? 'bg-accent' : 'hover:bg-accent/60',
          )}
        >
          <span dir="ltr" className="max-w-full justify-self-start truncate font-mono text-sm">
            {prefix}
            {s.name}
          </span>
          {s.description ? <span className="line-clamp-1 text-xs text-muted-foreground">{s.description}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** What the AI may do by itself (D116), as the server takes it. */
export type { Permission };
export const PERMISSION_ICONS: Record<Permission, typeof Lock> = {
  read: Lock,
  edit: PencilSimple,
  auto: ShieldCheck,
  full: ShieldSlash,
};
/** The permission picked, the same for both AIs: the project's value in Forge's settings (D134). */
export function useAtelierPermission(projectId: string) {
  const { effective } = useForgeSettings(projectId);
  const save = useSaveForgeSettings();
  const set = useCallback((p: Permission) => void save(projectId, { permission: p }), [save, projectId]);
  return { permission: effective.permission, set };
}

/** Each provider's colour, the one its cursor and mentions use. */
const AGENT_COLOUR: Record<CliName, string> = { claude: '#c96442', codex: '#2f6fde' };

/**
 * The AI, its model, its reasoning, its speed and what it may do, in one window (D116). Providers the
 * platform found sit on a rail, each with its own colour; the models of the one shown are searchable
 * and take Ctrl+1 to Ctrl+9; the reasoning is the model's own; Standard or Fast for a model that has a
 * fast tier; the permissions open from the corner.
 */
export function AgentMenu({
  clis,
  cli,
  onCli,
  models,
  choices,
  permission,
  footer,
}: {
  clis: { name: CliName; label: string }[];
  cli: CliName;
  onCli(cli: CliName): void;
  models: Partial<Record<CliName, ModelChoice[]>>;
  choices: ReturnType<typeof useAtelierChoice>;
  /** Not in a chat, whose tools are closed; neither is ultracode, which starts helpers (D198). */
  permission?: ReturnType<typeof useAtelierPermission>;
  /** Under the reasoning: the usage and limits of the provider shown. */
  footer?: (cli: CliName) => React.ReactNode;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<CliName>(cli);
  const [query, setQuery] = useState('');
  const [permsOpen, setPermsOpen] = useState(false);
  const shownTab = open ? tab : cli;
  const modelOf = (name: CliName) => modelIn(models[name] ?? [], choices.all[name]?.model);
  const effortsOf = (name: CliName) => {
    const m = modelOf(name);
    return m
      ? m.efforts
      : name === 'claude'
        ? ['low', 'medium', 'high', 'xhigh', 'max']
        : ['low', 'medium', 'high', 'xhigh'];
  };
  const effortLabel = (e: string) => effortName(t, e);
  const choice = choices.all[cli] ?? {};
  const fastOn = (name: CliName) => choices.all[name]?.speed === 'fast' && !!modelOf(name)?.fast;
  const label = [
    modelOf(cli)?.label ?? t('ai_model_default'),
    choice.effort && effortsOf(cli).includes(choice.effort) ? effortLabel(choice.effort) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const tabChoice = choices.all[shownTab] ?? {};
  const tabModel = modelOf(shownTab);
  const asked = (m: ModelChoice) => m.label.toLowerCase().includes(query.trim().toLowerCase());
  const list = [
    { id: '', label: t('ai_model_default') } as ModelChoice,
    ...(models[shownTab] ?? []).filter((m) => m.id !== 'default' && !m.needs),
  ].filter(asked);
  // new models that need a newer Claude Code (D176): one click updates it, then picks the model
  const newer = (models[shownTab] ?? []).filter((m) => m.needs).filter(asked);
  const qc = useQueryClient();
  const [wanted, setWanted] = useState<ModelChoice | null>(null);
  const updating = useJob((e) => {
    const m = wanted;
    setWanted(null);
    if (e.type === 'failed') return void toast.error(t(errorKey(new PlatformError(0, e.error))));
    void qc.invalidateQueries({ queryKey: ['ai'] });
    void qc.refetchQueries({ queryKey: ['ai-models'] }).then(() => {
      const now = qc.getQueryData<Record<CliName, ModelChoice[]>>(['ai-models'])?.claude ?? [];
      const ready = m && modelIn(now, m.id);
      if (!ready) return void toast.error(t('error_ai_update_failed'));
      const effort = choices.all.claude?.effort;
      choices.set('claude', {
        ...choices.all.claude,
        model: ready.id,
        effort: effort && ready.efforts.includes(effort) ? effort : undefined,
      });
      if (cli !== 'claude') onCli('claude');
      toast.success(t('ai_model_ready', { name: ready.label }));
    });
  });
  const update = (m: ModelChoice) => {
    setWanted(m);
    void api<{ job: string }>('/api/ai/claude/update', { body: {} })
      .then((r) => updating.follow(r.job))
      .catch((e) => {
        setWanted(null);
        toast.error(t(errorKey(e)));
      });
  };
  const pickModel = (id: string) => {
    const next = (models[shownTab] ?? []).find((x) => x.id === id);
    const keep = tabChoice.effort;
    choices.set(shownTab, {
      ...tabChoice,
      model: id || undefined,
      effort: next && keep && !next.efforts.includes(keep) ? undefined : keep,
    });
    if (shownTab !== cli) onCli(shownTab);
  };
  const PermIcon = PERMISSION_ICONS[permission?.permission ?? 'edit'];
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        setPermsOpen(false);
        if (o) {
          setTab(cli);
          setQuery('');
          // a model that came out since is there at once
          void qc.invalidateQueries({ queryKey: ['ai-models'] });
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(pill, 'min-w-0 shrink text-foreground')}
          title={t('ai_choose_model', { name: label })}
        >
          <ProviderIcon cli={cli} className="size-4 shrink-0" aria-hidden />
          <span className="max-w-48 truncate">{label}</span>
          {fastOn(cli) ? (
            <Lightning weight="fill" aria-label={t('ai_speed_fast')} className="size-3.5 text-primary" />
          ) : null}
          {choice.ultracode && permission ? (
            <UsersThree weight="fill" aria-label={t('ai_ultracode')} className="size-3.5 text-primary" />
          ) : null}
          <CaretDown aria-hidden className="size-3 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="top"
        collisionPadding={8}
        className="w-[min(42rem,calc(100vw-2rem))] overflow-hidden p-0"
        onKeyDown={(e) => {
          // Ctrl+1 to Ctrl+9 pick the models in the order shown
          const n = Number(e.key);
          if (!(e.ctrlKey || e.metaKey) || !Number.isInteger(n) || n < 1 || n > 9 || !list[n - 1]) return;
          e.preventDefault();
          pickModel(list[n - 1]!.id);
        }}
      >
        <div className="relative grid grid-cols-[3.25rem_minmax(0,1fr)_minmax(0,15rem)]">
          <div
            role="tablist"
            aria-label={t('ai_provider')}
            aria-orientation="vertical"
            className="flex flex-col items-center gap-1 border-e py-2"
          >
            {clis.map((c) => {
              const on = shownTab === c.name;
              return (
                <button
                  key={c.name}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  aria-label={c.label}
                  title={c.label}
                  onClick={() => {
                    setTab(c.name);
                    setQuery('');
                  }}
                  className={cn(
                    'relative grid size-9 place-items-center rounded-lg transition-colors',
                    on ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                  )}
                >
                  {/* the provider's own colour marks the one shown */}
                  {on ? (
                    <span
                      aria-hidden
                      className="absolute -end-2 inset-y-2 w-0.5 rounded-full"
                      style={{ background: AGENT_COLOUR[c.name] }}
                    />
                  ) : null}
                  <ProviderIcon cli={c.name} className="size-[18px]" aria-hidden />
                  {c.name === cli ? (
                    <span
                      aria-hidden
                      className="absolute end-1 top-1 size-1.5 rounded-full bg-primary ring-2 ring-popover"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>
          <div className="flex min-w-0 flex-col border-e">
            <label className="flex h-11 items-center gap-2 border-b px-3">
              <MagnifyingGlass aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('ai_search_models')}
                aria-label={t('ai_search_models')}
                className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-foreground-subtle"
              />
            </label>
            <div role="radiogroup" aria-label={t('ai_model_section')} className="h-64 overflow-y-auto p-1.5">
              {newer.map((m) => (
                <div key={m.id} className="flex min-h-9 items-center gap-2.5 rounded-md py-1 ps-2.5 pe-1 text-sm">
                  <ProviderIcon cli={shownTab} aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  <span className="grid min-w-0 flex-1">
                    <span className="truncate">{m.label}</span>
                    <span className="text-xs text-pretty text-muted-foreground">
                      {t(wanted ? 'ai_model_updating' : 'ai_model_needs', { version: m.needs! })}
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={!!wanted}
                    aria-label={t('ai_model_update', { name: m.label })}
                    onClick={() => update(m)}
                    className="flex h-7 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors hover:bg-accent disabled:opacity-60"
                  >
                    {wanted?.id === m.id ? <Spinner size={12} /> : null}
                    {t('setup_update')}
                  </button>
                </div>
              ))}
              {list.length || newer.length ? (
                list.map((m, i) => {
                  const picked = shownTab === cli && (modelOf(cli)?.id ?? '') === m.id;
                  return (
                    <button
                      key={m.id || 'default'}
                      type="button"
                      role="radio"
                      aria-checked={picked}
                      onClick={() => pickModel(m.id)}
                      className={cn(
                        'flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-start text-sm transition-colors hover:bg-accent',
                        picked && 'text-foreground',
                      )}
                    >
                      <ProviderIcon cli={shownTab} aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 truncate">{m.label}</span>
                      {m.fast ? <Lightning aria-hidden className="size-3 shrink-0 text-foreground-subtle" /> : null}
                      {picked ? <Check aria-hidden weight="bold" className="size-3.5 shrink-0 text-primary" /> : null}
                      {i < 9 ? (
                        <kbd
                          aria-hidden
                          className="ms-auto rounded border bg-muted/60 px-1.5 py-0.5 font-mono text-[10.5px] text-muted-foreground"
                        >
                          Ctrl+{i + 1}
                        </kbd>
                      ) : null}
                    </button>
                  );
                })
              ) : (
                <p className="px-3 py-6 text-center text-sm text-muted-foreground">{t('ai_models_none')}</p>
              )}
            </div>
          </div>
          <div className="flex min-w-0 flex-col">
            <div className="flex h-11 items-center justify-between gap-2 border-b px-3">
              <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <Brain aria-hidden className="size-4" />
                {t('ai_reasoning')}
              </span>
              <span className="truncate font-mono text-[11px] text-foreground-subtle">
                {tabModel?.label ?? t('ai_model_default')}
              </span>
            </div>
            <div role="radiogroup" aria-label={t('ai_effort')} className="grid content-start gap-0.5 p-1.5">
              {['', ...effortsOf(shownTab)].map((e) => {
                const on = (tabChoice.effort ?? '') === e;
                return (
                  <button
                    key={e || 'default'}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => choices.set(shownTab, { ...tabChoice, effort: e || undefined })}
                    className="flex h-8 items-center justify-between rounded-md px-2.5 text-start text-sm transition-colors hover:bg-accent"
                  >
                    {e ? effortLabel(e) : t('ai_effort_auto')}
                    {on ? <Check aria-hidden weight="bold" className="size-3.5 text-primary" /> : null}
                  </button>
                );
              })}
            </div>
            {/* ultracode (D120): on top of the effort picked, never instead of it */}
            {permission ? (
              <div className="mx-1.5 flex items-start justify-between gap-3 border-t px-2.5 py-2.5">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-sm">
                    <UsersThree aria-hidden className="size-3.5 text-muted-foreground" />
                    {t('ai_ultracode')}
                  </p>
                  <p className="mt-0.5 text-xs text-pretty text-muted-foreground">
                    {t(shownTab === 'claude' ? 'ai_ultracode_desc_claude' : 'ai_ultracode_desc_codex')}
                  </p>
                </div>
                <Switch
                  checked={!!tabChoice.ultracode}
                  onCheckedChange={(on) => choices.set(shownTab, { ...tabChoice, ultracode: on || undefined })}
                  aria-label={t('ai_ultracode')}
                  className="mt-0.5 shrink-0"
                />
              </div>
            ) : null}
            {footer ? <div className="mt-auto border-t p-2.5">{footer(shownTab)}</div> : null}
          </div>
          {permsOpen && permission ? (
            <PermissionsCard
              value={permission.permission}
              onChange={(p) => {
                permission.set(p);
              }}
            />
          ) : null}
        </div>
        <div className="flex items-center justify-between gap-2 border-t p-2">
          <div role="radiogroup" aria-label={t('ai_speed')} className="flex rounded-lg bg-muted/60 p-0.5">
            {(['standard', 'fast'] as const).map((s) => {
              const on = s === 'fast' ? fastOn(shownTab) : !fastOn(shownTab);
              const can = s === 'standard' || !!tabModel?.fast;
              return (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  disabled={!can}
                  title={can ? undefined : t('ai_speed_fast_none')}
                  onClick={() => choices.set(shownTab, { ...tabChoice, speed: s === 'fast' ? 'fast' : undefined })}
                  className={cn(
                    'flex h-7 items-center gap-1 rounded-md px-2.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45',
                    on ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {s === 'fast' ? (
                    <Lightning
                      aria-hidden
                      weight={on ? 'fill' : 'regular'}
                      className={cn('size-3.5', on && 'text-primary')}
                    />
                  ) : null}
                  {t(s === 'fast' ? 'ai_speed_fast' : 'ai_speed_standard')}
                </button>
              );
            })}
          </div>
          {permission ? (
            <button
              type="button"
              aria-expanded={permsOpen}
              onClick={() => setPermsOpen((o) => !o)}
              className={cn(
                'flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors hover:bg-accent',
                permsOpen && 'bg-accent',
                permission.permission === 'full' && 'border-primary/40 text-primary',
              )}
            >
              <PermIcon aria-hidden className="size-3.5" />
              {t(`ai_perm_${permission.permission}` as MessageKey)}
              <CaretUp
                aria-hidden
                className={cn('size-3 text-muted-foreground transition-transform', !permsOpen && 'rotate-180')}
              />
            </button>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** The four permissions as one segmented row, the picked one described under it. */
function PermissionsCard({ value, onChange }: { value: Permission; onChange(p: Permission): void }) {
  const { t } = useI18n();
  return (
    <div className="absolute end-2 bottom-2 z-10 w-72 rounded-xl border bg-popover p-3 shadow-lg">
      <span className="text-xs text-muted-foreground">{t('ai_permissions')}</span>
      <div
        role="radiogroup"
        aria-label={t('ai_permissions')}
        className="mt-2 grid grid-cols-4 rounded-lg bg-muted/60 p-0.5"
      >
        {(Object.keys(PERMISSION_ICONS) as Permission[]).map((p) => {
          const Icon = PERMISSION_ICONS[p];
          const on = value === p;
          return (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={t(`ai_perm_${p}` as MessageKey)}
              title={t(`ai_perm_${p}` as MessageKey)}
              onClick={() => onChange(p)}
              className={cn(
                'grid h-7 place-items-center rounded-md transition-colors',
                on ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Icon className={cn('size-4', on && p === 'full' && 'text-primary')} />
            </button>
          );
        })}
      </div>
      <p className="mt-2.5 text-sm font-medium">{t(`ai_perm_${value}` as MessageKey)}</p>
      <p className="text-xs text-pretty text-muted-foreground">{t(`ai_perm_${value}_desc` as MessageKey)}</p>
    </div>
  );
}
