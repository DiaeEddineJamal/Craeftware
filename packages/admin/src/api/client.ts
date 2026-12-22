/*
 * The back office's only way to the API. The session is an httpOnly cookie on the same address
 * (DECISIONS.md D27, D28), so no token is ever handled here. The API answers errors in a language
 * the site declares (D20); the interface language is sent as Accept-Language.
 */

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** Machine-readable reason when the API gives one (`wrong_code`, `locked`, `consent_changed`…). */
    readonly code?: string,
    /** Field-level messages for forms, keyed by field name. */
    readonly fields?: Record<string, string>,
    readonly body: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

type Options = { method?: string; body?: unknown; form?: FormData; signal?: AbortSignal };

let uiLocale = 'fr';
/** Called by the i18n provider when the interface language changes. */
export const setApiLocale = (l: string) => (uiLocale = l);

/** Fired when the session is gone (expired, or the account removed): the app goes back to sign-in. */
export const SESSION_LOST = 'fk:session-lost';

export async function api<T = unknown>(path: string, o: Options = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json', 'Accept-Language': uiLocale };
  let body: BodyInit | undefined;
  if (o.form) body = o.form;
  else if (o.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(o.body);
  }
  let res: Response;
  try {
    res = await fetch(path, {
      method: o.method ?? (body ? 'POST' : 'GET'),
      headers,
      body,
      credentials: 'same-origin',
      signal: o.signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError('', 0, 'network');
  }
  const text = await res.text();
  let json: any = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = {};
  }
  if (!res.ok) {
    // signing in, and asking who is signed in, are not a lost session
    if (
      res.status === 401 &&
      !/^\/api\/auth\/(login|otp|me|options|password\/(forgot|check|reset)|invitation)\b/.test(path)
    )
      window.dispatchEvent(new Event(SESSION_LOST));
    throw new ApiError(String(json.error ?? ''), res.status, json.code, json.fields, json);
  }
  return json as T;
}
