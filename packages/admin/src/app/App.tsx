import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Direction } from 'radix-ui';
import { BrowserRouter, Route, Routes } from 'react-router';
import { I18nProvider, useI18n } from '@/i18n/i18n';
import { UI_LOCALES } from '@/i18n/messages';
import { ThemeProvider, useTheme, type ThemeMode } from '@/theme/theme';
import { Toaster } from '@/ui/base/sonner';
import { TooltipProvider } from '@/ui/base/tooltip';
import { Account } from '@/screens/Account';
import { SignIn } from '@/screens/SignIn';
import { Kit } from './Kit';
import { RequireSession, useSignOut } from './session';
import { useBranding } from './branding';

export const newQueryClient = () =>
  new QueryClient({
    defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 30_000 } },
  });
const queryClient = newQueryClient();

/** Everything around the screens: data, language, theme, direction, tooltips, toasts. */
export function Providers({ client, children }: { client: QueryClient; children: React.ReactNode }) {
  return (
    <QueryClientProvider client={client}>
      <I18nProvider>
        <ThemeProvider>
          <RadixDirection>
            <TooltipProvider>
              {children}
              <Toaster />
            </TooltipProvider>
          </RadixDirection>
        </ThemeProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}

export function App() {
  return (
    <Providers client={queryClient}>
      <BrowserRouter basename="/admin">
        <Routes>
          {import.meta.env.DEV ? <Route path="_kit" element={<Kit />} /> : null}
          <Route path="sign-in" element={<SignIn />} />
          <Route
            path="*"
            element={
              <RequireSession>
                <Routes>
                  <Route path="account" element={<Account />} />
                  <Route path="*" element={<Placeholder />} />
                </Routes>
              </RequireSession>
            }
          />
        </Routes>
      </BrowserRouter>
    </Providers>
  );
}

/** Radix components (tabs, menus, sliders) follow the interface direction, for layout and arrow keys. */
function RadixDirection({ children }: { children: React.ReactNode }) {
  const { dir } = useI18n();
  return <Direction.Provider dir={dir}>{children}</Direction.Provider>;
}

// TODO(frescokit): replaced by the sign-in screen and the shell (PLAN-phase-3 steps 5 and 6).
function Placeholder() {
  useBranding();
  const signOut = useSignOut();
  const { t, locale, setLocale } = useI18n();
  const { mode, setMode } = useTheme();
  return (
    <main className="mx-auto flex max-w-md flex-col gap-4 p-8">
      <h1 className="text-lg font-semibold">{t('app_name')}</h1>
      <label className="flex items-center justify-between gap-3">
        <span className="text-muted-foreground">{t('language')}</span>
        <select
          className="rounded-md border border-border bg-background px-2 py-1"
          value={locale}
          onChange={(e) => setLocale(e.target.value as typeof locale)}
        >
          {UI_LOCALES.map((l) => (
            <option key={l.code} value={l.code}>
              {l.label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center justify-between gap-3">
        <span className="text-muted-foreground">{t('theme')}</span>
        <select
          className="rounded-md border border-border bg-background px-2 py-1"
          value={mode}
          onChange={(e) => setMode(e.target.value as ThemeMode)}
        >
          <option value="system">{t('theme_system')}</option>
          <option value="light">{t('theme_light')}</option>
          <option value="dark">{t('theme_dark')}</option>
        </select>
      </label>
      <a className="underline" href="/admin/account">
        {t('account')}
      </a>
      <button className="rounded-md bg-primary px-3 py-1.5 font-medium text-primary-foreground" onClick={signOut}>
        {t('sign_out')}
      </button>
    </main>
  );
}
