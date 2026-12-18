import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, SESSION_LOST, setApiLocale } from './client';

const reply = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));

afterEach(() => vi.unstubAllGlobals());

describe('api client', () => {
  it('sends the interface language and the cookie, and parses JSON', async () => {
    const f = reply(200, { ok: true });
    vi.stubGlobal('fetch', f);
    setApiLocale('ar');
    expect(await api('/api/admin/stats')).toEqual({ ok: true });
    const [, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.credentials).toBe('same-origin');
    expect((init.headers as Record<string, string>)['Accept-Language']).toBe('ar');
  });

  it('turns an error answer into an ApiError with its message, code and fields', async () => {
    vi.stubGlobal('fetch', reply(400, { error: 'Code incorrect', code: 'wrong_code', fields: { email: 'x' } }));
    const e = (await api('/api/auth/otp/verify', { body: {} }).catch((x) => x)) as ApiError;
    expect(e).toBeInstanceOf(ApiError);
    expect(e).toMatchObject({ message: 'Code incorrect', status: 400, code: 'wrong_code', fields: { email: 'x' } });
  });

  it('announces a lost session, except while signing in or checking who is signed in', async () => {
    const lost = vi.fn();
    window.addEventListener(SESSION_LOST, lost);
    vi.stubGlobal('fetch', reply(401, { error: 'expired' }));
    await api('/api/admin/stats').catch(() => {});
    await api('/api/auth/login', { body: {} }).catch(() => {});
    await api('/api/auth/me').catch(() => {});
    expect(lost).toHaveBeenCalledTimes(1);
    window.removeEventListener(SESSION_LOST, lost);
  });

  it('reports an unreachable server as a network error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    expect(await api('/api/health').catch((e) => e.code)).toBe('network');
  });
});
