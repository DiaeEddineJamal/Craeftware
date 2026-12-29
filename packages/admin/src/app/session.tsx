/*
 * Who is signed in: GET /api/auth/me through the cookie. Every guarded screen waits for it.
 * A lost session (401 anywhere) sends the user back to sign-in, then to where they were.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, type ReactNode } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { api, ApiError, SESSION_LOST } from '@/api/client';
import { useI18n } from '@/i18n/i18n';
import { Loader } from '@craeftware/ui/loader';

export type Admin = {
  id: number;
  email: string;
  name: string;
  role: string;
  roleLabel: string;
  permissions: string[];
};

export const SUPERADMIN = 'superadmin';
export const can = (a: Admin | null | undefined, perm: string) =>
  !!a && (a.role === SUPERADMIN || a.permissions.includes(perm));

export function useSession() {
  return useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return (await api<{ admin: Admin }>('/api/auth/me')).admin;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 60_000,
  });
}

/** Signs out here, or (`everywhere`) ends every session of the person: that one must be known to have worked. */
export function useSignOut() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  return async (everywhere = false) => {
    if (everywhere) await api('/api/auth/logout-everywhere', { method: 'POST' });
    else await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    qc.clear();
    qc.setQueryData(['me'], null);
    navigate('/sign-in', { replace: true });
  };
}

/** Renders its children for a signed-in user, else goes to sign-in and comes back afterwards. */
export function RequireSession({ children }: { children: ReactNode }) {
  const { data, isPending } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();

  useEffect(() => {
    const lost = () => {
      qc.clear();
      qc.setQueryData(['me'], null);
      navigate(`/sign-in?expired=1&next=${encodeURIComponent(location.pathname + location.search)}`, {
        replace: true,
      });
    };
    window.addEventListener(SESSION_LOST, lost);
    return () => window.removeEventListener(SESSION_LOST, lost);
  }, [qc, navigate, location]);

  if (isPending) return <Loader fullscreen />;
  if (!data)
    return <Navigate to={`/sign-in?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  return children;
}

/** A screen only some users may open; others see "not found" (the API refuses them anyway). */
export function RequirePerm({ perm, children }: { perm: string; children: ReactNode }) {
  const { data } = useSession();
  const allowed = perm === SUPERADMIN ? data?.role === SUPERADMIN : can(data, perm);
  return allowed ? children : <NotAllowed />;
}

function NotAllowed() {
  const { t } = useI18n();
  return <p className="p-6 text-muted-foreground">{t('not_found')}</p>;
}
