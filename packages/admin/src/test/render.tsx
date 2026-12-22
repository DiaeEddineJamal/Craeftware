/* Test helpers: render a screen with every provider, at an address, over a mocked API. */
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { createMemoryRouter, createRoutesFromElements, Route, RouterProvider } from 'react-router';
import { vi } from 'vitest';
import { newQueryClient, Providers } from '@/app/Providers';

type Handler = (body: any, url: URL, init: RequestInit) => [number, unknown] | unknown;

/** fetch answering from a table of `METHOD /path` handlers; records every call. */
export function mockApi(routes: Record<string, Handler>) {
  const calls: { method: string; path: string; body: any }[] = [];
  const fetch = vi.fn(async (input: string, init: RequestInit = {}) => {
    const url = new URL(input, 'http://localhost');
    const method = (init.method ?? 'GET').toUpperCase();
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ method, path: url.pathname, body });
    const h = routes[`${method} ${url.pathname}`];
    if (!h) return new Response(JSON.stringify({ error: 'not mocked' }), { status: 404 });
    const out = h(body, url, init);
    const [status, json] = Array.isArray(out) && typeof out[0] === 'number' ? out : [200, out];
    return new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetch);
  return { fetch, calls };
}

export function renderAt(path: string, routes: ReactElement) {
  localStorage.setItem('fk-admin-locale', 'fr');
  return render(
    <Providers client={newQueryClient()}>
      <RouterProvider router={createMemoryRouter(createRoutesFromElements(routes), { initialEntries: [path] })} />
    </Providers>,
  );
}

export { Route };
