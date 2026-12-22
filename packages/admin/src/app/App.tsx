import { createBrowserRouter, Navigate, RouterProvider, type RouteObject } from 'react-router';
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
import { newQueryClient, Providers } from './Providers';
import { RequirePerm, RequireSession } from './session';
import { Shell } from './Shell';

const queryClient = newQueryClient();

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
