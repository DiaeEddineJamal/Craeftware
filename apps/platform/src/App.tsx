/*
 * The platform's UI (DECISIONS.md D44): the same UI layer, theme and motion rules as the back office
 * (packages/ui, D49), its own languages and screens.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { Direction } from 'radix-ui';
import type { ReactNode } from 'react';
import {
  createBrowserRouter,
  Navigate,
  Outlet,
  RouterProvider,
  useLocation,
  useParams,
  type RouteObject,
} from 'react-router';
import { KitLocale } from '@craeftware/ui/kit';
import { SoundProvider } from '@craeftware/ui/lib/sound';
import { CRAEFTWARE_ACCENT } from '@craeftware/ui/theme/brand';
import { ThemeProvider } from '@craeftware/ui/theme/theme';
import { Toaster } from '@craeftware/ui/toast';
import { TooltipProvider } from '@craeftware/ui/tooltip';
import { PlatformError, useSession } from '@/api';
import { I18nProvider, useI18n } from '@/i18n/i18n';
import { AskBeforeClosing } from '@/Closing';
import { WindowControls } from '@/WindowBar';
import { AppSkeleton } from '@/Skeletons';
import { Dashboard } from '@/screens/Dashboard';
import { NewClient } from '@/screens/NewClient';
import { NewProject, ScratchForm } from '@/screens/NewProject';
import { Onboarding } from '@/screens/Onboarding';
import { Workspace } from '@/screens/Workspace';
import { AiPage } from '@/workspace/AiHelper';
import { AtelierHome } from '@/workspace/Atelier';
import { ArtifactsPage } from './workspace/Library';
import { ChatPage } from './workspace/Chat';
import { ChatMemoryPage } from './workspace/ChatMemory';
import { SpacePage, SpacesPage } from './workspace/Spaces';
import { Shell } from './Shell';

export const newQueryClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 15_000 } } });

function Kit({ children }: { children: ReactNode }) {
  const { locale, dir } = useI18n();
  return (
    <Direction.Provider dir={dir}>
      <KitLocale locale={locale} dir={dir}>
        {children}
      </KitLocale>
    </Direction.Provider>
  );
}

export function Providers({ client, children }: { client: QueryClient; children: ReactNode }) {
  return (
    <QueryClientProvider client={client}>
      <I18nProvider>
        <ThemeProvider storageKey="fk-platform-theme" accent={CRAEFTWARE_ACCENT}>
          <MotionConfig reducedMotion="user">
            {/* BRIEF §4.3: the first tooltip waits, the next ones open at once; no sounds in a tool */}
            <SoundProvider enabled={false}>
              <Kit>
                <TooltipProvider delay={500} skipDelay={400}>
                  {children}
                  <WindowControls />
                  <Toaster />
                </TooltipProvider>
              </Kit>
            </SoundProvider>
          </MotionConfig>
        </ThemeProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}

/** The UI only works with this launch's session: otherwise, say where the address is. */
export function RequireSession({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const session = useSession();
  if (session.isPending) return <AppSkeleton />;
  if (session.error) {
    const missing = session.error instanceof PlatformError && session.error.status === 401;
    return (
      <main className="mx-auto flex min-h-svh max-w-md flex-col justify-center gap-3 p-6">
        <h1 className="text-lg font-medium">{missing ? t('no_session_title') : t('error_network')}</h1>
        {missing ? <p className="text-muted-foreground">{t('no_session_text')}</p> : null}
      </main>
    );
  }
  return children;
}

/** Until the first-launch onboarding is done (D114), every address leads to it. */
export function SetupGate() {
  const session = useSession();
  const { pathname } = useLocation();
  if (session.data && !session.data.setup && pathname !== '/setup') return <Navigate to="/setup" replace />;
  return (
    <>
      <Outlet />
      <AskBeforeClosing />
    </>
  );
}

/** An old Write with AI address, in the Atelier. */
function ToAtelier() {
  const { id, cid } = useParams();
  return <Navigate to={`/atelier/${id}${cid ? `/${cid}` : ''}`} replace />;
}

export const routes: RouteObject[] = [
  {
    element: (
      <RequireSession>
        <SetupGate />
      </RequireSession>
    ),
    children: [
      // full window, without the sidebar; Settings → General → Run setup again opens it later
      { path: 'setup', element: <Onboarding /> },
      {
        element: <Shell />,
        children: [
          { index: true, element: <Dashboard /> },
          // a new project starts with a choice (D126): the template's wizard, or from scratch
          { path: 'new', element: <NewProject /> },
          { path: 'new/template', element: <NewClient /> },
          { path: 'new/scratch', element: <ScratchForm /> },
          { path: 'projects/:id', element: <Workspace /> },
          // the Atelier, the AI harness, has its own place (D115); a conversation has its own address (D105)
          { path: 'atelier', element: <AtelierHome /> },
          // Chat, with no project (D198)
          { path: 'chat', element: <ChatPage /> },
          { path: 'chat/artifacts', element: <ArtifactsPage /> },
          { path: 'chat/memory', element: <ChatMemoryPage /> },
          { path: 'chat/spaces', element: <SpacesPage /> },
          { path: 'chat/spaces/:sid', element: <SpacePage /> },
          { path: 'chat/:cid', element: <ChatPage /> },
          { path: 'atelier/:id', element: <AiPage /> },
          { path: 'atelier/:id/:cid', element: <AiPage /> },
          // where Write with AI was (D103): the same conversation in the Atelier
          { path: 'projects/:id/ai/:cid?', element: <ToAtelier /> },
        ],
      },
    ],
  },
];

const client = newQueryClient();
const router = createBrowserRouter(routes);

export function App() {
  return (
    <Providers client={client}>
      <RouterProvider router={router} />
    </Providers>
  );
}
