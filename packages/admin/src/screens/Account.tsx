/* My account: display name and password. The e-mail and role are managed by a superadmin. */
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { toast } from '@craeftware/ui/toast';
import { api, ApiError } from '@/api/client';
import { useSession, useSignOut, type Admin } from '@/app/session';
import { useI18n } from '@/i18n/i18n';
import { PasswordInput } from '@craeftware/ui/rare/password-input';
import { useCrumbs } from '@/app/crumbs';
import { SignOut } from '@phosphor-icons/react';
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
import { Button } from '@craeftware/ui/button';
import { Input } from '@craeftware/ui/input';
import { Label } from '@craeftware/ui/label';
import { roleName } from '@/app/roles';

export function Account() {
  const { t } = useI18n();
  useCrumbs([{ label: t('account') }]);
  const { data: me } = useSession();
  const qc = useQueryClient();
  const [name, setName] = useState(me?.name ?? '');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const signOut = useSignOut();
  if (!me) return null;

  async function saveName(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ admin: Admin }>('/api/auth/profile', { method: 'PUT', body: { name } });
      qc.setQueryData(['me'], r.admin);
      toast.success(t('saved'));
    } catch (x) {
      toast.error(x instanceof ApiError && x.message ? x.message : t('error_network'));
    } finally {
      setBusy(false);
    }
  }

  async function savePassword(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api('/api/auth/password', { body: { current, next } });
      setCurrent('');
      setNext('');
      toast.success(t('password_changed'));
    } catch (x) {
      setError(x instanceof ApiError && x.message ? x.message : t('error_network'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-10 p-6">
      <form onSubmit={saveName} className="flex flex-col gap-4">
        <h2 className="font-medium">{t('profile')}</h2>
        <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-muted-foreground">
          <dt>{t('email')}</dt>
          <dd dir="ltr" className="text-start text-foreground">
            {me.email}
          </dd>
          <dt>{t('role')}</dt>
          <dd className="text-foreground">{roleName(me.role, me.roleLabel, t)}</dd>
        </dl>
        <div className="grid gap-1.5">
          <Label htmlFor="name">{t('name')}</Label>
          <Input id="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
        </div>
        <Button type="submit" className="self-start" disabled={busy || name === me.name}>
          {t('save')}
        </Button>
      </form>
      <form onSubmit={savePassword} className="flex flex-col gap-4">
        <h2 className="font-medium">{t('password_change')}</h2>
        <div className="grid gap-1.5">
          <Label htmlFor="current">{t('password_current')}</Label>
          <PasswordInput
            id="current"
            autoComplete="current-password"
            strength={false}
            value={current}
            onChange={setCurrent}
            labels={{
              show: t('show_password'),
              hide: t('hide_password'),
              strength: t('pw_strength'),
              levels: [t('pw_weak'), t('pw_fair'), t('pw_good'), t('pw_strong')],
            }}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="next">{t('password_new')}</Label>
          {/* Rare UI's password input (D100), with its strength meter for the new one */}
          <PasswordInput
            id="next"
            autoComplete="new-password"
            aria-describedby="next-rule"
            value={next}
            onChange={setNext}
            labels={{
              show: t('show_password'),
              hide: t('hide_password'),
              strength: t('pw_strength'),
              levels: [t('pw_weak'), t('pw_fair'), t('pw_good'), t('pw_strong')],
            }}
          />
          <p id="next-rule" className="text-muted-foreground">
            {t('password_rule')}
          </p>
        </div>
        {error ? (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        ) : null}
        <Button type="submit" variant="outline" className="self-start" disabled={busy || !current || next.length < 12}>
          {t('password_change')}
        </Button>
      </form>
      <section className="flex flex-col gap-4">
        <h2 className="font-medium">{t('sessions')}</h2>
        <p className="text-pretty text-muted-foreground">{t('sign_out_everywhere_text')}</p>
        <Button type="button" variant="outline" className="self-start" onClick={() => setConfirm(true)}>
          <SignOut data-icon="inline-start" className="rtl:-scale-x-100" />
          {t('sign_out_everywhere')}
        </Button>
        <AlertDialog open={confirm} onOpenChange={setConfirm}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t('sign_out_everywhere')}</AlertDialogTitle>
              <AlertDialogDescription>{t('sign_out_everywhere_text')}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() =>
                  void signOut(true).catch((x) =>
                    toast.error(x instanceof ApiError && x.message ? x.message : t('error_network')),
                  )
                }
              >
                {t('sign_out_everywhere')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </section>
    </div>
  );
}
