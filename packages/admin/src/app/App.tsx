import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Direction } from 'radix-ui';
import { BrowserRouter, Route, Routes } from 'react-router';
import { I18nProvider, useI18n } from '@/i18n/i18n';
import { ThemeProvider } from '@/theme/theme';
import { Toaster } from '@/ui/base/sonner';
import { TooltipProvider } from '@/ui/base/tooltip';
import { Account } from '@/screens/Account';
import { Dashboard } from '@/screens/Dashboard';
import { NotFound, Soon } from '@/screens/Soon';
import { SignIn } from '@/screens/SignIn';
import { Kit } from './Kit';
import { RequireSession } from './session';
import { Shell } from './Shell';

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
            element={
              <RequireSession>
                <Shell />
              </RequireSession>
            }
          >
            <Route index element={<Dashboard />} />
            <Route path="account" element={<Account />} />
            {[
              'pages/*',
              'custom-pages/*',
              'collections/*',
              'settings/*',
              'media',
              'submissions',
              'privacy/*',
              'team',
              'activity',
            ].map((path) => (
              <Route key={path} path={path} element={<Soon />} />
            ))}
            <Route path="*" element={<NotFound />} />
          </Route>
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
