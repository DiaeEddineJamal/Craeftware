/*
 * A forgotten password, and an invitation: asking for the link, then choosing the password behind it.
 * What the link holds is after `#`: it is read once and taken off the address, so it stays neither in the
 * history nor in a copied address. Neither page signs in: the person does it after, with their code.
 */
import { CheckCircle, EnvelopeSimple, LinkBreak } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { api, ApiError } from '@/api/client';
import { useI18n } from '@/i18n/i18n';
import { Button } from '@craeftware/ui/button';
import { Input } from '@craeftware/ui/input';
import { Label } from '@craeftware/ui/label';
import { Loader } from '@craeftware/ui/loader';
import { PasswordInput } from '@craeftware/ui/rare/password-input';
import { AuthPage, TALL } from './AuthPage';

const errorText = (e: unknown, fallback: string) => (e instanceof ApiError && e.message ? e.message : fallback);

function Head({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      {icon ? <span className="mb-2 text-muted-foreground [&_svg]:size-7">{icon}</span> : null}
      <h1 className="text-2xl font-medium tracking-tight">{title}</h1>
      {children ? <p className="text-pretty text-muted-foreground">{children}</p> : null}
    </div>
  );
}

const Problem = ({ children }: { children: string }) =>
  children ? (
    <p role="alert" className="text-sm text-destructive">
      {children}
    </p>
  ) : null;

function ToSignIn({ main = false }: { main?: boolean }) {
  const { t } = useI18n();
  return main ? (
    <Button asChild size="lg" className="h-10">
      <Link to="/sign-in">{t('sign_in_title')}</Link>
    </Button>
  ) : (
    <Button asChild variant="link" className="h-auto self-center px-0 text-muted-foreground">
      <Link to="/sign-in">{t('back_to_sign_in')}</Link>
    </Button>
  );
}

export function ForgotPassword() {
  const { t } = useI18n();
  const options = useQuery({ queryKey: ['auth-options'], queryFn: () => api<{ reset: boolean }>('/api/auth/options') });
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function ask(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      setSent((await api<{ message: string }>('/api/auth/password/forgot', { body: { email } })).message);
    } catch (x) {
      setError(errorText(x, t('error_network')));
    } finally {
      setBusy(false);
    }
  }

  if (options.isPending) return <Loader fullscreen />;
  return (
    <AuthPage>
      {options.data?.reset === false ? (
        <div className="flex flex-col gap-6">
          <Head title={t('forgot_title')}>{t('forgot_unavailable')}</Head>
          <ToSignIn main />
        </div>
      ) : sent ? (
        <div className="flex flex-col gap-6" role="status">
          <Head icon={<EnvelopeSimple />} title={t('code_title')}>
            {sent}
          </Head>
          <p className="text-sm text-muted-foreground">{t('forgot_sent_note')}</p>
          <ToSignIn main />
        </div>
      ) : (
        <form onSubmit={ask} className="flex flex-col gap-6" noValidate>
          <Head title={t('forgot_title')}>{t('forgot_lead')}</Head>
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
          <Problem>{error}</Problem>
          <Button type="submit" size="lg" className="h-10" disabled={busy || !/^\S+@\S+$/.test(email.trim())}>
            {t('forgot_send')}
          </Button>
          <ToSignIn />
        </form>
      )}
    </AuthPage>
  );
}

/** The link's secret, once: it leaves the address as soon as it is read. */
function useLinkToken() {
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '');
  useEffect(() => {
    if (window.location.hash)
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  }, []);
  return token;
}

export function ChoosePassword({ kind }: { kind: 'reset' | 'invitation' }) {
  const { t } = useI18n();
  const invited = kind === 'invitation';
  const token = useLinkToken();
  const link = useQuery({
    queryKey: ['account-link', kind, token],
    queryFn: () =>
      api<{ email: string; name?: string }>(invited ? '/api/auth/invitation/check' : '/api/auth/password/check', {
        body: { token },
      }),
    retry: false,
    staleTime: Infinity,
  });
  const [name, setName] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<'form' | 'done' | 'gone'>('form');

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (invited)
        await api('/api/auth/invitation/accept', { body: { token, name: name ?? link.data?.name ?? '', password } });
      else await api('/api/auth/password/reset', { body: { token, password } });
      setState('done');
    } catch (x) {
      if (x instanceof ApiError && x.code === 'link_invalid') setState('gone');
      else setError(errorText(x, t('error_network')));
    } finally {
      setBusy(false);
    }
  }

  if (link.isPending) return <Loader fullscreen />;
  if (state === 'done')
    return (
      <AuthPage>
        <div className="flex flex-col gap-6" role="status">
          <Head icon={<CheckCircle />} title={invited ? t('invite_done_title') : t('reset_done_title')}>
            {invited ? t('invite_done_lead') : t('reset_done_lead')}
          </Head>
          <ToSignIn main />
        </div>
      </AuthPage>
    );
  if (state === 'gone' || !link.data) {
    const network = link.error instanceof ApiError && link.error.code !== 'link_invalid';
    return (
      <AuthPage>
        <div className="flex flex-col gap-6">
          <Head icon={<LinkBreak />} title={network ? t('page_error_title') : t('link_gone_title')}>
            {network
              ? errorText(link.error, t('error_network'))
              : invited
                ? t('invite_gone_lead')
                : t('reset_gone_lead')}
          </Head>
          {network ? (
            <Button size="lg" className="h-10" onClick={() => void link.refetch()}>
              {t('retry')}
            </Button>
          ) : invited ? null : (
            <Button asChild size="lg" className="h-10">
              <Link to="/forgot">{t('forgot_again')}</Link>
            </Button>
          )}
          <ToSignIn />
        </div>
      </AuthPage>
    );
  }
  return (
    <AuthPage>
      <form onSubmit={save} className="flex flex-col gap-6" noValidate>
        <Head title={invited ? t('invite_title') : t('reset_title')}>
          {t(invited ? 'invite_lead' : 'reset_lead', { email: link.data.email })}
        </Head>
        <div className="grid gap-4">
          {/* tells the browser's password manager whose password this is */}
          <input type="hidden" autoComplete="username" value={link.data.email} readOnly />
          {invited ? (
            <div className="grid gap-2">
              <Label htmlFor="name">{t('your_name')}</Label>
              <Input
                id="name"
                autoComplete="name"
                dir="auto"
                maxLength={120}
                autoFocus
                fieldClassName={TALL}
                value={name ?? link.data.name ?? ''}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
          ) : null}
          <div className="grid gap-2">
            <Label htmlFor="password">{t('password_new')}</Label>
            <PasswordInput
              id="password"
              autoComplete="new-password"
              required
              autoFocus={!invited}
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
            <p className="text-xs text-muted-foreground">{t('password_rule')}</p>
          </div>
        </div>
        <Problem>{error}</Problem>
        <Button type="submit" size="lg" className="h-10" disabled={busy || Array.from(password).length < 12}>
          {invited ? t('invite_accept') : t('reset_save')}
        </Button>
      </form>
    </AuthPage>
  );
}
