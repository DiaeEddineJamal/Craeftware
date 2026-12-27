/** An attached file opens from its card before it is sent, whatever it is (D201). */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { strToU8, zipSync } from 'fflate';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newQueryClient, Providers } from '@/App';
import { AttachmentCards, AttachmentsProvider, SentFiles, type Attachment } from './Attachments';
import { draftKey, updateDraft } from './drafts';
import { FileViewer } from './FileViewer';

vi.mock('./FileEditor', () => ({ default: ({ value }: { value: string }) => <pre>{value}</pre> }));

const held: Record<string, Uint8Array> = {};
beforeEach(() => {
  localStorage.setItem('fk-platform-locale', 'en');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const bytes = held[String(url).split('/').at(-1)!];
      return bytes ? new Response(bytes as BodyInit) : new Response('{"error":"not_found"}', { status: 404 });
    }),
  );
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

function Box() {
  const [open, setOpen] = useState<Attachment | null>(null);
  return (
    <AttachmentsProvider draft={draftKey('p1')}>
      <AttachmentCards onOpen={setOpen} />
      <FileViewer projectId="p1" file={open} onClose={() => setOpen(null)} />
    </AttachmentsProvider>
  );
}
async function open(name: string, bytes: Uint8Array) {
  const upload = `0000000${Object.keys(held).length % 10}-${name}`;
  held[upload] = bytes;
  render(
    <Providers client={newQueryClient()}>
      <Box />
    </Providers>,
  );
  act(() =>
    updateDraft(draftKey('p1'), () => ({ items: [{ id: 'a', kind: 'file', name, upload, size: bytes.length }] })),
  );
  const card = screen.getByRole('button', { name });
  card.focus();
  fireEvent.click(card);
  return { card, viewer: await screen.findByRole('dialog', { name }) };
}

it('a text, a table, code, a page and an archive are shown; closing gives the focus back', async () => {
  const { card, viewer } = await open('notes.txt', strToU8('Bring the flour.'));
  expect(await within(viewer).findByText('Bring the flour.')).toBeTruthy();
  fireEvent.click(within(viewer).getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(document.activeElement).toBe(card);
  // still attached
  expect(screen.getByRole('button', { name: 'notes.txt' })).toBeTruthy();
  cleanup();

  const table = (await open('prices.csv', strToU8('Item,Price\nBread,3\n'))).viewer;
  expect(await within(table).findByRole('columnheader', { name: 'Item' })).toBeTruthy();
  expect(within(table).getByText('Bread')).toBeTruthy();
  cleanup();

  const code = (await open('run.py', strToU8('print(1)'))).viewer;
  expect(await within(code).findByText('print(1)')).toBeTruthy();
  cleanup();

  const page = (await open('site.html', strToU8('<p>Hi</p>'))).viewer;
  const frame = await within(page).findByTitle('site.html');
  expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
  expect(frame.getAttribute('srcdoc')).toContain("default-src 'none'");
  cleanup();

  const zip = (await open('all.zip', zipSync({ 'docs/a.txt': strToU8('x') }))).viewer;
  expect(await within(zip).findByText('docs/a.txt')).toBeTruthy();
});

it('says so when a file cannot be shown, and still lets it be saved', async () => {
  const { viewer } = await open('old.doc', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 1]));
  expect(await within(viewer).findByText(/cannot be shown here/)).toBeTruthy();
  expect(within(viewer).getByRole('link', { name: 'Download' }).getAttribute('download')).toBe('old.doc');
});

it('a picture opens before it is sent, and any file after', async () => {
  held['00000009-list.txt'] = strToU8('Sent words');
  render(
    <Providers client={newQueryClient()}>
      <Box />
      <SentFiles projectId="p1" files={[{ upload: '00000009-list.txt', name: 'list.txt', size: 10 }]} />
    </Providers>,
  );
  act(() =>
    updateDraft(draftKey('p1'), () => ({
      items: [{ id: 'a', kind: 'file', name: 'oven.png', upload: '0000000a-oven.png', size: 5 }],
    })),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Open oven.png full screen' }));
  expect(within(screen.getByTestId('image-viewer')).getByRole('img', { name: 'oven.png' })).toBeTruthy();
  fireEvent.click(within(screen.getByTestId('image-viewer')).getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByTestId('image-viewer')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'list.txt' }));
  expect(await screen.findByText('Sent words')).toBeTruthy();
});
