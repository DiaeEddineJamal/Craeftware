/*
 * The first launch (DECISIONS.md D114): welcome (language, theme), this computer's tools with a
 * one-click install on Windows, the optional AIs, the projects folder, then where to start. Shown
 * until it is finished once; Settings → General → Run setup again opens it later. A missing tool
 * never blocks: "Continue anyway" says what will not work until it is installed.
 */
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  Copy,
  FolderOpen,
  FolderPlus,
  GearSix,
  Plus,
  ShieldCheck,
  SquaresFour,
  WarningCircle,
} from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@frescokit/ui/button';
import { Input } from '@frescokit/ui/input';
import { Label } from '@frescokit/ui/label';
import { Spinner } from '@frescokit/ui/loader';
import { cn } from '@frescokit/ui/lib/utils';
import { RailToc } from '@frescokit/ui/rare/rail-toc';
import { DARK, LIGHT, ThemeSelector } from '@frescokit/ui/rare/theme-selector';
import { Segmented } from '@frescokit/ui/segmented';
import { useTheme } from '@frescokit/ui/theme/theme';
import { toast } from '@frescokit/ui/toast';
import { api, errorKey, PlatformError, useSession } from '@/api';
import { browseFolder } from '@/desktop';
import { useI18n } from '@/i18n/i18n';
import { UI_LOCALES, type MessageKey } from '@/i18n/messages';
import { JobLog, useJob } from '@/jobs';
import { Logo } from '@/Logo';
import { installHint, useSystemTools, type Tool } from '@/SettingsExtras';
import { SpeechModels, useSpeech } from '@/speech/SpeechModels';
import { SignInButton, type Cli } from '@/workspace/AiHelper';

/** A long folder, shortened in its middle: its first part and its last two folders stay (C:\…\onb\clients). */
export function shortPath(dir: string, max = 34) {
  if (dir.length <= max) return dir;
  const sep = dir.includes('\\') ? '\\' : '/';
  const parts = dir.split(/[\\/]/).filter(Boolean);
  const tail = parts.slice(-2).join(sep);
  const head = dir.startsWith(sep) ? sep + parts[0] : parts[0];
  return parts.length > 3 ? `${head}${sep}…${sep}${tail}` : `…${dir.slice(-max)}`;
}

const STEPS: MessageKey[] = [
  'setup_step_welcome',
  'setup_step_computer',
  'setup_step_ai',
  'setup_step_voice',
  'setup_step_folder',
  'setup_step_ready',
];

/** The mark, its terracotta passing from tile to tile: the splash's, for this rare moment. */
function AnimatedMark() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden className="fk-mark-anim size-14" fill="none">
      <rect data-tile="1" x="1" y="1" width="6.25" height="6.25" rx="1.5" />
      <rect data-tile="2" x="8.75" y="1" width="6.25" height="6.25" rx="1.5" />
      <rect data-tile="3" x="1" y="8.75" width="6.25" height="6.25" rx="1.5" />
      <rect data-tile="4" x="8.75" y="8.75" width="6.25" height="6.25" rx="1.5" />
    </svg>
  );
}

const useInstaller = () =>
  useQuery({
    queryKey: ['installer'],
    queryFn: () => api<{ winget: boolean }>('/api/system/installer'),
    staleTime: Infinity,
  });

function CopyCommand({ command }: { command: string }) {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-2 rounded-md bg-muted ps-3 pe-1 py-1">
      <code dir="ltr" className="min-w-0 flex-1 truncate font-mono text-xs">
        {command}
      </code>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t('copy_code')}
        onClick={() => void navigator.clipboard?.writeText(command).then(() => toast.success(t('copied')))}
      >
        <Copy />
      </Button>
    </div>
  );
}

/** One tool: found (its version), or missing / too old with Install (Windows) or the command to copy. */
function ToolRow({ tool, label, lead }: { tool: Tool; label: string; lead: string }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const session = useSession();
  const installer = useInstaller();
  const job = useJob((e) => {
    void qc.invalidateQueries({ queryKey: ['system'] });
    void qc.invalidateQueries({ queryKey: ['ai'] });
    if (e.type === 'done') toast.success(t('setup_installed', { tool: label }));
    else toast.error(t('setup_install_failed', { tool: label }));
  });
  const npmTool = tool.name === 'claude' || tool.name === 'codex';
  const canInstall = session.data?.platform === 'win32' && (npmTool || installer.data?.winget);
  // the command to copy only once it is known that there is no one-click install (no flash before)
  const known = session.data?.platform !== 'win32' || npmTool || installer.isFetched;
  const install = useMutation({
    mutationFn: () => api<{ job: string }>(`/api/system/install/${tool.name}`, { body: {} }),
    onSuccess: (r) => job.follow(r.job),
    onError: (e) => toast.error(t(errorKey(e))),
  });
  const busy = install.isPending || job.running;
  return (
    <li className="grid gap-2 px-4 py-3">
      <div className="flex items-center gap-3">
        <span aria-hidden className="grid size-5 shrink-0 place-items-center">
          {tool.ok ? (
            <Check className="size-4 text-success" weight="bold" />
          ) : busy ? (
            <Spinner size={14} />
          ) : (
            <WarningCircle
              className={cn('size-4', tool.need === 'required' ? 'text-destructive' : 'text-foreground-subtle')}
            />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{label}</p>
          <p className="text-xs text-muted-foreground">{lead}</p>
        </div>
        {tool.ok ? (
          <span className="font-mono text-xs text-muted-foreground" dir="ltr">
            {tool.version}
          </span>
        ) : canInstall ? (
          <span className="flex items-center gap-3">
            <span className="hidden text-xs text-muted-foreground sm:inline">
              {tool.version ? t('setup_too_old', { version: tool.version }) : t('setup_missing')}
            </span>
            <Button
              size="sm"
              variant={tool.need === 'required' ? 'default' : 'outline'}
              disabled={busy}
              onClick={() => install.mutate()}
            >
              {busy ? t('setup_installing') : tool.version ? t('setup_update') : t('setup_install')}
            </Button>
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">
            {tool.version ? t('setup_too_old', { version: tool.version }) : t('setup_missing')}
          </span>
        )}
      </div>
      {!tool.ok && !canInstall && known ? <CopyCommand command={installHint(tool.name)} /> : null}
      {job.lines.length ? <JobLog lines={job.lines} /> : null}
    </li>
  );
}

function Step({ title, lead, art, children }: { title: string; lead: string; art?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-8">
      <div className="grid gap-3">
        {art}
        <h1
          id="setup-step-title"
          className="text-2xl font-medium tracking-tight text-balance md:text-[1.75rem] md:leading-9"
        >
          {title}
        </h1>
        <p className="max-w-xl text-pretty text-muted-foreground">{lead}</p>
      </div>
      {children}
    </div>
  );
}

/** A quiet fact under the welcome: what the setup is like. */
function Fact({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <li className="flex items-start gap-2.5 text-sm text-muted-foreground">
      <span aria-hidden className="mt-0.5 text-foreground-subtle [&>svg]:size-4">
        {icon}
      </span>
      {text}
    </li>
  );
}

export function Onboarding() {
  const { t, locale, setLocale } = useI18n();
  const { mode, setMode } = useTheme();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const session = useSession();
  const [step, setStep] = useState(1);
  const tools = useSystemTools(true);
  const speech = useSpeech();
  const clis = useQuery({ queryKey: ['ai'], queryFn: () => api<Cli[]>('/api/ai?refresh=1'), staleTime: 60_000 });
  const [folder, setFolder] = useState<string | null>(null);
  const dir = folder ?? session.data?.projectsDir ?? '';
  const [typing, setTyping] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const browse = () => {
    setBrowsing(true);
    browseFolder(t('setup_folder_title'), dir)
      .then((f) => f && setFolder(f))
      .catch((e) => {
        // no picker on this system: the folder is typed instead
        if (e instanceof PlatformError && e.code === 'picker_unsupported') setTyping(true);
        else toast.error(t(errorKey(e)));
      })
      .finally(() => setBrowsing(false));
  };

  const byName = (name: string) => tools.data?.find((x) => x.name === name);
  // npm comes with Node.js: its own line only once Node.js is there
  const computer = ['node', ...(byName('node')?.ok ? ['npm'] : []), 'git', 'java']
    .map(byName)
    .filter((x): x is Tool => !!x);
  const missingRequired = computer.filter((x) => x.need === 'required' && !x.ok);

  const saveFolder = useMutation({
    mutationFn: () => api('/api/settings', { method: 'PUT', body: { projectsDir: dir } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['session'] });
      setStep(6);
    },
  });
  const finish = useMutation({
    mutationFn: () => api('/api/setup', { body: {} }),
    onError: (e) => toast.error(t(errorKey(e))),
  });
  // finished once: the session says so, then where the person chose to start
  const go = (to: string, state?: unknown) =>
    finish.mutate(undefined, {
      onSuccess: async () => {
        await qc.invalidateQueries({ queryKey: ['session'] });
        navigate(to, { replace: true, state });
      },
    });

  const next = () => (step === 5 ? saveFolder.mutate() : setStep(step + 1));

  // each step's answer under its name in the rail, once known
  const signedIn = (clis.data ?? []).filter((c) => c.signedIn).map((c) => c.label);
  const hints: ReactNode[] = [
    UI_LOCALES.find((l) => l.code === locale)?.label,
    tools.isPending
      ? null
      : missingRequired.length
        ? t('setup_hint_missing', { n: missingRequired.length })
        : t('setup_hint_ready'),
    signedIn.length ? signedIn.join(', ') : t('setup_hint_optional'),
    speech.data?.models.find((m) => m.id === (speech.data.fetching?.id ?? speech.data.model))?.name ??
      t('setup_hint_optional'),
    <span key="dir" dir="ltr" title={dir}>
      {shortPath(dir)}
    </span>,
    null,
  ];

  return (
    <div className="grid min-h-svh bg-background md:grid-cols-[minmax(17rem,21rem)_minmax(0,1fr)]">
      {/* the steps: Rare UI's rail, its plane on the current step, each step's answer under its name */}
      <aside className="flex flex-col gap-10 border-b px-6 py-8 md:sticky md:top-0 md:h-svh md:border-e md:border-b-0 md:px-8 md:py-10">
        <p className="flex items-center gap-2 text-sm font-medium">
          <Logo className="size-4" />
          FrescoKit
        </p>
        <RailToc
          title={t('setup_title')}
          active={step - 1}
          onSelect={(i) => setStep(i + 1)}
          items={STEPS.map((key, i) => ({ id: key, label: t(key), hint: i + 1 < step ? hints[i] : undefined }))}
        />
        <div className="mt-auto hidden gap-1 text-xs text-foreground-subtle md:grid">
          <span className="font-mono">{t('step_of', { n: step, total: STEPS.length })}</span>
          <span className="font-mono" dir="ltr">
            FrescoKit {session.data?.frescokit}
          </span>
        </div>
      </aside>

      <main className="flex min-w-0 flex-col px-6 py-10 md:px-16 md:py-14 lg:px-24" aria-labelledby="setup-step-title">
        <div className="flex flex-1 items-center">
          <div className="mx-auto w-full max-w-2xl">
            {step === 1 ? (
              <Step title={t('setup_welcome_title')} lead={t('setup_welcome_lead')} art={<AnimatedMark />}>
                <div className="grid gap-6">
                  <div className="grid gap-2">
                    <Label>{t('language')}</Label>
                    <Segmented
                      className="w-fit"
                      label={t('language')}
                      value={locale}
                      onChange={(v) => setLocale(v)}
                      options={UI_LOCALES.map((l) => ({ value: l.code, label: l.label, lang: l.code }))}
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label>{t('theme')}</Label>
                    <ThemeSelector
                      label={t('theme')}
                      value={mode}
                      onChange={(v) => setMode(v as typeof mode)}
                      themes={[
                        { value: 'light', label: t('theme_light'), colors: LIGHT },
                        { value: 'dark', label: t('theme_dark'), colors: DARK },
                        { value: 'system', label: t('theme_system'), colors: [LIGHT, DARK] },
                      ]}
                    />
                  </div>
                  <ul className="grid gap-2.5 border-t pt-6 sm:grid-cols-3 sm:gap-4">
                    <Fact icon={<Clock />} text={t('setup_fact_time')} />
                    <Fact icon={<ShieldCheck />} text={t('setup_fact_consent')} />
                    <Fact icon={<GearSix />} text={t('setup_fact_later')} />
                  </ul>
                </div>
              </Step>
            ) : step === 2 ? (
              <Step title={t('setup_computer_title')} lead={t('setup_computer_lead')}>
                {tools.isPending ? (
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Spinner size={14} />
                    {t('setup_checking')}
                  </p>
                ) : (
                  <ul className="divide-y rounded-lg border">
                    {computer.map((tool) => (
                      <ToolRow
                        key={tool.name}
                        tool={tool}
                        label={t(`sys_${tool.name}` as MessageKey)}
                        lead={t(`sys_need_${tool.need}` as MessageKey)}
                      />
                    ))}
                  </ul>
                )}
                {session.data?.platform === 'win32' && computer.some((x) => !x.ok) ? (
                  <p className="text-xs text-muted-foreground">{t('setup_install_note')}</p>
                ) : null}
                {missingRequired.length ? (
                  <p
                    role="status"
                    className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm"
                  >
                    {t('setup_missing_warning')}
                  </p>
                ) : null}
              </Step>
            ) : step === 3 ? (
              <Step title={t('setup_ai_title')} lead={t('setup_ai_lead')}>
                <ul className="divide-y rounded-lg border">
                  {(['claude', 'codex'] as const).map((name) => {
                    const tool = byName(name);
                    const cli = clis.data?.find((c) => c.name === name);
                    if (cli)
                      return (
                        <li key={name} className="flex items-center gap-3 px-4 py-3">
                          <span aria-hidden className="grid size-5 place-items-center">
                            {cli.signedIn ? (
                              <Check className="size-4 text-success" weight="bold" />
                            ) : (
                              <WarningCircle className="size-4 text-foreground-subtle" />
                            )}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium">{cli.label}</p>
                            <p className="text-xs text-muted-foreground">
                              {cli.signedIn ? t('ai_ready') : t('ai_sign_in_lead')}
                            </p>
                          </div>
                          {cli.signedIn ? null : <SignInButton cli={cli} />}
                        </li>
                      );
                    return tool ? (
                      <ToolRow key={name} tool={tool} label={t(`sys_${name}`)} lead={t('sys_need_optional')} />
                    ) : null;
                  })}
                </ul>
              </Step>
            ) : step === 4 ? (
              // dictation (D193): a model goes on coming while the person goes on
              <Step title={t('speech_title')} lead={t('setup_voice_lead')}>
                <div className="grid gap-3">
                  <SpeechModels />
                </div>
              </Step>
            ) : step === 5 ? (
              <Step title={t('setup_folder_title')} lead={t('setup_folder_lead')}>
                {/* chosen with the system's folder picker; typed only where there is none (D114) */}
                <div className="grid gap-2">
                  <Label htmlFor="setup-folder">{t('folder')}</Label>
                  {typing ? (
                    <Input
                      id="setup-folder"
                      dir="ltr"
                      value={dir}
                      onChange={(e) => setFolder(e.target.value)}
                      error={saveFolder.error ? t(errorKey(saveFolder.error)) : undefined}
                    />
                  ) : (
                    <div className="flex min-w-0 items-center gap-3 rounded-lg border px-3 py-2.5">
                      <FolderOpen aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                      <output
                        id="setup-folder"
                        dir="ltr"
                        title={dir}
                        className="min-w-0 flex-1 truncate font-mono text-sm"
                      >
                        {shortPath(dir, 56)}
                      </output>
                      <Button type="button" size="sm" variant="outline" disabled={browsing} onClick={browse}>
                        {browsing ? <Spinner size={14} className="text-current" /> : null}
                        {t('browse')}
                      </Button>
                    </div>
                  )}
                  {saveFolder.error && !typing ? (
                    <p className="text-sm text-destructive">{t(errorKey(saveFolder.error))}</p>
                  ) : null}
                </div>
              </Step>
            ) : (
              <Step title={t('setup_ready_title')} lead={t('setup_ready_lead')}>
                <div className="grid gap-3 sm:grid-cols-3">
                  {(
                    [
                      ['/new', Plus, 'setup_start_new', 'setup_start_new_lead', undefined],
                      ['/', FolderPlus, 'setup_start_add', 'setup_start_add_lead', { add: true }],
                      ['/', SquaresFour, 'setup_start_dashboard', 'setup_start_dashboard_lead', undefined],
                    ] as const
                  ).map(([to, Icon, title, lead, state], i) => (
                    <button
                      key={title}
                      type="button"
                      disabled={finish.isPending}
                      onClick={() => go(to, state)}
                      className={cn(
                        'grid gap-2 rounded-lg border p-4 text-start transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60',
                        i === 0 && 'border-primary/40',
                      )}
                    >
                      <Icon aria-hidden className={cn('size-5', i === 0 ? 'text-primary' : 'text-muted-foreground')} />
                      <span className="text-sm font-medium">{t(title)}</span>
                      <span className="text-xs text-muted-foreground">{t(lead)}</span>
                    </button>
                  ))}
                </div>
              </Step>
            )}
          </div>
        </div>
        {step < 6 ? (
          <footer className="mx-auto mt-10 flex w-full max-w-2xl items-center justify-between gap-2 border-t pt-5">
            {step > 1 ? (
              <Button variant="ghost" size="sm" onClick={() => setStep(step - 1)}>
                <ArrowLeft className="rtl:-scale-x-100" />
                {t('back')}
              </Button>
            ) : (
              <span />
            )}
            <Button size="sm" disabled={saveFolder.isPending || (step === 5 && !dir.trim())} onClick={next}>
              {step === 2 && missingRequired.length
                ? t('setup_continue_anyway')
                : step === 4 && speech.data && !speech.data.model && !speech.data.fetching
                  ? t('setup_skip')
                  : t('next')}
              <ArrowRight className="rtl:-scale-x-100" />
            </Button>
          </footer>
        ) : null}
      </main>
    </div>
  );
}
