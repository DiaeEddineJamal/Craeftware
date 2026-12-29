/*
 * The AI's version, tried before Apply (DECISIONS.md D151): the button that starts it, in the review and
 * under the conversation, what it says when it cannot be started safely, and its strip in Sinopis's
 * browser, with how to sign in, Update and Stop.
 */
import { ArrowClockwise, Check, Copy, Key, Play, Stop } from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Button } from '@craeftware/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@craeftware/ui/dialog';
import { useCopy } from '@craeftware/ui/lib/hooks/use-copy';
import { Spinner } from '@craeftware/ui/loader';
import { Popover, PopoverContent, PopoverTrigger } from '@craeftware/ui/popover';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey, PlatformError } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { CHATS } from './chats';
import type { MessageKey } from '@/i18n/messages';
import { devOf, useForgeSettings } from './forge-settings';

export type VersionStatus = {
  state: 'stopped' | 'starting' | 'running' | 'failed';
  step?: 'database' | 'install' | 'build' | 'start';
  port: number | null;
  path: string;
  scratch: boolean;
  error: string | null;
  log: string[];
  admin: { email: string; password: string } | null;
  mails: { at: string; code: string | null }[];
};
/** Why it was not started: the ones a click can settle, and the ones it cannot. */
const REFUSALS = ['version_hosted', 'version_db_busy', 'version_confirm', 'version_no_dev'] as const;
type Refusal = (typeof REFUSALS)[number];

const at = (projectId: string, cid: string) => `/api/projects/${projectId}/conversations/${cid}/version`;

/** The conversation's running version, followed while it starts. */
export function useVersion(projectId: string, cid?: string) {
  const qc = useQueryClient();
  const { t } = useI18n();
  const key = ['version', projectId, cid];
  const status = useQuery({
    queryKey: key,
    queryFn: () => api<VersionStatus>(at(projectId, cid!)),
    enabled: !!cid && projectId !== CHATS,
    refetchInterval: (q) => {
      const s = q.state.data?.state;
      return s === 'starting' ? 1000 : s === 'running' ? 4000 : false;
    },
  });
  return {
    status: status.data,
    /** Starts it; throws when it is refused. */
    start: async (body: { stopRun?: boolean; confirm?: boolean } = {}) => {
      qc.setQueryData(key, await api<VersionStatus>(at(projectId, cid!), { body }));
      void qc.invalidateQueries({ queryKey: ['run', projectId] });
    },
    stop: async () => {
      // at once: the platform waits for its database to be done before it answers
      await qc.cancelQueries({ queryKey: key });
      qc.setQueryData<VersionStatus>(
        key,
        (s) => s && { ...s, state: 'stopped', port: null, step: undefined, admin: null },
      );
      try {
        await api(at(projectId, cid!), { method: 'DELETE' });
      } catch (e) {
        toast.error(t(errorKey(e)));
      }
      await qc.invalidateQueries({ queryKey: key });
    },
  };
}

/** Starts the version, asking first when something must be settled; what a refusal means, in plain words. */
export function useTryVersion(projectId: string, cid: string | undefined, onOpen: () => void) {
  const { t } = useI18n();
  const version = useVersion(projectId, cid);
  const forge = useForgeSettings(projectId);
  const dev = devOf(forge.effective);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const start = async (body: { stopRun?: boolean; confirm?: boolean } = {}) => {
    setRefusal(null);
    try {
      await version.start(body);
      onOpen();
    } catch (e) {
      const code = e instanceof PlatformError ? e.code : '';
      if ((REFUSALS as readonly string[]).includes(code)) setRefusal(code as Refusal);
      else toast.error(t(errorKey(e)));
    }
  };
  const act =
    refusal === 'version_db_busy' ? { stopRun: true } : refusal === 'version_confirm' ? { confirm: true } : null;
  const dialog = (
    <AlertDialog open={!!refusal} onOpenChange={(o) => !o && setRefusal(null)}>
      {refusal ? (
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t(`${refusal}_title` as MessageKey)}</AlertDialogTitle>
            <AlertDialogDescription>{t(`${refusal}_lead` as MessageKey)}</AlertDialogDescription>
          </AlertDialogHeader>
          {refusal === 'version_confirm' && dev ? (
            <p dir="ltr" className="rounded-lg border bg-muted/40 p-2 text-start font-mono text-xs break-all">
              {dev.command}
            </p>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel>{t(act ? 'cancel' : 'close_dialog')}</AlertDialogCancel>
            {act ? (
              <AlertDialogAction onClick={() => void start(act)}>{t(`${refusal}_do` as MessageKey)}</AlertDialogAction>
            ) : null}
          </AlertDialogFooter>
        </AlertDialogContent>
      ) : null}
    </AlertDialog>
  );
  return { ...version, start, dialog };
}
export type TryVersion = ReturnType<typeof useTryVersion>;

/** "Try this version": starts it, or shows the one that runs. */
export function VersionButton({ version, onOpen, size }: { version: TryVersion; onOpen(): void; size?: 'sm' }) {
  const { t } = useI18n();
  const [asked, setAsked] = useState(false);
  const state = version.status?.state;
  const busy = asked || state === 'starting';
  if (state === 'starting' && !asked)
    return (
      <Button variant="outline" size={size} onClick={() => void version.stop()}>
        <Spinner size={14} />
        {t('version_stop')}
      </Button>
    );
  return (
    <Button
      variant="outline"
      size={size}
      disabled={busy}
      onClick={() => {
        if (state === 'running') return onOpen();
        setAsked(true);
        void version.start().finally(() => setAsked(false));
      }}
    >
      {busy ? <Spinner size={14} /> : <Play aria-hidden />}
      {t(state === 'running' ? 'version_show' : busy ? 'version_starting' : 'version_try')}
    </Button>
  );
}

function CopyLine({ label, value }: { label: string; value: string }) {
  const { t } = useI18n();
  const { copied, copy } = useCopy({ text: value });
  return (
    <div className="flex items-center gap-2">
      <span className="min-w-0 flex-1">
        <span className="block text-xs text-muted-foreground">{label}</span>
        <bdi className="block truncate font-mono text-xs">{value}</bdi>
      </span>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={copied ? t('copied') : t('copy_value', { label })}
        onClick={() => void copy()}
      >
        {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
      </Button>
    </div>
  );
}

/** Over the page in Sinopis's browser: that this is the AI's version, and what it runs on. */
export function VersionStrip({
  status,
  onUpdate,
  onStop,
}: {
  status: VersionStatus;
  onUpdate(): void;
  onStop(): void;
}) {
  const { t } = useI18n();
  const { state, admin } = status;
  if (state === 'stopped') return null;
  const code = status.mails.find((m) => m.code)?.code;
  let words: ReactNode;
  if (state === 'starting') words = t(`version_step_${status.step ?? 'start'}`);
  else if (state === 'failed') words = t(`error_${status.error ?? 'version_build'}` as MessageKey);
  else words = t(status.scratch ? 'version_on_scratch' : 'version_on_copy');
  return (
    <div role="status" className="grid gap-2 border-b bg-primary/8 px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {state === 'starting' ? <Spinner size={14} /> : null}
        <p className="min-w-40 flex-1 text-pretty">
          <span className="font-medium">{t('version_name')}</span> {words}
        </p>
        {admin ? (
          <Popover>
            <PopoverTrigger asChild>
              <Button size="xs" variant="ghost">
                <Key aria-hidden />
                {t('version_sign_in')}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="grid w-64 gap-2">
              <CopyLine label={t('bo_email')} value={admin.email} />
              <CopyLine label={t('bo_password')} value={admin.password} />
              {code ? (
                <CopyLine label={t('bo_code')} value={code} />
              ) : (
                <p className="text-xs text-muted-foreground">{t('version_code_none')}</p>
              )}
            </PopoverContent>
          </Popover>
        ) : null}
        {state === 'starting' ? null : (
          <Button size="xs" variant="ghost" onClick={onUpdate}>
            <ArrowClockwise aria-hidden />
            {t(state === 'failed' ? 'bo_retry' : 'version_update')}
          </Button>
        )}
        <Button size="xs" variant="ghost" onClick={onStop}>
          {state === 'failed' ? null : <Stop aria-hidden />}
          {t(state === 'failed' ? 'bo_card_close' : 'bo_stop')}
        </Button>
      </div>
      {state === 'failed' && status.log.length ? (
        <pre
          dir="ltr"
          tabIndex={0}
          aria-label={t('version_log')}
          className="max-h-40 overflow-auto rounded-md border bg-background p-2 text-start font-mono text-[11px] leading-4 whitespace-pre-wrap"
        >
          {status.log.slice(-30).join('\n')}
        </pre>
      ) : null}
    </div>
  );
}
