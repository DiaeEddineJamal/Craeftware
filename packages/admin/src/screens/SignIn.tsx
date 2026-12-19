/*
 * Sign-in: e-mail and password, then the code e-mailed to the user when the site uses codes.
 * The session ends up in an httpOnly cookie (session: 'cookie', DECISIONS.md D28).
 */
import { Eye, EyeSlash } from '@phosphor-icons/react';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { api, ApiError } from '@/api/client';
import { useBranding } from '@/app/branding';
import { useSession, type Admin } from '@/app/session';
import { useI18n } from '@/i18n/i18n';
import { Button } from '@frescokit/ui/button';
import { OtpInput } from '@frescokit/ui/rare/otp-input';
import { Input } from '@frescokit/ui/input';
import { Label } from '@frescokit/ui/label';
import { Loader } from '@frescokit/ui/loader';

type Challenge = { challenge: string; expiresIn: number; resendIn: number; email: string };
type LoginAnswer = { admin: Admin } | ({ otpRequired: true } & Challenge);

/** Only addresses inside the back office: never send the user elsewhere after sign-in. */
const safeNext = (next: string | null) => (next && next.startsWith('/') && !next.startsWith('//') ? next : '/');

export function SignIn() {
  const { t } = useI18n();
  const brand = useBranding();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const session = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [reveal, setReveal] = useState(false);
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

  return (
    <main className="flex min-h-svh items-center justify-center bg-background-subtle p-6">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center gap-3">
          {brand?.logo ? (
            <img src={brand.logo} alt="" className="h-8 w-auto" />
          ) : (
            <span
              aria-hidden
              className="inline-flex size-8 items-center justify-center rounded-lg bg-primary text-sm font-medium text-primary-foreground"
            >
              {(brand?.name ?? t('app_name')).slice(0, 1)}
            </span>
          )}
          <span className="font-medium">{brand?.name ?? t('app_name')}</span>
        </div>

        {params.get('expired') && !challenge ? (
          <p className="mb-4 rounded-lg border bg-background px-3 py-2 text-muted-foreground">
            {t('session_expired_note')}
          </p>
        ) : null}

        {!challenge ? (
          <form onSubmit={signIn} className="flex flex-col gap-4" noValidate>
            <div>
              <h1 className="text-xl font-medium">{t('sign_in_title')}</h1>
              <p className="mt-1 text-muted-foreground">{t('sign_in_lead')}</p>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="email">{t('email')}</Label>
              <Input
                id="email"
                type="email"
                autoComplete="username"
                dir="ltr"
                required
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="password">{t('password')}</Label>
              <div className="relative">
                <Input
                  id="password"
                  type={reveal ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  inputClassName="pe-9"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => setReveal((v) => !v)}
                  className="absolute inset-y-0 end-0 flex w-9 items-center justify-center text-muted-foreground hover:text-foreground"
                  aria-label={reveal ? t('hide_password') : t('show_password')}
                  aria-pressed={reveal}
                >
                  {reveal ? <EyeSlash /> : <Eye />}
                </button>
              </div>
            </div>
            {error ? (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            ) : null}
            <Button type="submit" size="lg" disabled={busy || !email || !password}>
              {t('continue')}
            </Button>
          </form>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void verify();
            }}
            className="flex flex-col gap-4"
            noValidate
          >
            <div>
              <h1 className="text-xl font-medium">{t('code_title')}</h1>
              <p className="mt-1 text-muted-foreground">
                {t('code_lead', { email: challenge.email, minutes: Math.round(challenge.expiresIn / 60) })}
              </p>
            </div>
            <div className="grid gap-2">
              <span aria-hidden className="text-sm font-medium">
                {t('code_label')}
              </span>
              {/* Rare UI's OTP input (D99): one slot a digit; a paste or an SMS autofill fills them all */}
              <OtpInput
                autoFocus
                size="sm"
                value={code}
                status={error ? 'error' : 'idle'}
                label={t('code_label')}
                digitLabel={(n, total) => t('code_digit', { n, total })}
                onChange={(v) => setCode(v)}
                onComplete={(v) => void verify(v)}
              />
            </div>
            {error ? (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            ) : null}
            {note ? <p className="text-muted-foreground">{note}</p> : null}
            <Button type="submit" size="lg" disabled={busy || code.length !== 6}>
              {t('verify')}
            </Button>
            <div className="flex items-center justify-between gap-2 text-sm">
              <Button type="button" variant="link" className="px-0" disabled={wait > 0} onClick={resend}>
                {wait > 0 ? t('resend_in', { seconds: wait }) : t('resend_code')}
              </Button>
              <Button
                type="button"
                variant="link"
                className="px-0 text-muted-foreground"
                onClick={() => {
                  setChallenge(null);
                  setError('');
                  setCode('');
                }}
              >
                {t('use_other_account')}
              </Button>
            </div>
          </form>
        )}
      </div>
    </main>
  );
}
