import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { Direction } from 'radix-ui';
import { SoundProvider } from '@frescokit/ui/lib/sound';
import { createBrowserRouter, Navigate, RouterProvider, type RouteObject } from 'react-router';
import { I18nProvider, useI18n } from '@/i18n/i18n';
import { KitLocale } from '@frescokit/ui/kit';
import { ThemeProvider } from '@frescokit/ui/theme/theme';
import { Toaster } from '@frescokit/ui/toast';
import { TooltipProvider } from '@frescokit/ui/tooltip';
import { Account } from '@/screens/Account';
import { CollectionItem, CollectionList } from '@/screens/Collections';
import { Bin } from '@/screens/Bin';
import { ChoosePassword, ForgotPassword } from '@/screens/ChoosePassword';
import { Dashboard } from '@/screens/Dashboard';
import { MediaLibrary } from '@/screens/Media';
import { Activity } from '@/screens/Activity';
import { Privacy } from '@/screens/Privacy';
import { Submissions } from '@/screens/Submissions';
import { Team } from '@/screens/Team';
import { CustomPageEditor } from '@/screens/CustomPages';
import { PageBlocksEditor } from '@/screens/PageBlocks';
import { NotFound } from '@/screens/Soon';
import { PageEditor, PagesList } from '@/screens/Pages';
import { SettingsEditor } from '@/screens/Settings';
import { SignIn } from '@/screens/SignIn';
import { pageLook } from './look';
import { RequirePerm, RequireSession } from './session';
import { Shell } from './Shell';

export const newQueryClient = () =>
  new QueryClient({
    defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 30_000 } },
  });
const queryClient = newQueryClient();

/** Everything around the screens: data, language, theme, direction, tooltips, toasts. */
export function Providers({ client, children }: { client: QueryClient; children: React.ReactNode }) {
  const look = pageLook();
  return (
    <QueryClientProvider client={client}>
      <I18nProvider>
        <ThemeProvider storageKey="fk-admin-theme" accent={look?.primary} defaultMode={look?.theme}>
          <RadixDirection>
            {/* BRIEF §4.3: the first tooltip waits, the next ones open at once; no sounds in a back office */}
            <MotionConfig reducedMotion="user">
              <SoundProvider enabled={false}>
                <Kit>
                  <TooltipProvider delay={500} skipDelay={400}>
                    {children}
                    <Toaster />
                  </TooltipProvider>
                </Kit>
              </SoundProvider>
            </MotionConfig>
          </RadixDirection>
        </ThemeProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}

/** Every screen. A data router, so editors can hold the user back from leaving unsaved work. */
export const routes: RouteObject[] = [
  { path: 'sign-in', element: <SignIn /> },
  { path: 'forgot', element: <ForgotPassword /> },
  // the key: following an invitation's link after a reset's starts afresh
  { path: 'reset', element: <ChoosePassword key="reset" kind="reset" /> },
  { path: 'invitation', element: <ChoosePassword key="invitation" kind="invitation" /> },
  {
    element: (
      <RequireSession>
        <Shell />
      </RequireSession>
    ),
    children: [
      { index: true, element: <Dashboard /> },
      { path: 'account', element: <Account /> },
      { path: 'pages', element: <PagesList /> },
      { path: 'pages/:slug', element: <PageEditor /> },
      { path: 'pages/:slug/blocks', element: <PageBlocksEditor /> },
      // built pages had their own list before
      { path: 'custom-pages', element: <Navigate to="/pages" replace /> },
      { path: 'custom-pages/:id', element: <CustomPageEditor /> },
      { path: 'settings/:key', element: <SettingsEditor /> },
      { path: 'collections/:name', element: <CollectionList /> },
      { path: 'collections/:name/:id', element: <CollectionItem /> },
      { path: 'media', element: <MediaLibrary /> },
      { path: 'bin', element: <Bin /> },
      {
        path: 'submissions',
        element: (
          <RequirePerm perm="submissions">
            <Submissions />
          </RequirePerm>
        ),
      },
      {
        path: 'privacy',
        element: (
          <RequirePerm perm="privacy">
            <Privacy />
          </RequirePerm>
        ),
      },
      {
        path: 'team',
        element: (
          <RequirePerm perm="superadmin">
            <Team />
          </RequirePerm>
        ),
      },
      {
        path: 'activity',
        element: (
          <RequirePerm perm="superadmin">
            <Activity />
          </RequirePerm>
        ),
      },
      { path: '*', element: <NotFound /> },
    ],
  },
];

let router: ReturnType<typeof createBrowserRouter> | undefined;

export function App() {
  router ??= createBrowserRouter(routes, { basename: '/admin' });
  return (
    <Providers client={queryClient}>
      <RouterProvider router={router} />
    </Providers>
  );
}

/** Radix components (tabs, menus, sliders) follow the interface direction, for layout and arrow keys. */
/** beUI's and our loader's built-in texts, in the interface language and direction. */
function Kit({ children }: { children: React.ReactNode }) {
  const { locale, dir } = useI18n();
  return (
    <KitLocale locale={locale} dir={dir}>
      {children}
    </KitLocale>
  );
}

function RadixDirection({ children }: { children: React.ReactNode }) {
  const { dir } = useI18n();
  return <Direction.Provider dir={dir}>{children}</Direction.Provider>;
}
