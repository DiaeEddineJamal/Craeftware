/* Annotating the browser's page (D124): the toolbar under the page drives the overlay, at the page's own
 * origin, and "Add to chat" turns the overlay's capture into an uploaded picture with its context. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newQueryClient, Providers } from '@/App';
import {
  annotationAttachment,
  annotationName,
  AttachmentCards,
  AttachmentsProvider,
  attachedFiles,
  attachmentsText,
  pngFile,
  sentAttachments,
} from './Attachments';
import { BrowserPanel } from './Browser';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const PAGE = 'http://localhost:4999';
const HEADING = { selector: '#title', tag: 'h1', text: 'Hello', html: '<h1 id="title">Hello</h1>' };

let uploads: string[] = [];
// happy-dom gives the frame no window: one that records what the panel tells it
const page = { postMessage: vi.fn() };
const frameWindow = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow');
beforeEach(() => {
  uploads = [];
  page.postMessage = vi.fn();
  Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', { configurable: true, get: () => page });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const json = (body: unknown) =>
        new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
      if (url.includes('/atelier/uploads')) {
        const name = new URL(url, 'http://x').searchParams.get('name')!;
        uploads.push(name);
        return json({ upload: `u-${name}`, name, size: (init!.body as File).size });
      }
      if (url.endsWith('/run')) return json({ state: 'running', port: 5173, url: 'http://localhost:5173' });
      if (url.endsWith('/api/previews')) return json({ url: PAGE });
      return json({});
    }),
  );
  URL.createObjectURL = () => 'blob:preview';
  URL.revokeObjectURL = () => {};
});
afterEach(() => {
  if (frameWindow) Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', frameWindow);
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('an annotation as an attachment', () => {
  it('uploads the picture and keeps the elements picked and the notes as context', async () => {
    const a = await annotationAttachment('p1', {
      image: PNG,
      whole: true,
      page: '/admin/news?x=1',
      elements: [HEADING],
      notes: ['Bigger'],
    });
    expect(uploads).toEqual(['annotated-admin-news.png']);
    expect(a).toMatchObject({
      kind: 'annotation',
      name: 'annotated-admin-news.png',
      upload: 'u-annotated-admin-news.png',
      preview: 'blob:preview',
      elements: [HEADING],
      notes: ['Bigger'],
    });
    expect(attachedFiles([a])).toEqual(['u-annotated-admin-news.png']);
    expect(sentAttachments([a])).toEqual([
      { upload: 'u-annotated-admin-news.png', name: 'annotated-admin-news.png', size: 8, preview: 'blob:preview' },
    ]);
    const text = attachmentsText([a]);
    expect(text).toContain('annotated the page /admin/news?x=1');
    expect(text).toContain('annotated-admin-news.png shows what they saw, with their drawing on it');
    expect(text).toContain('Notes written on it: "Bigger".');
    expect(text).toContain('numbered as on the picture:\n1. #title (<h1>, text: "Hello")');
  });

  it('says when only the drawing could be captured, and takes nothing but a PNG', async () => {
    const a = await annotationAttachment('p1', { image: PNG, whole: false, page: '/', elements: [], notes: [] });
    expect(attachmentsText([a])).toContain('annotated-page.png shows their drawing only');
    expect(() => pngFile('data:text/html;base64,PGI+', 'x.png')).toThrow();
    expect(pngFile(PNG, 'x.png').type).toBe('image/png');
    expect(annotationName('/a b/c')).toBe('annotated-a-b-c.png');
  });
});

describe('the annotation toolbar', () => {
  async function mount() {
    localStorage.setItem('fk-platform-locale', 'en');
    render(
      <Providers client={newQueryClient()}>
        <AttachmentsProvider>
          <BrowserPanel projectId="p1" expanded={false} onExpand={() => {}} onClose={() => {}} />
          <AttachmentCards onOpen={() => {}} />
        </AttachmentsProvider>
      </Providers>,
    );
    await screen.findByTitle('Browser');
    const win = page;
    const told: { data: Record<string, unknown>; origin: string }[] = [];
    page.postMessage = vi.fn((data: Record<string, unknown>, origin: string) => told.push({ data, origin }));
    /** A message from the page's overlay. */
    const from = (data: Record<string, unknown>, origin = PAGE, source: unknown = win) =>
      act(() => {
        window.dispatchEvent(
          new MessageEvent('message', { data: { source: 'frescokit-overlay', ...data }, origin, source } as never),
        );
      });
    return { told, from };
  }

  it('opens on the page with the chosen tool, and tells the overlay only at the page’s origin', async () => {
    const { told } = await mount();
    expect(screen.queryByRole('toolbar')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Annotate the page' }));
    const bar = screen.getByRole('toolbar', { name: 'Annotation tools' });
    expect(told.every((m) => m.origin === PAGE)).toBe(true);
    expect(told.map((m) => m.data)).toEqual([
      { source: 'frescokit-atelier', type: 'mode', mode: 'annotate', labels: { text: 'Type a note' } },
      { source: 'frescokit-atelier', type: 'tool', tool: 'pen' },
      { source: 'frescokit-atelier', type: 'style', color: '#e5383b', width: 4 },
    ]);
    expect(screen.getByRole('button', { name: 'Pen' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Rectangle' }));
    expect(told.at(-1)!.data).toMatchObject({ type: 'tool', tool: 'rect' });
    for (const name of ['Select', 'Ellipse', 'Arrow', 'Text', 'Colour: Red', 'Stroke width: Medium'])
      expect(screen.getByRole('button', { name })).toBeTruthy();
    // nothing drawn yet: nothing to undo, delete or add
    for (const name of ['Undo', 'Redo', 'Delete the selection, or everything', 'Add to chat'])
      expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Close the annotations' }));
    expect(told.at(-1)!.data).toMatchObject({ type: 'mode', mode: 'off' });
    expect(bar.isConnected).toBe(false);
  });

  it('follows what the page holds, ignores other senders, and closes when the page asks', async () => {
    const { from } = await mount();
    fireEvent.click(screen.getByRole('button', { name: 'Pick an element' }));
    from({ type: 'annotation', canUndo: true, canRedo: false, count: 2, selected: false }, 'http://localhost:1');
    expect((screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement).disabled).toBe(true);
    from({ type: 'annotation', canUndo: true, canRedo: false, count: 2, selected: false }, PAGE, window);
    expect((screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement).disabled).toBe(true);
    from({ type: 'annotation', canUndo: true, canRedo: false, count: 2, selected: false });
    expect((screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole('button', { name: 'Add to chat' }) as HTMLButtonElement).disabled).toBe(false);
    from({ type: 'close' });
    expect(screen.queryByRole('toolbar')).toBeNull();
  });

  it('adds the captured page to the chat as a picture with its context', async () => {
    const { told, from } = await mount();
    fireEvent.click(screen.getByRole('button', { name: 'Annotate the page' }));
    from({ type: 'annotation', canUndo: true, canRedo: false, count: 1, selected: false });
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(told.at(-1)!.data).toMatchObject({ type: 'edit', cmd: 'undo' });
    fireEvent.click(screen.getByRole('button', { name: 'Add to chat' }));
    await waitFor(() => expect(told.at(-1)!.data).toMatchObject({ type: 'capture' }));
    const id = told.at(-1)!.data.id;
    from({ type: 'capture', id, ok: true, image: PNG, whole: true, page: '/admin/', elements: [HEADING], notes: [] });
    // the picture shows above the message box, and the layer closes
    expect(await screen.findByRole('img', { name: 'annotated-admin.png' })).toBeTruthy();
    expect(uploads).toEqual(['annotated-admin.png']);
    await waitFor(() => expect(screen.queryByRole('toolbar')).toBeNull());
    expect(told.at(-1)!.data).toMatchObject({ type: 'mode', mode: 'off' });
  });
});

describe('the browser of a project from scratch (D126)', () => {
  it('never asks for the run, offers no back office, and tells the AI it has none', async () => {
    localStorage.setItem('fk-platform-locale', 'en');
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push(`${init?.method ?? 'GET'} ${url}`);
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }),
    );
    const handled: string[] = [];
    render(
      <Providers client={newQueryClient()}>
        <AttachmentsProvider>
          <BrowserPanel
            projectId="s1"
            scratch
            expanded={false}
            onExpand={() => {}}
            onClose={() => {}}
            commands={[{ id: 'c1', action: 'open', args: { target: 'backoffice' }, agent: 'claude' } as never]}
            onHandled={(id) => handled.push(id)}
          />
        </AttachmentsProvider>
      </Providers>,
    );
    expect(await screen.findByText('Type the local address of a server started in the terminal.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Servers' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Run the project' })).toBeNull();
    await waitFor(() => expect(handled).toEqual(['c1']));
    const answer = (
      vi.mocked(fetch).mock.calls.find(([u]) => String(u).includes('/browser/results/c1'))![1] as RequestInit
    ).body;
    expect(JSON.parse(String(answer))).toMatchObject({ ok: false, error: expect.stringContaining('no back office') });
    expect(calls.some((c) => c.endsWith('/run') || c.includes('/run/'))).toBe(false);
  });
});

describe('the browser of a project from scratch with its dev command (D135)', () => {
  it('runs the dev server like a template’s run, and opens its address once it answers', async () => {
    localStorage.setItem('fk-platform-locale', 'en');
    const calls: string[] = [];
    let state = 'stopped';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push(`${init?.method ?? 'GET'} ${url}`);
        const json = (body: unknown) =>
          new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
        if (url.startsWith('/api/forge/settings'))
          return json({ effective: { devCommand: 'npm run dev', devUrl: 'http://localhost:5173/app' } });
        if (url.endsWith('/run') && init?.method === 'POST') state = 'running';
        if (url.endsWith('/run'))
          return json({
            state,
            port: state === 'running' ? 5173 : null,
            url: state === 'running' ? 'http://localhost:5173/app' : null,
          });
        if (url.endsWith('/api/previews')) return json({ url: PAGE });
        return json({});
      }),
    );
    render(
      <Providers client={newQueryClient()}>
        <AttachmentsProvider>
          <BrowserPanel projectId="s1" scratch expanded={false} onExpand={() => {}} onClose={() => {}} />
        </AttachmentsProvider>
      </Providers>,
    );
    expect(await screen.findByText('Run the project to start its dev server and open it here.')).toBeTruthy();
    expect(screen.getByText('npm run dev · http://localhost:5173/app')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Servers' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Run the project' }));
    await waitFor(() => expect(calls).toContain('POST /api/projects/s1/run'));
    // once it answers: its own address in the browser
    const frame = (await screen.findByTitle('Browser')) as HTMLIFrameElement;
    expect(frame.getAttribute('src')).toBe(`${PAGE}/app`);
    expect((screen.getByRole('textbox', { name: 'Local address' }) as HTMLInputElement).value).toBe(
      'localhost:5173/app',
    );
  });
});
