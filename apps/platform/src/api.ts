/*
 * The platform's local server (server/app.ts). The session is an httpOnly cookie set from the
 * address the terminal prints; errors come back as codes the UI translates.
 */
import { useQuery } from '@tanstack/react-query';
import { messages, type MessageKey } from '@/i18n/messages';

export class PlatformError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    /** The rest of the error's answer (a module's problems, for example). */
    readonly details: Record<string, any> = {},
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
  if (!res.ok) throw new PlatformError(res.status, String(json.error ?? 'server'), json);
  return json as T;
}

/**
 * How many conversations have an AI at work (D202). None when the server is gone; one that does not answer in time is
 * busy, with work it may be doing.
 */
export async function atWork(): Promise<number> {
  const late = new Promise<number>((resolve) => setTimeout(() => resolve(1), 4000));
  const said = api<{ ais: number }>('/api/working').then(
    (r) => r.ais,
    () => 0,
  );
  return Promise.race([said, late]);
}

/** Sends a file as the request body (a project's .zip, D108), with the same errors as api(). */
export const upload = <T = unknown>(path: string, file: File) => send<T>(path, file, file.type || 'application/zip');

/**
 * Sends bytes the page already holds, as nothing in particular: a page of another local address can't send that
 * type without being asked first, which the server counts on (D167).
 */
export const uploadBytes = <T = unknown>(path: string, bytes: Uint8Array) =>
  send<T>(path, new Blob([bytes as Uint8Array<ArrayBuffer>]), 'application/octet-stream');

async function send<T>(path: string, body: Blob, type: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': type },
      body,
      credentials: 'same-origin',
    });
  } catch {
    throw new PlatformError(0, 'network');
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new PlatformError(res.status, String(json.error ?? 'server'), json);
  return json as T;
}

/** The message for an error from api(): its own when the catalogue has one. */
export const errorKey = (e: unknown): MessageKey => {
  const key = `error_${e instanceof PlatformError ? e.code : 'server'}`;
  return (key in messages ? key : 'error_server') as MessageKey;
};

/** A project being created or installed (server/installs.ts). */
export type InstallState = 'creating' | 'not_created' | 'running' | 'stopped' | 'failed' | 'interrupted' | 'done';

export type Stacks = { backend: string; frontend: string };
export type ProjectSummary = {
  id: string;
  path: string;
  /** A Craeftware template project, or a project from scratch that only Forge works on (D126). */
  kind: 'template' | 'scratch';
  found: boolean;
  name: string;
  craeftware: string | null;
  packages: Record<string, string>;
  stacks: Stacks;
  installed: boolean;
  git: { branch: string | null; changes: number; lastCommit: { date: string; subject: string } | null } | null;
  /** Git had not answered yet: `git` is what was last known, or null. */
  gitSlow?: true;
  /** Its install is under way or has not ended well. */
  install?: InstallState | null;
  core: { intact: boolean; problems: { file: string; problem: string }[] };
  upgrade: { available: boolean; packages: Record<string, { from: string; to: string }> };
  health: {
    url: string;
    ok: boolean;
    status: number | null;
    /** What is deployed, from the project's health check (D84); null when it doesn't say. */
    version: { app?: string; craeftware?: string } | null;
  } | null;
};
/** Where a project opens (D126): Forge for a project from scratch, its workspace for a template one. */
export const projectHome = (p: Pick<ProjectSummary, 'id' | 'kind'>) =>
  p.kind === 'scratch' ? `/atelier/${p.id}` : `/projects/${p.id}`;

export type Session = {
  craeftware: string;
  projectsDir: string;
  desktop?: boolean;
  /** Whether the first-launch onboarding is done (D114). */
  setup?: boolean;
  platform?: string;
};

export const useSession = () =>
  useQuery({ queryKey: ['session'], queryFn: () => api<Session>('/api/session'), retry: false });
export const useProjects = () =>
  useQuery({
    queryKey: ['projects'],
    queryFn: () => api<ProjectSummary[]>('/api/projects'),
    // asked again while something of it is still to come
    refetchInterval: (q) =>
      q.state.data?.some((p) => p.gitSlow || p.install === 'creating' || p.install === 'running') ? 4000 : false,
  });
