/*
 * Settings → Updates and Settings → This computer (DECISIONS.md D111). In the desktop app, Updates
 * checks the GitHub releases, installs a newer version and restarts on it, and can look at every launch;
 * in a browser it says how Cræftware updates there. This computer lists the tools Cræftware uses, found
 * or not, with how to install what is missing.
 */
import { ArrowsClockwise, Check, Copy, DownloadSimple, WarningCircle } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Button } from '@craeftware/ui/button';
import { Spinner } from '@craeftware/ui/loader';
import { SettingsGroup, SettingsRow } from '@craeftware/ui/settings-dialog';
import { Switch } from '@craeftware/ui/switch';
import { toast } from '@craeftware/ui/toast';
import { cn } from '@craeftware/ui/lib/utils';
import { api, errorKey, useSession } from '@/api';
import { mayStop } from '@/Closing';
import {
  appVersion,
  autoUpdateCheck,
  checkUpdate,
  inDesktop,
  relaunch,
  setAutoUpdateCheck,
  type UpdateInfo,
} from '@/desktop';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { JobLog, useJob } from '@/jobs';

type Found = Awaited<ReturnType<typeof checkUpdate>>;
type State =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'latest'; at: Date }
  | { kind: 'available'; update: NonNullable<Found> }
  | { kind: 'installing'; update: UpdateInfo; progress: number }
  | { kind: 'error'; message: string };

/** Where the app's installers are published (desktop/README.md). */
const RELEASES = 'https://github.com/DiaeEddineJamal/Craeftware/releases';
const offline = (message: string) => /error sending request|network|dns|timed? ?out|connection/i.test(message);

/** The update goes on with Settings closed, so where it stands is kept outside the page (D202). */
let updating: State = { kind: 'idle' };
const followers = new Set<() => void>();
const following = (f: () => void) => {
  followers.add(f);
  return () => void followers.delete(f);
};
const setState = (to: State) => {
  updating = to;
  followers.forEach((f) => f());
};
/** An update that could not be installed, for the app that starts again to say. */
const FAILED_KEY = 'fk-platform-update-failed';

async function install(update: NonNullable<Found>) {
  setState({ kind: 'installing', update, progress: 0 });
  let stopped = false;
  try {
    await update.download((progress) => setState({ kind: 'installing', update, progress }));
    // asked once it is here: an AI may have started meanwhile (D202)
    if (!(await mayStop('update'))) return setState({ kind: 'available', update });
    // the installer ends the app at once, and replaces the server's own program: everything stops first
    stopped = true;
    await api('/api/quit', { body: {} });
    await new Promise((r) => setTimeout(r, 1500));
    await update.install();
    await relaunch();
  } catch (e) {
    if (!stopped) return setState({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
    // without its server the window can do nothing: the app starts again as it was, and says so
    localStorage.setItem(FAILED_KEY, update.version);
    await relaunch();
  }
}

/** The desktop app's own version; in a browser there is none. */
const useAppVersion = () => useQuery({ queryKey: ['app-version'], queryFn: appVersion, staleTime: Infinity }).data;

/** Beside Settings in the sidebar: the app's version, else the core's, which says so. */
export function VersionBadge() {
  const { t } = useI18n();
  const session = useSession();
  const app = useAppVersion();
  return <bdi>{app ?? t('core_version', { version: session.data?.craeftware ?? '' })}</bdi>;
}

/** The app's version, and that of the core its client projects are made with: two numbers, never one for the other. */
export function Versions() {
  const { t } = useI18n();
  const session = useSession();
  const app = useAppVersion();
  return (
    <span className="grid justify-items-end text-xs text-muted-foreground tabular-nums">
      {app ? (
        <bdi>
          {t('app_name')} {app}
        </bdi>
      ) : null}
      <span>{t('core_version', { version: session.data?.craeftware ?? '' })}</span>
    </span>
  );
}

export function UpdatesSettings() {
  const { t, locale } = useI18n();
  const desktop = inDesktop();
  const state = useSyncExternalStore(following, () => updating);
  const [auto, setAuto] = useState(autoUpdateCheck);

  const check = async () => {
    setState({ kind: 'checking' });
    try {
      const update = await checkUpdate();
      setState(update ? { kind: 'available', update } : { kind: 'latest', at: new Date() });
    } catch (e) {
      setState({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  };
  return (
    <SettingsGroup>
      <SettingsRow label={t('about_version')}>
        <Versions />
      </SettingsRow>
      {desktop ? (
        <>
          <SettingsRow
            label={t('upd_check')}
            description={
              state.kind === 'latest'
                ? t('upd_latest', {
                    time: new Intl.DateTimeFormat(locale, { timeStyle: 'short' }).format(state.at),
                  })
                : state.kind === 'error'
                  ? t('upd_error')
                  : t('upd_check_lead')
            }
          >
            <Button
              variant="outline"
              size="sm"
              onClick={() => void check()}
              disabled={state.kind === 'checking' || state.kind === 'installing'}
            >
              {state.kind === 'checking' ? <Spinner size={14} className="text-current" /> : <ArrowsClockwise />}
              {t('upd_check_now')}
            </Button>
          </SettingsRow>
          {state.kind === 'available' || state.kind === 'installing' ? (
            <SettingsRow
              label={t('upd_available', { version: state.update.version })}
              description={state.update.notes || t('upd_available_lead')}
              stacked
            >
              {state.kind === 'installing' ? (
                <div className="grid gap-1.5" role="status" aria-live="polite">
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary transition-[width] duration-200"
                      style={{ width: `${Math.round(state.progress * 100)}%` }}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t('upd_installing', { n: Math.round(state.progress * 100) })}
                  </p>
                </div>
              ) : (
                <div>
                  <Button size="sm" onClick={() => void install(state.update)}>
                    {t('upd_install')}
                  </Button>
                </div>
              )}
            </SettingsRow>
          ) : null}
          {state.kind === 'error' ? (
            <p className="px-4 pb-3 text-xs text-muted-foreground">
              {/* the updater's own messages are technical: say what it means and what to do */}
              {offline(state.message) ? (
                t('upd_offline')
              ) : (
                <>
                  {t('upd_unavailable')} {/* the app opens links to other sites in the browser */}
                  <a href={RELEASES} className="text-primary-ink underline-offset-4 hover:underline">
                    {t('upd_open_releases')}
                  </a>
                </>
              )}
            </p>
          ) : null}
          <SettingsRow label={t('upd_auto')} description={t('upd_auto_lead')}>
            <Switch
              checked={auto}
              aria-label={t('upd_auto')}
              onCheckedChange={(v) => {
                setAuto(v);
                setAutoUpdateCheck(v);
              }}
            />
          </SettingsRow>
        </>
      ) : (
        <SettingsRow label={t('upd_browser')} description={t('upd_browser_lead')} stacked>
          <code dir="ltr" className="block rounded-md bg-muted px-3 py-2 font-mono text-xs">
            git pull && npm install && npm run build
          </code>
        </SettingsRow>
      )}
    </SettingsGroup>
  );
}

/** In the desktop app, once at launch: says when a newer version is out (Settings → Updates installs it). */
export function LaunchUpdateCheck({ onOpen }: { onOpen(): void }) {
  const { t } = useI18n();
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !inDesktop()) return;
    done.current = true;
    if (localStorage.getItem(FAILED_KEY)) {
      localStorage.removeItem(FAILED_KEY);
      toast.error(t('upd_failed'));
      return;
    }
    if (!autoUpdateCheck()) return;
    checkUpdate()
      .then((u) => {
        if (u)
          toast(t('upd_toast', { version: u.version }), { action: { label: t('upd_toast_open'), onClick: onOpen } });
      })
      .catch(() => {
        // offline, or no release yet: nothing to say at launch
      });
  }, [t, onOpen]);
  return null;
}

export type Tool = { name: string; version: string | null; need: 'required' | 'spring' | 'optional'; ok: boolean };

const os = (): 'windows' | 'mac' | 'linux' =>
  /Windows/i.test(navigator.userAgent) ? 'windows' : /Mac/i.test(navigator.userAgent) ? 'mac' : 'linux';

/** The command that installs a tool on this system, to copy. */
export const installHint = (name: string) => INSTALL[name]?.[os()] ?? '';

const INSTALL: Record<string, Record<'windows' | 'mac' | 'linux', string>> = {
  node: {
    windows: 'winget install OpenJS.NodeJS.LTS',
    mac: 'brew install node',
    linux: 'curl -fsSL https://fnm.vercel.app/install | bash && fnm install --lts',
  },
  npm: { windows: 'winget install OpenJS.NodeJS.LTS', mac: 'brew install node', linux: 'fnm install --lts' },
  git: { windows: 'winget install Git.Git', mac: 'brew install git', linux: 'sudo apt install git' },
  java: {
    windows: 'winget install EclipseAdoptium.Temurin.25.JDK',
    mac: 'brew install --cask temurin@25',
    linux: 'sudo apt install openjdk-25-jdk',
  },
  claude: {
    windows: 'npm install -g @anthropic-ai/claude-code',
    mac: 'npm install -g @anthropic-ai/claude-code',
    linux: 'npm install -g @anthropic-ai/claude-code',
  },
  codex: {
    windows: 'npm install -g @openai/codex',
    mac: 'npm install -g @openai/codex',
    linux: 'npm install -g @openai/codex',
  },
};

/**
 * A missing or old tool's command, with Copy and, where the platform can run it, Install (D116): the
 * server runs only its own fixed command for the tool, never this text.
 */
function ToolFix({ tool, command }: { tool: Tool; command: string }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const session = useSession();
  const installer = useQuery({
    queryKey: ['installer'],
    queryFn: () => api<{ winget: boolean }>('/api/system/installer'),
    staleTime: Infinity,
  });
  const label = t(`sys_${tool.name}` as MessageKey);
  const job = useJob((e) => {
    void qc.invalidateQueries({ queryKey: ['system'] });
    void qc.invalidateQueries({ queryKey: ['ai'] });
    if (e.type === 'done') toast.success(t('setup_installed', { tool: label }));
    else toast.error(t('setup_install_failed', { tool: label }));
  });
  const npmTool = tool.name === 'claude' || tool.name === 'codex';
  const canInstall = npmTool || (session.data?.platform === 'win32' && !!installer.data?.winget);
  const install = useMutation({
    mutationFn: () => api<{ job: string }>(`/api/system/install/${tool.name}`, { body: {} }),
    onSuccess: (r) => job.follow(r.job),
    onError: (e) => toast.error(t(errorKey(e))),
  });
  const busy = install.isPending || job.running;
  return (
    <div className="grid gap-2">
      <div className="flex items-center gap-1 rounded-md bg-muted py-1 ps-3 pe-1">
        <code dir="ltr" className="min-w-0 flex-1 truncate font-mono text-xs" title={command}>
          {command}
        </code>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t('copy_code')}
          title={t('copy_code')}
          onClick={() => void navigator.clipboard?.writeText(command).then(() => toast.success(t('copied')))}
        >
          <Copy />
        </Button>
        {canInstall ? (
          <Button size="sm" disabled={busy} onClick={() => install.mutate()}>
            {busy ? <Spinner size={14} className="text-current" /> : <DownloadSimple />}
            {busy ? t('setup_installing') : tool.version ? t('setup_update') : t('setup_install')}
          </Button>
        ) : null}
      </div>
      {job.lines.length ? <JobLog lines={job.lines} /> : null}
    </div>
  );
}

export const useSystemTools = (refresh = false) =>
  useQuery({
    queryKey: ['system', refresh],
    queryFn: () => api<Tool[]>(`/api/system${refresh ? '?refresh=1' : ''}`),
    staleTime: 30_000,
  });

export function SystemSettings() {
  const { t } = useI18n();
  const [fresh, setFresh] = useState(false);
  const tools = useSystemTools(fresh);
  const where = os();
  return (
    <SettingsGroup>
      {(tools.data ?? []).map((tool) => (
        <SettingsRow
          key={tool.name}
          label={
            <span className="flex items-center gap-2">
              {tool.ok ? (
                <Check
                  aria-hidden
                  className="size-3.5 text-[color-mix(in_oklab,var(--success)_60%,black)] dark:text-success"
                />
              ) : (
                <WarningCircle
                  aria-hidden
                  className={cn('size-3.5', tool.need === 'required' ? 'text-destructive' : 'text-foreground-subtle')}
                />
              )}
              {t(`sys_${tool.name}` as MessageKey)}
            </span>
          }
          description={t(`sys_need_${tool.need}` as MessageKey)}
          stacked={!tool.ok}
        >
          {tool.ok ? (
            <span className="font-mono text-xs text-muted-foreground" dir="ltr">
              {tool.version}
            </span>
          ) : (
            <div className="grid gap-1.5">
              <p className="text-xs text-muted-foreground">
                {tool.version ? t('sys_too_old', { version: tool.version }) : t('sys_missing')}
              </p>
              <ToolFix tool={tool} command={INSTALL[tool.name]?.[where] ?? ''} />
            </div>
          )}
        </SettingsRow>
      ))}
      <div className="flex justify-end px-4 py-3">
        <Button
          variant="outline"
          size="sm"
          disabled={tools.isFetching}
          onClick={() => {
            setFresh(true);
            void tools.refetch();
          }}
        >
          {tools.isFetching ? <Spinner size={14} className="text-current" /> : <ArrowsClockwise />}
          {t('sys_check_again')}
        </Button>
      </div>
    </SettingsGroup>
  );
}
