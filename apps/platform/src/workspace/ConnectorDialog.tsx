/*
 * One connector, opened by a click on it in Settings → Connectors or in the + of Sinopis's message box
 * (DECISIONS.md D174): what it is and where it stands, and the way to disconnect it or use another account.
 * What can be done depends on who keeps its sign-in: the platform (a key), Claude Code or Codex (their own
 * sign-in, run from here), or the person's Claude account (claude.ai only: Claude Code cannot sign it out).
 */
import { ArrowUpRight, SignOut, UserSwitch } from '@phosphor-icons/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@craeftware/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@craeftware/ui/dialog';
import { Input } from '@craeftware/ui/input';
import { Label } from '@craeftware/ui/label';
import { cn } from '@craeftware/ui/lib/utils';
import { Spinner } from '@craeftware/ui/loader';
import { Switch } from '@craeftware/ui/switch';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey, PlatformError } from '@/api';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { useJob } from '@/jobs';
import {
  catalogOf,
  catalogOfFound,
  CLAUDE_CONNECTORS_PAGE,
  nameOfFound,
  ServiceMark,
  type CatalogItem,
  type Found,
} from './ConnectorCatalog';
import { linkButton, useConnectorSwitch, type Connector } from './Connectors';

export type Managed = { saved: Connector } | { found: Found };

export function ConnectorDialog({
  shown,
  onClose,
  onKey,
}: {
  shown: Managed | null;
  onClose(): void;
  /** Connects the service with a key instead; absent where that is not offered. */
  onKey?(item: CatalogItem): void;
}) {
  return (
    <Dialog open={!!shown} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        {!shown ? null : 'saved' in shown ? (
          <SavedConnector connector={shown.saved} onClose={onClose} />
        ) : (
          <FoundConnector found={shown.found} onClose={onClose} onKey={onKey} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Head({ item, name, target, lead }: { item?: CatalogItem; name: string; target: string; lead: string }) {
  return (
    <DialogHeader>
      <div className="flex items-center gap-3">
        <ServiceMark item={item} name={name} target={target} className="size-11" />
        <div className="grid min-w-0 gap-0.5">
          <DialogTitle className="truncate">{name}</DialogTitle>
          <DialogDescription>{lead}</DialogDescription>
        </div>
      </div>
    </DialogHeader>
  );
}

const Address = ({ children }: { children: string }) => (
  <p className="truncate text-start font-mono text-[11px] text-foreground-subtle" dir="ltr" title={children}>
    {children}
  </p>
);

/** One of the platform's own: its switch, its key replaced by another account's, or disconnected. */
function SavedConnector({ connector: c, onClose }: { connector: Connector; onClose(): void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const item = catalogOf(c.name);
  const label = item?.label ?? c.name;
  const secretName = item?.value.secret ?? c.tokenEnv ?? Object.keys(c.env ?? {})[0];
  const [secret, setSecret] = useState('');
  const [sure, setSure] = useState(false);
  const [on, setOn] = useState(c.enabled);
  const toggle = useConnectorSwitch();
  const refresh = () => void qc.invalidateQueries({ queryKey: ['connectors'] });
  const replace = useMutation({
    // the other values go back masked: the platform keeps those it has
    mutationFn: () =>
      api(`/api/connectors/${c.name}`, {
        method: 'PUT',
        body: { ...c, enabled: on, env: { ...c.env, [secretName!]: secret.trim() } },
      }),
    onSuccess: () => {
      refresh();
      toast.success(t('conn_key_replaced', { name: label }));
      onClose();
    },
    onError: (e) => toast.error(t(errorKey(e))),
  });
  const remove = useMutation({
    mutationFn: () => api(`/api/connectors/${c.name}`, { method: 'DELETE' }),
    onSuccess: () => {
      refresh();
      toast.success(t('conn_disconnected', { name: label }));
      onClose();
    },
    onError: (e) => toast.error(t(errorKey(e))),
  });
  const address = (c.kind === 'stdio' ? [c.command, ...(c.args ?? [])].join(' ') : c.url) ?? '';
  return (
    <>
      <Head item={item} name={label} target={address} lead={item ? t(item.lead) : t('conn_own')} />
      <Address>{address}</Address>
      <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
        <span>{t('conn_on_new')}</span>
        <Switch
          checked={on}
          aria-label={t('conn_enabled', { name: label })}
          onCheckedChange={() => {
            setOn(!on);
            toggle.mutate({ ...c, enabled: on }, { onError: () => setOn(on) });
          }}
        />
      </div>
      {secretName ? (
        <form
          className="grid gap-2 rounded-lg border p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (secret.trim()) replace.mutate();
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label htmlFor="conn-new-key">{t('conn_other_account')}</Label>
            {item?.keyUrl ? (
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
          <p className="text-xs text-pretty text-muted-foreground">{t('conn_other_key_lead', { name: secretName })}</p>
          <div className="flex gap-2">
            <Input
              id="conn-new-key"
              dir="ltr"
              type="password"
              autoComplete="off"
              className="flex-1"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
            />
            <Button type="submit" variant="outline" disabled={!secret.trim() || replace.isPending}>
              {t('conn_replace_key')}
            </Button>
          </div>
        </form>
      ) : null}
      {sure ? (
        <div role="alert" className="grid gap-3 rounded-lg bg-destructive/10 p-3">
          <p className="text-pretty">{t(secretName ? 'conn_sure_key' : 'conn_sure', { name: label })}</p>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" autoFocus onClick={() => setSure(false)}>
              {t('cancel')}
            </Button>
            <Button size="sm" variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>
              {t('conn_disconnect')}
            </Button>
          </div>
        </div>
      ) : (
        <DialogFooter>
          <Button size="sm" variant="destructive" onClick={() => setSure(true)}>
            <SignOut className="rtl:-scale-x-100" />
            {t('conn_disconnect')}
          </Button>
        </DialogFooter>
      )}
    </>
  );
}

/** One already set up in Claude Code or Codex. */
function FoundConnector({
  found: f,
  onClose,
  onKey,
}: {
  found: Found;
  onClose(): void;
  onKey?(item: CatalogItem): void;
}) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const item = catalogOfFound(f);
  const label = nameOfFound(f);
  const where = f.source === 'codex' ? 'Codex' : 'Claude Code';
  const account = f.source === 'claude-account';
  const remote = /^https?:/.test(f.target);
  const [checking, setChecking] = useState(false);
  const check = async () => {
    setChecking(true);
    try {
      await qc.fetchQuery({
        queryKey: ['connectors-found'],
        queryFn: () => api<Found[]>('/api/connectors/found?refresh=1'),
        staleTime: 0,
      });
    } catch (e) {
      toast.error(t(errorKey(e)));
    }
    setChecking(false);
  };
  // back from claude.ai: what was done there shows here by itself
  const left = useRef(false);
  const again = useRef(check);
  useEffect(() => {
    again.current = check;
  });
  useEffect(() => {
    const back = () => {
      if (!left.current) return;
      left.current = false;
      void again.current();
    };
    window.addEventListener('focus', back);
    return () => window.removeEventListener('focus', back);
  }, []);

  const [starting, setStarting] = useState(false);
  const job = useJob((e) => {
    if (e.type === 'failed') toast.error(t(errorKey(new PlatformError(0, e.error))));
    else toast.success(t('conn_signed_in', { name: label }));
    void check();
  });
  const signIn = (other: boolean) => {
    setStarting(true);
    void api<{ job: string }>('/api/connectors/found/sign-in', { body: { source: f.source, name: f.name, other } })
      .then((r) => job.follow(r.job))
      .catch((e) => toast.error(t(errorKey(e))))
      .finally(() => setStarting(false));
  };
  const signOut = useMutation({
    mutationFn: () => api('/api/connectors/found/sign-out', { body: { source: f.source, name: f.name } }),
    onSuccess: () => {
      toast.success(t('conn_disconnected', { name: label }));
      void check();
    },
    onError: (e) => toast.error(t(errorKey(e))),
  });
  const waiting = starting || job.running;
  const busy = waiting || checking || signOut.isPending;
  // Codex does not say whether it is signed in: both ways are offered
  const signedIn = f.state === 'connected' || f.state === 'unknown';
  const key = onKey && item?.value.secret ? item : undefined;
  return (
    <>
      <Head
        item={item}
        name={label}
        target={f.target}
        lead={t(`cat_source_${f.source.replace(/-/g, '_')}` as MessageKey)}
      />
      <div className="grid gap-1">
        <p role="status" className="flex items-center gap-2">
          {busy ? (
            <Spinner size={12} />
          ) : (
            <span
              aria-hidden
              className={cn('size-1.5 rounded-full', f.state === 'connected' ? 'bg-success' : 'bg-foreground-subtle')}
            />
          )}
          {waiting
            ? t('conn_finish_in_browser')
            : checking
              ? t('conn_checking')
              : t(`cat_state_${f.state.replace(/-/g, '_')}` as MessageKey)}
        </p>
        <Address>{f.target}</Address>
      </div>
      {account ? (
        <div className="grid gap-3 rounded-lg border p-3">
          <p className="text-pretty text-muted-foreground">
            {t(f.state === 'needs-sign-in' ? 'cat_sign_in_lead' : 'conn_account_lead', { name: label })}
          </p>
          <a
            href={CLAUDE_CONNECTORS_PAGE}
            target="_blank"
            rel="noreferrer noopener"
            onClick={() => (left.current = true)}
            className={linkButton}
          >
            {f.state === 'needs-sign-in' ? t('cat_sign_in', { name: label }) : t('conn_manage_claude')}
            <ArrowUpRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
          </a>
        </div>
      ) : (
        <p className="text-pretty text-muted-foreground">{t(remote ? 'conn_cli_lead' : 'conn_local', { where })}</p>
      )}
      {key || (!account && remote) ? (
        <DialogFooter>
          {key ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                onClose();
                onKey!(key);
              }}
            >
              {t('conn_use_key')}
            </Button>
          ) : null}
          {account || !remote ? null : signedIn ? (
            <>
              <Button size="sm" variant="destructive" disabled={busy} onClick={() => signOut.mutate()}>
                <SignOut className="rtl:-scale-x-100" />
                {t('conn_disconnect')}
              </Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => signIn(true)}>
                <UserSwitch />
                {t('conn_other_account')}
              </Button>
            </>
          ) : (
            <Button size="sm" disabled={busy} onClick={() => signIn(false)}>
              {t('cat_sign_in_short')}
            </Button>
          )}
        </DialogFooter>
      ) : null}
    </>
  );
}
