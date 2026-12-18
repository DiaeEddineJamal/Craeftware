/*
 * The platform's local server (server/app.ts). The session is an httpOnly cookie set from the
 * address the terminal prints; errors come back as codes the UI translates.
 */
import { useQuery } from '@tanstack/react-query';
import type { MessageKey } from '@/i18n/messages';

export class PlatformError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

export async function api<T = unknown>(path: string, o: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: o.method ?? (o.body === undefined ? 'GET' : 'POST'),
      headers: o.body === undefined ? undefined : { 'content-type': 'application/json' },
      body: o.body === undefined ? undefined : JSON.stringify(o.body),
      credentials: 'same-origin',
    });
  } catch {
    throw new PlatformError(0, 'network');
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new PlatformError(res.status, String(json.error ?? 'server'));
  return json as T;
}

/** The message for an error from api(). */
export const errorKey = (e: unknown): MessageKey => {
  const code = e instanceof PlatformError ? e.code : 'server';
  const key = `error_${code}`;
  return (
    [
      'error_not_a_project',
      'error_folder_absolute',
      'error_url_invalid',
      'error_project_unknown',
      'error_network',
    ].includes(key)
      ? key
      : 'error_server'
  ) as MessageKey;
};

export type Stacks = { backend: string; frontend: string };
export type ProjectSummary = {
  id: string;
  path: string;
  found: boolean;
  name: string;
  frescokit: string | null;
  packages: Record<string, string>;
  stacks: Stacks;
  installed: boolean;
  git: { branch: string | null; changes: number; lastCommit: { date: string; subject: string } | null } | null;
  core: { intact: boolean; problems: { file: string; problem: string }[] };
  upgrade: { available: boolean; packages: Record<string, { from: string; to: string }> };
  health: { url: string; ok: boolean; status: number | null } | null;
};
export type Session = { frescokit: string; projectsDir: string };

export const useSession = () =>
  useQuery({ queryKey: ['session'], queryFn: () => api<Session>('/api/session'), retry: false });
export const useProjects = () =>
  useQuery({ queryKey: ['projects'], queryFn: () => api<ProjectSummary[]>('/api/projects') });
