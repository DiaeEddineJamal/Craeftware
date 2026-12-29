/* The team (superadmin only): users, and what each role may do. */
import { EnvelopeSimple, LockSimpleOpen, Plus, Trash, X } from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from '@craeftware/ui/toast';
import { api, ApiError } from '@/api/client';
import { useCrumbs } from '@/app/crumbs';
import { formatDate } from '@/app/format';
import { useSession } from '@/app/session';
import { useI18n } from '@/i18n/i18n';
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
import { Badge } from '@craeftware/ui/reui/badge';
import { Button } from '@craeftware/ui/button';
import { Checkbox } from '@craeftware/ui/checkbox';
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@craeftware/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@craeftware/ui/tabs';
import { Loader } from '@craeftware/ui/loader';
import { roleName } from '@/app/roles';

type User = { id: number; email: string; name: string; role: string; created_at: string; locked_until: string | null };
type Invite = { id: number; email: string; name: string; role: string; expires_at: string; expired: boolean };
type Role = { key: string; label: string; description?: string; users: number; locked: boolean; permissions: string[] };
type Perm = { key: string; label: string; group: string; groupKey: string; description?: string };
type Roles = { roles: Role[]; permissions: Perm[] };

const errorText = (e: unknown, fallback: string) => (e instanceof ApiError && e.message ? e.message : fallback);
const useRoles = () => useQuery({ queryKey: ['roles'], queryFn: () => api<Roles>('/api/admin/roles') });

export function Team() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  useCrumbs([{ label: t('nav_team') }]);
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-6">
      <div>
        <p className="text-sm text-muted-foreground">{t('team_lead')}</p>
      </div>
      <Tabs
        value={params.get('tab') ?? 'users'}
        onValueChange={(v) =>
          setParams((p) => {
            p.set('tab', v);
            return p;
          })
        }
      >
        <TabsList>
          <TabsTrigger value="users">{t('tab_users')}</TabsTrigger>
          <TabsTrigger value="roles">{t('tab_roles')}</TabsTrigger>
        </TabsList>
        <TabsContent value="users" className="pt-4">
          <Users />
        </TabsContent>
        <TabsContent value="roles" className="pt-4">
          <RolesEditor />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Users() {
  const { t, locale } = useI18n();
  const { data: me } = useSession();
  const qc = useQueryClient();
  const users = useQuery({ queryKey: ['users'], queryFn: () => api<User[]>('/api/admin/users') });
  const roles = useRoles();
  const invites = useQuery({
    queryKey: ['invitations'],
    queryFn: () => api<{ available: boolean; items: Invite[] }>('/api/admin/invitations'),
  });
  const [editing, setEditing] = useState<User | 'new' | null>(null);
  // the dashboard's shortcut opens the form
  const [params, setParams] = useSearchParams();
  const inviting = params.has('invite') && !!invites.data?.available;
  const setInviting = (open: boolean) => setParams(open ? { invite: '' } : {}, { replace: true });
  const act = async (path: string, method: string, done: string) => {
    try {
      await api(path, { method });
      toast.success(done);
    } catch (e) {
      toast.error(errorText(e, t('error_network')));
    }
    void invites.refetch();
  };
  if (users.isPending || roles.isPending) return <Loader />;
  const roleLabel = (k: string) => roleName(k, roles.data?.roles.find((r) => r.key === k)?.label ?? k, t);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {invites.data?.available ? (
          <Button onClick={() => setInviting(true)}>
            <EnvelopeSimple data-icon="inline-start" />
            {t('invite_user')}
          </Button>
        ) : null}
        <Button variant={invites.data?.available ? 'outline' : 'default'} onClick={() => setEditing('new')}>
          <Plus data-icon="inline-start" />
          {t('add_user')}
        </Button>
      </div>
      {invites.data?.available === false ? (
        <p className="max-w-prose text-xs text-pretty text-muted-foreground">{t('invite_off')}</p>
      ) : null}
      <ul className="divide-y rounded-xl border">
        {(users.data ?? []).map((u) => (
          <li key={u.id}>
            <button
              type="button"
              onClick={() => setEditing(u)}
              className="flex w-full items-center gap-3 px-4 py-2.5 text-start hover:bg-accent"
            >
              <span
                aria-hidden
                className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted font-medium uppercase"
              >
                {(u.name || u.email).slice(0, 1)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">
                  {u.name || u.email}
                  {u.id === me?.id ? <span className="ms-1 text-muted-foreground">({t('you')})</span> : null}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  <bdi>{u.email}</bdi>
                </span>
              </span>
              {u.locked_until ? (
                <Badge variant="destructive">{t('locked_until', { time: formatDate(u.locked_until, locale) })}</Badge>
              ) : null}
              <Badge variant="secondary">{roleLabel(u.role)}</Badge>
            </button>
          </li>
        ))}
      </ul>
      {invites.data?.items.length ? (
        <section className="flex flex-col gap-2 pt-2" aria-labelledby="pending">
          <h2 id="pending" className="font-medium">
            {t('invites_pending')}
          </h2>
          <ul className="divide-y rounded-xl border">
            {invites.data.items.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
                <span className="min-w-0 flex-1 basis-56">
                  <span className="block truncate font-medium">
                    <bdi>{i.email}</bdi>
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {i.expired ? t('invite_expired') : t('invite_until', { time: formatDate(i.expires_at, locale) })}
                  </span>
                </span>
                {i.expired ? <Badge variant="warning">{t('invite_expired')}</Badge> : null}
                <Badge variant="secondary">{roleLabel(i.role)}</Badge>
                <span className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!invites.data.available}
                    onClick={() => act(`/api/admin/invitations/${i.id}/resend`, 'POST', t('invite_sent'))}
                  >
                    {t('invite_resend')}
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`${t('invite_cancel')}: ${i.email}`}
                    onClick={() => act(`/api/admin/invitations/${i.id}`, 'DELETE', t('invite_cancelled'))}
                  >
                    <X />
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <InviteDialog
        open={inviting}
        roles={roles.data?.roles ?? []}
        onClose={() => setInviting(false)}
        onSent={() => void invites.refetch()}
      />
      <UserDialog
        user={editing}
        roles={roles.data?.roles ?? []}
        isMe={editing !== 'new' && editing?.id === me?.id}
        onClose={() => setEditing(null)}
        onSaved={() => {
          void qc.invalidateQueries({ queryKey: ['users'] });
          void qc.invalidateQueries({ queryKey: ['roles'] });
        }}
      />
    </div>
  );
}

/** An invitation: an address and a role; the person does the rest. */
function InviteDialog({
  open,
  roles,
  onClose,
  onSent,
}: {
  open: boolean;
  roles: Role[];
  onClose(): void;
  onSent(): void;
}) {
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // the least powerful role unless another is chosen
  const chosen = role || (roles.findLast((r) => !r.locked)?.key ?? '');
  const send = async () => {
    setBusy(true);
    setError('');
    try {
      await api('/api/admin/invitations', { body: { email, role: chosen } });
      toast.success(t('invite_sent'));
      setEmail('');
      setRole('');
      onSent();
      onClose();
    } catch (e) {
      setError(errorText(e, t('error_network')));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('invite_user')}</DialogTitle>
            <DialogDescription>{t('invite_text')}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="i-email">{t('email')}</Label>
            <Input
              id="i-email"
              type="email"
              dir="ltr"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="i-role">{t('role')}</Label>
            <Select id="i-role" value={chosen} onValueChange={setRole}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {roles.map((r) => (
                  <SelectItem key={r.key} value={r.key}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-pretty text-muted-foreground">
              {roles.find((r) => r.key === chosen)?.description}
            </p>
          </div>
          {error ? (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="submit" disabled={busy || !email}>
              {t('invite_send')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function UserDialog({
  user,
  roles,
  isMe,
  onClose,
  onSaved,
}: {
  user: User | 'new' | null;
  roles: Role[];
  isMe: boolean;
  onClose(): void;
  onSaved(): void;
}) {
  const { t } = useI18n();
  const isNew = user === 'new';
  const [shown, setShown] = useState<User | 'new' | null>(null);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  if (user && user !== shown) {
    setShown(user);
    setEmail(isNew ? '' : user.email);
    setName(isNew ? '' : user.name);
    setRole(isNew ? (roles.find((r) => !r.locked)?.key ?? '') : user.role);
    setPassword('');
    setError('');
  }
  const save = async () => {
    setError('');
    try {
      if (isNew) await api('/api/admin/users', { body: { email, name, role, password } });
      else
        await api(`/api/admin/users/${user!.id}`, {
          method: 'PATCH',
          body: { name, role, ...(password ? { password } : {}) },
        });
      toast.success(t('saved'));
      onSaved();
      onClose();
    } catch (e) {
      setError(errorText(e, t('error_network')));
    }
  };
  return (
    <Dialog open={!!user} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        {user ? (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <DialogHeader>
              <DialogTitle>{isNew ? t('add_user') : t('edit_user', { name: user.name || user.email })}</DialogTitle>
              <DialogDescription className="sr-only">{t('team_lead')}</DialogDescription>
            </DialogHeader>
            <div className="grid gap-1.5">
              <Label htmlFor="u-email">{t('email')}</Label>
              <Input
                id="u-email"
                type="email"
                dir="ltr"
                required
                disabled={!isNew}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="u-name">{t('name')}</Label>
              <Input id="u-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="u-role">{t('role')}</Label>
              <Select id="u-role" value={role} onValueChange={setRole} disabled={isMe}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {roles.map((r) => (
                    <SelectItem key={r.key} value={r.key}>
                      {r.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="u-password">{isNew ? t('password') : t('new_password_optional')}</Label>
              <Input
                id="u-password"
                type="password"
                autoComplete="new-password"
                required={isNew}
                minLength={12}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">{t('password_rule')}</p>
            </div>
            {error ? (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            ) : null}
            <DialogFooter className="gap-2 sm:justify-between">
              <div className="flex gap-2">
                {!isNew && user.locked_until ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={async () => {
                      try {
                        await api(`/api/admin/users/${user.id}`, { method: 'PATCH', body: { unlock: true } });
                        toast.success(t('unlocked'));
                        onSaved();
                        onClose();
                      } catch (e) {
                        setError(errorText(e, t('error_network')));
                      }
                    }}
                  >
                    <LockSimpleOpen data-icon="inline-start" />
                    {t('unlock')}
                  </Button>
                ) : null}
                {!isNew && !isMe ? (
                  <Button type="button" variant="ghost" onClick={() => setConfirm(true)}>
                    <Trash data-icon="inline-start" />
                    {t('delete')}
                  </Button>
                ) : null}
              </div>
              <Button type="submit">{t('save')}</Button>
            </DialogFooter>
          </form>
        ) : null}
        <AlertDialog open={confirm} onOpenChange={setConfirm}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {t('delete_title', { name: user && user !== 'new' ? user.name || user.email : '' })}
              </AlertDialogTitle>
              <AlertDialogDescription>{t('user_delete_text')}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={async () => {
                  try {
                    await api(`/api/admin/users/${(user as User).id}`, { method: 'DELETE' });
                    toast.success(t('deleted'));
                    onSaved();
                    onClose();
                  } catch (e) {
                    toast.error(errorText(e, t('error_network')));
                  }
                }}
              >
                {t('delete')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}

function RolesEditor() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const roles = useRoles();
  const [edits, setEdits] = useState<Record<string, string[]>>({});
  if (roles.isPending || !roles.data) return <Loader />;
  const { permissions } = roles.data;
  const groups = [...new Map(permissions.map((p) => [p.groupKey, p.group])).entries()];
  return (
    <div className="flex flex-col gap-4">
      {roles.data.roles.map((r) => {
        const current = edits[r.key] ?? r.permissions;
        const dirty =
          !!edits[r.key] && JSON.stringify([...current].sort()) !== JSON.stringify([...r.permissions].sort());
        const toggle = (k: string, on: boolean) =>
          setEdits((e) => ({ ...e, [r.key]: on ? [...current, k] : current.filter((x) => x !== k) }));
        return (
          <section key={r.key} className="rounded-xl border">
            <header className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
              <div className="me-auto">
                <h2 className="font-medium">{r.label}</h2>
                <p className="text-xs text-muted-foreground">
                  {r.description ? `${r.description} · ` : ''}
                  {t('role_users', { n: r.users })}
                </p>
              </div>
              {r.locked ? null : (
                <Button
                  size="sm"
                  disabled={!dirty}
                  onClick={async () => {
                    try {
                      await api(`/api/admin/roles/${r.key}`, { method: 'PUT', body: { permissions: current } });
                      toast.success(t('saved'));
                      setEdits((e) => {
                        const n = { ...e };
                        delete n[r.key];
                        return n;
                      });
                      void qc.invalidateQueries({ queryKey: ['roles'] });
                    } catch (e) {
                      toast.error(errorText(e, t('error_network')));
                    }
                  }}
                >
                  {t('save')}
                </Button>
              )}
            </header>
            {r.locked ? (
              <p className="px-4 py-3 text-sm text-muted-foreground">{t('role_all')}</p>
            ) : (
              <div className="grid gap-4 p-4 sm:grid-cols-2">
                {groups.map(([gk, gl]) => (
                  <fieldset key={gk} className="min-w-0">
                    <legend className="mb-1.5 text-xs font-medium text-muted-foreground">{gl}</legend>
                    {permissions
                      .filter((p) => p.groupKey === gk)
                      .map((p) => (
                        <label key={p.key} className="flex items-start gap-2 py-1 text-sm" title={p.description}>
                          <Checkbox
                            className="mt-0.5"
                            checked={current.includes(p.key)}
                            onCheckedChange={(v) => toggle(p.key, v === true)}
                          />
                          <span>{p.label}</span>
                        </label>
                      ))}
                  </fieldset>
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
