/* Links to what this computer serves open in Sinopis's browser (D184); every other link stays a link. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { newQueryClient, Providers } from '@/App';
import { AttachmentsProvider } from './Attachments';
import { BrowserPanel, localVisit, parseAddress } from './Browser';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('takes local addresses only, and leaves the person their tabs', () => {
  const seen: unknown[] = [];
  const own = `http://localhost:${window.location.port || '80'}/files/a.zip`;
  const links: Record<string, string> = {
    app: 'http://localhost:8080/films?x=1#top',
    ip: 'http://127.0.0.1:5173',
    six: 'http://[::1]:5173/',
    web: 'https://example.com:8080/',
    fake: 'http://localhost.example.com:8080/',
    secure: 'https://localhost:8443/',
    file: '/api/files/a.zip',
    ...(window.location.port ? { own } : {}),
  };
  render(
    <div
      onClick={(e) => {
        seen.push(localVisit(e));
        // nothing is really opened here
        e.preventDefault();
      }}
    >
      {Object.entries(links).map(([k, href]) => (
        <a key={k} href={href} target="_blank" rel="noreferrer">
          <b>{k}</b>
        </a>
      ))}
    </div>,
  );
  for (const k of Object.keys(links)) fireEvent.click(screen.getByText(k));
  expect(seen).toEqual([
    { port: 8080, path: '/films?x=1#top' },
    { port: 5173, path: '/' },
    { port: 5173, path: '/' },
    ...Object.keys(links)
      .slice(3)
      .map(() => null),
  ]);
  seen.length = 0;
  fireEvent.click(screen.getByText('app'), { ctrlKey: true });
  fireEvent.click(screen.getByText('app'), { button: 1 });
  expect(seen.filter(Boolean)).toEqual([]);
  expect(parseAddress('localhost:3000?a=1')).toEqual({ port: 3000, path: '/?a=1' });
});

it('goes where the link says, again on a second click', async () => {
  const opened: number[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/api/previews')) opened.push(JSON.parse(String(init!.body)).port);
      const body = url.endsWith('/api/previews')
        ? { url: 'http://localhost:4999' }
        : { state: 'stopped', effective: {} };
      return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
    }),
  );
  const client = newQueryClient();
  const onVisited = vi.fn();
  const panel = (at: number) => (
    <Providers client={client}>
      <AttachmentsProvider>
        <BrowserPanel
          projectId="p1"
          scratch
          expanded={false}
          onExpand={() => {}}
          onClose={() => {}}
          visit={{ port: 8080, path: '/films', at }}
          onVisited={onVisited}
        />
      </AttachmentsProvider>
    </Providers>
  );
  const { rerender, container } = render(panel(1));
  await waitFor(() => expect(container.querySelector('iframe')?.src).toBe('http://localhost:4999/films'));
  const first = container.querySelector('iframe');
  rerender(panel(1));
  expect(opened).toEqual([8080]);
  rerender(panel(2));
  // the page is loaded again, though its address is the same
  await waitFor(() => expect(container.querySelector('iframe')).not.toBe(first));
  expect(opened).toEqual([8080, 8080]);
  // each click once: a browser opened again later does not go back there
  expect(onVisited).toHaveBeenCalledTimes(2);
});

it('tells the AI what it opened, or at once that nothing answers there', async () => {
  const answers: Record<string, { ok: boolean; data?: string; error?: string }> = {};
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const id = /browser\/results\/(\w+)$/.exec(url)?.[1];
      if (id) answers[id] = JSON.parse(String(init!.body));
      const body = url.endsWith('/api/previews')
        ? { url: 'http://localhost:4999' }
        : { state: 'stopped', effective: {} };
      return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
    }),
  );
  const client = newQueryClient();
  // the page in the frame: it says it is there, then answers the snapshot asked of it
  const page = {
    postMessage: (m: any) => m.type === 'command' && say({ type: 'result', id: m.id, ok: true, data: 'Page: /' }),
  };
  const say = (data: object) =>
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { source: 'frescokit-overlay', ...data },
        origin: 'http://localhost:4999',
        source: page,
      } as never),
    );
  const frame = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow')!;
  Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', { configurable: true, get: () => page });
  try {
    const panel = (id: string, target: string) => (
      <Providers client={client}>
        <AttachmentsProvider>
          <BrowserPanel
            projectId="p1"
            scratch
            expanded={false}
            onExpand={() => {}}
            onClose={() => {}}
            commands={[{ id, action: 'open', args: { target }, agent: 'Codex' }] as never}
          />
        </AttachmentsProvider>
      </Providers>
    );
    const { rerender, container } = render(panel('a', 'localhost:8080/'));
    await waitFor(() => expect(container.querySelector('iframe')).toBeTruthy());
    act(() => void say({ type: 'location', page: '/' }));
    await waitFor(() => expect(answers.a).toEqual({ ok: true, data: 'Opened localhost:8080/.\nPage: /' }));
    rerender(panel('b', 'localhost:8080/api'));
    await waitFor(() => expect(container.querySelector('iframe')!.src).toContain('/api'));
    fireEvent.load(container.querySelector('iframe')!);
    await waitFor(() =>
      expect(answers.b).toMatchObject({ ok: false, error: expect.stringContaining('Nothing answers') }),
    );
  } finally {
    Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', frame);
  }
});
