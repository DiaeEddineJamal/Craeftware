/*
 * Sign-in: e-mail and password, then the code e-mailed to the user when the site uses codes.
 * The session ends up in an httpOnly cookie (session: 'cookie', DECISIONS.md D28).
 */
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { api, ApiError } from '@/api/client';
import { useBranding } from '@/app/branding';
import { useSession, type Admin } from '@/app/session';
import { useI18n } from '@/i18n/i18n';
import { Button } from '@frescokit/ui/button';
import { OtpInput } from '@frescokit/ui/rare/otp-input';
import { PasswordInput } from '@frescokit/ui/rare/password-input';
import { Input } from '@frescokit/ui/input';
import { Label } from '@frescokit/ui/label';
import { Loader } from '@frescokit/ui/loader';
import { Segmented } from '@frescokit/ui/segmented';
import { ArrowLeft } from '@phosphor-icons/react';
import { UI_LOCALES } from '@/i18n/messages';

type Challenge = { challenge: string; expiresIn: number; resendIn: number; email: string };
type LoginAnswer = { admin: Admin } | ({ otpRequired: true } & Challenge);

/** Only addresses inside the back office: never send the user elsewhere after sign-in. */
const safeNext = (next: string | null) => (next && next.startsWith('/') && !next.startsWith('//') ? next : '/');

export function SignIn() {
  const { t, locale, setLocale } = useI18n();
  const brand = useBranding();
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

  const name = brand?.name ?? t('app_name');
  const mark = brand?.logo ? (
    <img src={brand.logo} alt="" className="h-7 w-auto" />
  ) : (
    <span
      aria-hidden
      className="inline-flex size-7 items-center justify-center rounded-md bg-primary text-sm font-medium text-primary-foreground"
    >
      {name.slice(0, 1)}
    </span>
  );
  const alert = error ? (
    <p role="alert" className="text-sm text-destructive">
      {error}
    </p>
  ) : null;
  // the sign-in fields are a step taller than the back office's, and identical to each other
  const tall = 'h-10 rounded-lg';

  return (
    <main className="grid min-h-svh bg-background lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section className="flex min-h-svh flex-col px-6 py-5 sm:px-10">
        <header className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-2.5">
            {mark}
            <span className="font-medium">{name}</span>
          </span>
          <Segmented
            label={t('language')}
            value={locale}
            onChange={(v) => setLocale(v)}
            options={UI_LOCALES.map((l) => ({ value: l.code, label: l.label, lang: l.code }))}
          />
        </header>

        <div className="flex flex-1 items-center justify-center py-12">
          <div className="w-full max-w-[22.5rem]">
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
                      fieldClassName={tall}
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
                      fieldClassName={tall}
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
          </div>
        </div>

        <footer className="text-xs text-foreground-subtle">
          {t('copyright', { year: new Date().getFullYear(), name })}
        </footer>
      </section>

      <BrandPanel name={name} mark={mark} />
    </main>
  );
}

// fine film grain, drawn once as an svg: it gives the flat brand colour a printed, material feel
const GRAIN = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 .55 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`;

/** A bar standing in for text in the preview: the shape of the back office, never invented data. */
const Bar = ({ className }: { className?: string }) => (
  <span className={`block h-1.5 rounded-full bg-foreground/12 ${className ?? ''}`} />
);

/**
 * The sign-in page's one bright surface (D102): the client's colour with depth (a tonal shade of that
 * one colour, a soft light, grain and a faint grid), and a glimpse of the back office floating in it,
 * drawn in the shell's own shapes and tokens so it follows the theme.
 */
function BrandPanel({ name, mark }: { name: string; mark: ReactNode }) {
  const { t } = useI18n();
  const nav = [t('nav_dashboard'), t('nav_pages'), t('nav_media'), t('nav_submissions')];
  return (
    <aside
      aria-hidden
      className="relative m-3 hidden overflow-hidden rounded-2xl bg-primary text-primary-foreground lg:block"
    >
      {/* depth: the same colour, lighter at the top and deeper at the bottom */}
      <div className="absolute inset-0 bg-[linear-gradient(180deg,color-mix(in_oklab,var(--primary)_88%,white)_0%,var(--primary)_45%,color-mix(in_oklab,var(--primary)_62%,black)_100%)]" />
      <div className="absolute -end-1/4 -top-1/3 size-[80%] rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,white_28%,transparent),transparent)]" />
      <div
        className="absolute inset-0 opacity-[0.09] [mask-image:linear-gradient(180deg,black,transparent_75%)]"
        style={{
          backgroundImage:
            'linear-gradient(to right, currentColor 1px, transparent 1px), linear-gradient(to bottom, currentColor 1px, transparent 1px)',
          backgroundSize: '56px 56px',
        }}
      />
      <div className="absolute inset-0 opacity-[0.22] mix-blend-overlay" style={{ backgroundImage: GRAIN }} />

      {/* the back office, glimpsed: a window running off the panel's edge */}
      <div className="absolute start-14 top-16 w-[760px] [perspective:1600px]">
        <div className="origin-top-left rotate-x-[8deg] -rotate-y-[10deg] overflow-hidden rounded-xl bg-background text-foreground shadow-[0_1px_0_0_color-mix(in_oklab,white_25%,transparent)_inset,0_30px_80px_-20px_rgb(0_0_0/0.55),0_0_0_1px_rgb(0_0_0/0.25)] rtl:origin-top-right rtl:rotate-y-[10deg]">
          <div className="flex h-8 items-center gap-1.5 border-b px-3">
            {[0, 1, 2].map((i) => (
              <span key={i} className="size-2.5 rounded-full bg-foreground/15" />
            ))}
          </div>
          <div className="flex h-[400px]">
            <div className="flex w-44 shrink-0 flex-col gap-1 border-e bg-background-subtle p-3 text-xs">
              <span className="mb-3 flex items-center gap-2 font-medium [&>*:first-child]:scale-[0.8]">
                {mark}
                <span className="truncate">{name}</span>
              </span>
              {nav.map((label, i) => (
                <span
                  key={label}
                  className={`truncate rounded-md px-2 py-1.5 ${i === 0 ? 'bg-accent text-foreground' : 'text-muted-foreground'}`}
                >
                  {label}
                </span>
              ))}
            </div>
            <div className="flex flex-1 flex-col gap-4 p-5">
              <Bar className="w-28" />
              <div className="grid grid-cols-4 divide-x overflow-hidden rounded-lg border rtl:divide-x-reverse">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="flex flex-col gap-2.5 p-3">
                    <Bar className="w-14" />
                    <span className={`block h-3.5 rounded bg-foreground/25 ${['w-6', 'w-8', 'w-5', 'w-9'][i]}`} />
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-4">
                {[0, 1].map((col) => (
                  <div key={col} className="divide-y overflow-hidden rounded-lg border">
                    {[0, 1, 2, 3].map((row) => (
                      <div key={row} className="flex items-center gap-2.5 px-3 py-2.5">
                        <span
                          className={`size-1.5 rounded-full ${col === 0 && row === 0 ? 'bg-primary' : 'bg-transparent'}`}
                        />
                        <span className="flex flex-1 flex-col gap-1.5">
                          <Bar className={['w-24', 'w-20', 'w-28', 'w-16'][row]} />
                          <Bar className="w-12 opacity-60" />
                        </span>
                        <Bar className="w-8 opacity-60" />
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* the window sinks into the deep colour, so the words below always sit on calm space */}
      <div className="absolute inset-x-0 bottom-0 h-[55%] bg-[linear-gradient(to_top,color-mix(in_oklab,var(--primary)_62%,black)_40%,transparent)]" />
      {/* the words sit on the deep part of the colour */}
      <div className="absolute inset-x-0 bottom-0 flex flex-col gap-3 p-12">
        <span className="text-sm opacity-75">{t('app_name')}</span>
        <p className="max-w-md text-4xl font-medium leading-tight tracking-tight text-balance">{name}</p>
        <p className="max-w-sm text-pretty opacity-80">{t('sign_in_panel')}</p>
      </div>
    </aside>
  );
}
