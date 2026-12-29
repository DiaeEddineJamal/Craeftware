/*
 * Sign-in: e-mail and password, then the code e-mailed to the user when the site uses codes.
 * The session ends up in an httpOnly cookie (session: 'cookie', DECISIONS.md D28).
 */
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { api, ApiError } from '@/api/client';
import { useSession, type Admin } from '@/app/session';
import { useI18n } from '@/i18n/i18n';
import { Button } from '@craeftware/ui/button';
import { OtpInput } from '@craeftware/ui/rare/otp-input';
import { PasswordInput } from '@craeftware/ui/rare/password-input';
import { Input } from '@craeftware/ui/input';
import { Label } from '@craeftware/ui/label';
import { Loader } from '@craeftware/ui/loader';
import { ArrowLeft } from '@phosphor-icons/react';
import { AuthPage, TALL } from './AuthPage';

type Challenge = { challenge: string; expiresIn: number; resendIn: number; email: string };
type LoginAnswer = { admin: Admin } | ({ otpRequired: true } & Challenge);

/** Only addresses inside the back office: never send the user elsewhere after sign-in. */
export const safeNext = (next: string | null) => {
  // read as a browser would: "/\\evil", "/%09/evil" and a full address all lead elsewhere
  // eslint-disable-next-line no-control-regex
  if (!next || !/^\/(?![/\\])/.test(next) || /[\\\u0000-\u0020]/.test(next)) return '/';
  const url = new URL(next, window.location.origin);
  return url.origin === window.location.origin ? url.pathname + url.search + url.hash : '/';
};

export function SignIn() {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const session = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  if (session.isPending) return <Loader fullscreen />;
  if (session.data) return <Navigate to={safeNext(params.get('next'))} replace />;

  const done = (admin: Admin) => {
    qc.setQueryData(['me'], admin);
    navigate(safeNext(params.get('next')), { replace: true });
  };
  const fail = (e: unknown) => setError(e instanceof ApiError ? e.message || t('error_network') : t('error_network'));

  async function signIn(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api<LoginAnswer>('/api/auth/login', { body: { email, password, session: 'cookie' } });
      if ('admin' in r) return done(r.admin);
      setChallenge(r);
      setWait(r.resendIn);
      setPassword('');
    } catch (x) {
      fail(x);
    } finally {
      setBusy(false);
    }
  }

  async function verify(value = code) {
    if (!challenge || value.length !== 6) return;
    setBusy(true);
    setError('');
    setNote('');
    try {
      const r = await api<{ admin: Admin }>('/api/auth/otp/verify', {
        body: { challenge: challenge.challenge, code: value, session: 'cookie' },
      });
      done(r.admin);
    } catch (x) {
      setCode('');
      // an expired or used challenge cannot be retried: start again from the password
      if (x instanceof ApiError && ['invalid_challenge', 'expired', 'locked'].includes(x.code ?? ''))
        setChallenge(null);
      fail(x);
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    if (!challenge || wait > 0) return;
    setError('');
    try {
      const r = await api<{ resendIn: number }>('/api/auth/otp/resend', { body: { challenge: challenge.challenge } });
      setWait(r.resendIn);
      setNote(t('code_resent'));
    } catch (x) {
      fail(x);
    }
  }

  const alert = error ? (
    <p role="alert" className="text-sm text-destructive">
      {error}
    </p>
  ) : null;

  return (
    <AuthPage>
      {params.get('expired') && !challenge ? (
        <p className="mb-6 rounded-lg bg-muted px-3 py-2.5 text-sm text-muted-foreground">
          {t('session_expired_note')}
        </p>
      ) : null}

      {!challenge ? (
        <form onSubmit={signIn} className="flex flex-col gap-6" noValidate>
          <div className="grid gap-1.5">
            <h1 className="text-2xl font-medium tracking-tight">{t('sign_in_title')}</h1>
            <p className="text-pretty text-muted-foreground">{t('sign_in_lead')}</p>
          </div>
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="email">{t('email')}</Label>
              <Input
                id="email"
                type="email"
                autoComplete="username"
                dir="ltr"
                required
                autoFocus
                fieldClassName={TALL}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="password">{t('password')}</Label>
              {/* Rare UI's password input (D100), with its strength bar */}
              <PasswordInput
                id="password"
                autoComplete="current-password"
                required
                fieldClassName={TALL}
                value={password}
                onChange={setPassword}
                labels={{
                  show: t('show_password'),
                  hide: t('hide_password'),
                  strength: t('pw_strength'),
                  levels: [t('pw_weak'), t('pw_fair'), t('pw_good'), t('pw_strong')],
                }}
              />
            </div>
          </div>
          {alert}
          <Button type="submit" size="lg" className="h-10" disabled={busy || !email || !password}>
            {t('continue')}
          </Button>
          <Button asChild variant="link" className="h-auto self-center px-0 text-muted-foreground">
            <Link to="/forgot">{t('forgot_link')}</Link>
          </Button>
        </form>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void verify();
          }}
          className="flex flex-col gap-6"
          noValidate
        >
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="-ms-2 self-start text-muted-foreground"
            onClick={() => {
              setChallenge(null);
              setError('');
              setCode('');
            }}
          >
            <ArrowLeft className="rtl:-scale-x-100" />
            {t('use_other_account')}
          </Button>
          <div className="grid gap-1.5">
            <h1 className="text-2xl font-medium tracking-tight">{t('code_title')}</h1>
            <p className="text-pretty text-muted-foreground">
              {t('code_lead', { email: challenge.email, minutes: Math.round(challenge.expiresIn / 60) })}
            </p>
          </div>
          <div className="grid gap-2">
            <span aria-hidden className="text-sm font-medium">
              {t('code_label')}
            </span>
            {/* Rare UI's OTP input (D99): one slot a digit, spread to the width of the form */}
            <OtpInput
              autoFocus
              stretch
              size="md"
              value={code}
              status={error ? 'error' : 'idle'}
              label={t('code_label')}
              digitLabel={(n, total) => t('code_digit', { n, total })}
              onChange={(v) => setCode(v)}
              onComplete={(v) => void verify(v)}
            />
          </div>
          {alert}
          {note ? <p className="text-sm text-muted-foreground">{note}</p> : null}
          <Button type="submit" size="lg" className="h-10" disabled={busy || code.length !== 6}>
            {t('verify')}
          </Button>
          <p className="flex items-center justify-center gap-1 text-sm text-muted-foreground">
            {t('code_missing')}
            <Button
              type="button"
              variant="link"
              className="h-auto px-0 tabular-nums"
              disabled={wait > 0}
              onClick={resend}
            >
              {wait > 0 ? t('resend_in', { seconds: wait }) : t('resend_code')}
            </Button>
          </p>
        </form>
      )}
    </AuthPage>
  );
}
