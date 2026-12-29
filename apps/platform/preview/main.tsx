/*
 * The Brand tab's preview (DECISIONS.md D167): the back office's real sign-in page and shell, with the look
 * being edited, in a frame of the platform. A page of its own because that is what makes it true: the
 * colours and the font are set on <html>, sizes change with its language and the layout with its width.
 *
 * It only draws: it is inert, keeps nothing and calls nothing. What it shows comes from the Brand tab,
 * message by message.
 */
import '@/fonts.css';
import './preview.css';
import { StrictMode, useEffect, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { newQueryClient, Providers } from '@/app/Providers';
import { Shell } from '@/app/Shell';
import { useI18n } from '@/i18n/i18n';
import { messages } from '@/i18n/messages';
import { PagesList } from '@/screens/Pages';
import { SignIn } from '@/screens/SignIn';
import { useTheme } from '@craeftware/ui/theme/theme';
import { answer, answers } from './data';
import { Mail } from './Mail';
import type { PreviewReady, PreviewState, PreviewUpdate } from './protocol';

// the platform's own choices of theme and language are in this address's storage: these screens get their own
for (const name of ['localStorage', 'sessionStorage']) {
  const kept = new Map<string, string>();
  const store = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, String(v)),
    removeItem: (k: string) => void kept.delete(k),
    clear: () => kept.clear(),
    key: (i: number) => [...kept.keys()][i] ?? null,
    get length() {
      return kept.size;
    },
  };
  Object.defineProperty(window, name, { value: store, configurable: true });
}
// nothing to click, nothing to reach with Tab, and the sign-in page can't take the caret from the form
document.body.inert = true;
// a menu longer than the frame still scrolls under the wheel: what is inert doesn't by itself
window.addEventListener(
  'wheel',
  (e) => {
    for (const el of document.querySelectorAll('[data-slot="sidebar-content"]')) {
      const r = el.getBoundingClientRect();
      if (e.clientX > r.left && e.clientX < r.right) el.scrollBy({ top: e.deltaY });
    }
  },
  { passive: true },
);

let current: PreviewState;
// asked again after a while by the screens themselves: the same answers
window.fetch = async (input) => {
  const path = new URL(String(input), location.origin).pathname;
  const known: Record<string, string> = {
    '/api/auth/brand': 'brand',
    '/api/auth/me': 'me',
    '/api/admin/schema': 'schema',
    '/api/admin/stats': 'stats',
    '/api/admin/pages': 'pages',
    '/api/admin/custom-pages': 'custom-pages',
    '/api/admin/translations': 'translations',
  };
  const found = answers(current).find(([key]) => key[0] === known[path])?.[1];
  const status = found === undefined || (known[path] === 'me' && !found) ? (known[path] ? 401 : 404) : 200;
  return Response.json(known[path] === 'me' ? { admin: found } : (found ?? {}), { status });
};

/** Follows the language and the theme chosen beside the form. */
function Follow({ state, children }: { state: PreviewState; children: ReactNode }) {
  const { locale, setLocale } = useI18n();
  const { mode, setMode } = useTheme();
  useLayoutEffect(() => {
    if (locale !== state.locale) setLocale(state.locale);
    if (mode !== state.theme) setMode(state.theme);
  }, [locale, setLocale, mode, setMode, state.locale, state.theme]);
  return children;
}

/** The sign-in page with its fields filled: empty, its button waits and the client's colour is faded. */
function FilledSignIn() {
  useEffect(() => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    for (const [id, value] of [
      ['email', 'name@example.com'],
      ['password', '••••••••••••'],
    ]) {
      const input = document.getElementById(id!);
      if (!input) continue;
      set.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }, []);
  return <SignIn />;
}

function OfficeShell({ menuOpen }: { menuOpen: boolean }) {
  useEffect(() => {
    if (menuOpen) document.querySelector<HTMLElement>('header [data-slot="sidebar-trigger"]')?.click();
  }, [menuOpen]);
  return <Shell />;
}

const wide = window.matchMedia('(min-width: 1024px)');
const onWide = (f: () => void) => {
  wide.addEventListener('change', f);
  return () => wide.removeEventListener('change', f);
};

/** One of the two screens, mounted once: what changes in the look reaches it as data. */
function Screen({ state }: { state: PreviewState }) {
  const [client] = useState(() => {
    localStorage.setItem('fk-admin-locale', state.locale);
    localStorage.setItem('fk-admin-theme', state.theme);
    const c = newQueryClient();
    answer(c, state);
    return c;
  });
  const [router] = useState(() =>
    state.view === 'sign-in'
      ? createMemoryRouter([{ path: '*', element: <FilledSignIn /> }])
      : createMemoryRouter(
          [
            {
              element: <OfficeShell menuOpen={state.menuOpen} />,
              children: [{ path: '*', element: <PagesList /> }],
            },
          ],
          { initialEntries: ['/pages'] },
        ),
  );
  useLayoutEffect(() => answer(client, state), [client, state]);
  return (
    <Providers client={client} look={state.look}>
      <Follow state={state}>
        <RouterProvider router={router} />
      </Follow>
    </Providers>
  );
}

function Preview() {
  const [state, setState] = useState<PreviewState | null>(null);
  const isWide = useSyncExternalStore(onWide, () => wide.matches);
  useEffect(() => {
    const onMessage = (e: MessageEvent<PreviewUpdate>) => {
      if (e.origin !== location.origin || e.source !== window.parent || e.data?.type !== 'fk-preview') return;
      current = e.data.state;
      setState(current);
    };
    window.addEventListener('message', onMessage);
    const ready: PreviewReady = { type: 'fk-preview-ready', texts: { panel: messages.sign_in_panel } };
    window.parent.postMessage(ready, location.origin);
    return () => window.removeEventListener('message', onMessage);
  }, []);
  if (!state) return null;
  return (
    <>
      <style>{state.fontFace}</style>
      {state.view === 'email' ? (
        <Mail state={state} />
      ) : (
        // the shell decides once whether its menu starts open: again when the width says otherwise
        <Screen key={`${state.view} ${isWide} ${state.menuOpen}`} state={state} />
      )}
    </>
  );
}

createRoot(document.getElementById('app')!).render(
  <StrictMode>
    <Preview />
  </StrictMode>,
);
