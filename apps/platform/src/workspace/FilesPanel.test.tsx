/* The files beside a conversation (D188): opened from a name, edited, and never written over what changed. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ReplyMarkdown } from '@frescokit/ui/agents/reply-markdown';
import { newQueryClient, Providers } from '@/App';
import { FilesProvider } from './FileName';
import { FilesPanel, type AskedFile } from './FilesPanel';
import { readDraft } from './drafts';

// Monaco has its own page to draw in; a text box stands for it
vi.mock('./FileEditor', () => ({
  default: (p: { value: string; readOnly?: string; line?: { number: number }; onChange(v: string): void }) => (
    <textarea
      aria-label="editor"
      data-line={p.line?.number}
      readOnly={!!p.readOnly}
      value={p.value}
      onChange={(e) => p.onChange(e.target.value)}
    />
  ),
}));

const labels = { code: 'Code', writing: 'Writing', ready: 'Ready', copy: 'Copy', copied: 'Copied' };
let disk: Record<string, { content: string; version: string; locked?: string }>;
let sent: { url: string; method: string; body: any }[];
let n = 0;
beforeEach(() => {
  localStorage.setItem('fk-platform-locale', 'en');
  sent = [];
  disk = { 'src/a.ts': { content: 'one', version: 'v1' }, 'src/b.ts': { content: 'two', version: 'w1' } };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      if (method !== 'GET') sent.push({ url, method, body });
      const json = (b: unknown, status = 200) =>
        new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
      if (url === '/api/editor') return json({ name: 'Cursor' });
      if (url.includes('/file/open')) return json({ ok: true });
      if (method === 'PUT') {
        const f = disk[body.path]!;
        if (f.version !== body.version) return json({ error: 'file_changed' }, 409);
        disk[body.path] = { content: body.content, version: `${f.version}+` };
        return json({ path: body.path, where: 'copy', locked: null, kind: 'text', ...disk[body.path] });
      }
      const [path, line] = decodeURIComponent(/path=([^&]*)/.exec(url)?.[1] ?? '').split(':');
      if (path === 'page.ts') return json({ choices: ['src/a.ts', 'src/b.ts'] });
      const f = disk[path!];
      if (!f) return json({ error: 'file_unknown' }, 404);
      return json({ path, where: 'copy', locked: null, kind: 'text', line: line ? Number(line) : undefined, ...f });
    }),
  );
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

function Page({ text, cid }: { text: string; cid: string }) {
  const [asked, setAsked] = useState<AskedFile | null>(null);
  return (
    <FilesProvider projectId="p" cid={cid} onOpen={(name) => setAsked({ name, at: ++n })}>
      <ReplyMarkdown text={text} labels={labels} />
      <FilesPanel projectId="p" cid={cid} asked={asked} onAsked={() => setAsked(null)} onClose={() => {}} />
    </FilesProvider>
  );
}
/** Each test its own conversation: what one leaves open stays with it. */
const show = (text: string, cid = `c${++n}`) => {
  const client = newQueryClient();
  const page = render(
    <Providers client={client}>
      <Page text={text} cid={cid} />
    </Providers>,
  );
  return { ...page, client, cid };
};
const editor = async () => (await screen.findByRole('textbox', { name: 'editor' })) as HTMLTextAreaElement;

it('opens the files a reply names, at their line, and leaves other code as it is', async () => {
  show('See `src/a.ts:12`, [the page](C:/copies/src/b.ts#L4), `npm test` and [docs](https://x.dev/a.ts).');
  expect(screen.queryByRole('button', { name: /npm test/ })).toBeNull();
  expect(screen.getByRole('link', { name: 'docs' }).getAttribute('href')).toBe('https://x.dev/a.ts');
  expect(screen.getByRole('button', { name: 'the page' }).title).toBe('Open C:/copies/src/b.ts:4');
  fireEvent.click(screen.getByRole('button', { name: 'src/a.ts:12' }));
  const box = await editor();
  expect(box.value).toBe('one');
  expect(box.dataset.line).toBe('12');
  expect(screen.getByText('AI’s copy')).toBeTruthy();
});

it('knows a file among plain words, and leaves the rest alone', () => {
  show(
    'At index.html:9, in src/b/page.test.ts and package.json. Node.js and Next.js run e.g. v1.2.3 of a.b.c, https://x.dev/lib/a.js, me@x.dev/a.ts, **App.tsx**.',
  );
  expect(screen.getAllByRole('button', { name: /\.\w/ }).map((x) => x.textContent)).toEqual([
    ...['index.html:9', 'src/b/page.test.ts', 'package.json', 'App.tsx'],
  ]);
});

it('asks which one when a name can mean several', async () => {
  show('In `page.ts`.');
  fireEvent.click(screen.getByRole('button', { name: 'page.ts' }));
  expect(await screen.findByText('Several files have that name. Which one?')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'src/b.ts' }));
  expect((await editor()).value).toBe('two');
});

it('does not take a new version of the file for something typed', async () => {
  const { client, cid } = show('`src/a.ts`');
  fireEvent.click(screen.getByRole('button', { name: 'src/a.ts' }));
  const box = await editor();
  // the AI writes it; the editor is given the new text and tells of it, as Monaco does, before the page knows
  const key = client
    .getQueryCache()
    .findAll()
    .find((q) => JSON.stringify(q.queryKey).includes('src/a.ts'))!.queryKey;
  const file = client.getQueryData<object>(key)!;
  client.setQueryData(key, { ...file, content: 'by the AI', version: 'v2', locked: 'busy' });
  fireEvent.change(box, { target: { value: 'by the AI' } });
  client.setQueryData(key, { ...file, content: 'by the AI', version: 'v2' });
  await waitFor(async () => expect((await editor()).value).toBe('by the AI'));
  expect(screen.queryByRole('img', { name: 'Not saved yet' })).toBeNull();
  expect(cid).toBeTruthy();
});

it('saves what was typed, over what it was typed on', async () => {
  const { cid } = show('`src/a.ts`');
  fireEvent.click(screen.getByRole('button', { name: 'src/a.ts' }));
  const save = await screen.findByRole('button', { name: 'Save' });
  expect((save as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(await editor(), { target: { value: 'mine' } });
  expect(screen.getByRole('img', { name: 'Not saved yet' })).toBeTruthy();
  fireEvent.click(save);
  await waitFor(() => expect(screen.queryByRole('img', { name: 'Not saved yet' })).toBeNull());
  expect(sent.at(-1)).toMatchObject({
    body: { path: 'src/a.ts', content: 'mine', version: 'v1', conversation: cid, where: 'copy' },
  });
});

it('keeps what was typed when the file changes meanwhile, and asks', async () => {
  const { client, cid } = show('`src/a.ts`');
  fireEvent.click(screen.getByRole('button', { name: 'src/a.ts' }));
  fireEvent.change(await editor(), { target: { value: 'mine' } });
  disk['src/a.ts'] = { content: 'the AI’s', version: 'v2' };
  await client.invalidateQueries({ queryKey: ['atelier-file'] });
  const alert = within(await screen.findByRole('alert'));
  expect((await editor()).value).toBe('mine');
  expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
  // another conversation and back: still there
  cleanup();
  show('`src/a.ts`', cid);
  expect((await editor()).value).toBe('mine');
  void alert;
  fireEvent.click(within(await screen.findByRole('alert')).getByRole('button', { name: 'Keep mine' }));
  await waitFor(() => expect(disk['src/a.ts']!.content).toBe('mine'));
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
});

it('takes the new version when asked, and reads only while the AI works', async () => {
  const { client } = show('`src/a.ts`');
  fireEvent.click(screen.getByRole('button', { name: 'src/a.ts' }));
  fireEvent.change(await editor(), { target: { value: 'mine' } });
  disk['src/a.ts'] = { content: 'the AI’s', version: 'v2', locked: 'busy' };
  await client.invalidateQueries({ queryKey: ['atelier-file'] });
  const alert = within(await screen.findByRole('alert'));
  expect(alert.queryByRole('button', { name: 'Keep mine' })).toBeNull();
  fireEvent.click(alert.getByRole('button', { name: 'Take the new version' }));
  expect((await editor()).value).toBe('the AI’s');
  expect((await editor()).readOnly).toBe(true);
  expect(screen.getByText('Read only')).toBeTruthy();
});

it('offers the person’s editor, the folder and the message on a right-click', async () => {
  const { cid } = show('`src/a.ts:3`');
  fireEvent.contextMenu(screen.getByRole('button', { name: 'src/a.ts:3' }));
  const menu = await screen.findByRole('menu');
  await within(menu).findByRole('menuitem', { name: 'Open in Cursor' });
  expect(
    within(menu)
      .getAllByRole('menuitem')
      .map((x) => x.textContent),
  ).toEqual(['Open', 'Open in Cursor', 'Show in its folder', 'Copy the path', 'Add to the message']);
  fireEvent.click(within(menu).getByRole('menuitem', { name: 'Open in Cursor' }));
  await waitFor(() => expect(sent.at(-1)?.body).toEqual({ path: 'src/a.ts:3', conversation: cid, in: 'editor' }));
  fireEvent.contextMenu(screen.getByRole('button', { name: 'src/a.ts:3' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Add to the message' }));
  expect(readDraft(`p:${cid}`).text).toBe('@src/a.ts ');
});
