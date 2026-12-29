/*
 * An attached file, full screen, as it will be sent (DECISIONS.md D201): from its card in the message box, or once
 * sent. A picture, a PDF, a Word, PowerPoint or Excel file, a table, a page, a text, code, a sound, a film, what an
 * archive holds. One that cannot be shown says so, and can still be saved and opened in its own program.
 */
import { DownloadSimple, X } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { Dialog } from 'radix-ui';
import { lazy, Suspense, useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { ReplyMarkdown } from '@craeftware/ui/agents/reply-markdown';
import { Button, buttonClass } from '@craeftware/ui/button';
import { Loader } from '@craeftware/ui/loader';
import { errorKey } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { FileSkeleton } from '@/Skeletons';
import { framed } from './Artifacts';
import { formatBytes } from './ForgeExtras';
import { ImageViewer } from './ImageViewer';
import { bytesOf, DrawnFile, Sheets } from './Office';
import { useReplyLabels } from './Thread';
import type { Entry, Sheets as SheetList } from './read-files';

const FileEditor = lazy(() => import('./FileEditor'));

export type ViewedFile = { upload: string; name: string; size: number; preview?: string };

/** Pictures the platform keeps an address for, and those only a browser draws. */
const KEPT = /\.(png|jpe?g|gif|webp)$/i;
const DRAWN: Record<string, string> = {
  ...{ svg: 'image/svg+xml', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon', jfif: 'image/jpeg' },
};
const SOUND: Record<string, string> = {
  ...{ mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg' },
  ...{ m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', weba: 'audio/webm' },
};
const FILM: Record<string, string> = {
  ...{ mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', mkv: 'video/webm' },
};
const PAGES: Record<string, 'docx' | 'pdf' | 'pptx'> = {
  ...{ pdf: 'pdf', docx: 'docx', docm: 'docx', dotx: 'docx' },
  ...{ pptx: 'pptx', pptm: 'pptx', ppsx: 'pptx', potx: 'pptx' },
};
const extensionOf = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
/** Whether a browser draws this picture: a photo of a phone (HEIC) or a scan (TIFF) has no thumbnail either. */
export const drawable = (name: string) => !/\.(hei[cf]|tiff?|psd|raw|dng)$/i.test(name);

type Read =
  | { is: 'markdown' | 'page' | 'text' | 'code'; text: string; words?: true }
  | { is: 'sheets'; sheets: SheetList }
  | { is: 'archive'; entries: Entry[] }
  | { is: 'none' };

/** What a file is and holds, by its name and then by its bytes. */
async function read(name: string, buffer: ArrayBuffer, locale: string): Promise<Read> {
  const files = await import('./read-files');
  const bytes = new Uint8Array(buffer);
  const ext = extensionOf(name);
  try {
    if (/^(xlsx|xlsm|xltx)$/.test(ext)) return { is: 'sheets', sheets: files.workbookOf(bytes, locale) };
    if (/^od[tspg]$/.test(ext)) return { is: 'text', text: files.openDocumentOf(bytes), words: true };
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) return { is: 'archive', entries: files.entriesOf(bytes) };
  } catch {
    return { is: 'none' };
  }
  const text = files.textOf(bytes);
  if (text === null) return { is: 'none' };
  if (ext === 'rtf' || text.startsWith('{\\rtf')) return { is: 'text', text: files.richTextOf(text), words: true };
  if (/^(csv|tsv)$/.test(ext)) return { is: 'sheets', sheets: files.tableOf(text, ext === 'tsv') };
  if (/^(md|markdown)$/.test(ext)) return { is: 'markdown', text };
  if (/^html?$/.test(ext)) return { is: 'page', text };
  return { is: /^(txt|text|log|)$/.test(ext) ? 'text' : 'code', text };
}

/** The most of a text shown at once. */
const MOST = 2_000_000;

export function FileViewer({
  projectId,
  file,
  onClose,
}: {
  projectId: string;
  file: ViewedFile | null;
  onClose(): void;
}) {
  // what opened it has the focus back
  const opener = useRef<HTMLElement | null>(null);
  if (file && KEPT.test(file.upload))
    return (
      <ImageViewer
        image={{ src: file.preview ?? `/api/projects/${projectId}/atelier/images/${file.upload}`, name: file.name }}
        onClose={onClose}
      />
    );
  return (
    <Dialog.Root open={!!file} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-background/95 backdrop-blur-sm" />
        <Dialog.Content
          aria-describedby={undefined}
          onOpenAutoFocus={() => {
            opener.current = document.activeElement as HTMLElement | null;
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            opener.current?.focus();
          }}
          // under the window's own buttons, in the desktop app (D203)
          data-window-drag
          className="fixed inset-0 z-50 flex flex-col pt-[var(--window-bar,0px)] outline-none"
          data-testid="file-viewer"
        >
          {file ? <Shown key={file.upload} projectId={projectId} file={file} /> : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Shown({ projectId, file }: { projectId: string; file: ViewedFile }) {
  const { t, locale } = useI18n();
  const url = `/api/projects/${projectId}/atelier/uploads/${file.upload}`;
  const ext = extensionOf(file.name) || extensionOf(file.upload);
  const bytes = useQuery({
    queryKey: ['upload', projectId, file.upload],
    queryFn: () => bytesOf(url),
    staleTime: Infinity,
    gcTime: 60_000,
    retry: false,
  });
  return (
    <>
      <header className="flex shrink-0 items-center gap-2 px-4 py-3">
        <Dialog.Title className="min-w-0 truncate text-sm font-medium">
          <bdi>{file.name}</bdi>
        </Dialog.Title>
        <span className="me-auto shrink-0 text-xs text-muted-foreground">{formatBytes(file.size, locale)}</span>
        <a
          href={url}
          download={file.name}
          aria-label={t('ai_img_download')}
          title={t('ai_img_download')}
          className={buttonClass('ghost', 'icon-lg')}
        >
          <DownloadSimple />
        </a>
        <Dialog.Close asChild>
          <Button variant="outline" size="icon-lg" aria-label={t('ai_img_view_close')} title={t('ai_img_view_close')}>
            <X />
          </Button>
        </Dialog.Close>
      </header>
      <div className="mx-auto mb-4 flex min-h-0 w-[min(72rem,calc(100%-2rem))] flex-1 flex-col overflow-hidden rounded-xl border bg-background">
        {bytes.error ? (
          <p className="p-6 text-sm text-destructive">{t(errorKey(bytes.error))}</p>
        ) : !bytes.data ? (
          <Waiting />
        ) : (
          <Inside file={file} ext={ext} bytes={bytes.data} />
        )}
      </div>
    </>
  );
}

const Waiting = () => (
  <div className="grid flex-1 place-items-center">
    <Loader />
  </div>
);

function Inside({ file, ext, bytes }: { file: ViewedFile; ext: string; bytes: ArrayBuffer }) {
  const { t } = useI18n();
  const none = (
    <p className="m-auto max-w-sm p-6 text-center text-sm text-pretty text-muted-foreground">{t('file_not_shown')}</p>
  );
  if (PAGES[ext]) return <DrawnFile bytes={bytes} format={PAGES[ext]} label={file.name} failed={none} />;
  const media = DRAWN[ext] ?? SOUND[ext] ?? FILM[ext];
  if (media) return <Media bytes={bytes} type={media} name={file.name} none={none} />;
  return <Written file={file} bytes={bytes} none={none} />;
}

function Media({ bytes, type, name, none }: { bytes: ArrayBuffer; type: string; name: string; none: ReactNode }) {
  const [failed, setFailed] = useState(false);
  const ref = useCallback(
    (shown: HTMLImageElement | HTMLMediaElement | null) => {
      if (!shown) return;
      const url = URL.createObjectURL(new Blob([bytes], { type }));
      shown.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [bytes, type],
  );
  if (failed) return none;
  const props = { ref, onError: () => setFailed(true) };
  if (type.startsWith('image/'))
    // drawn as a picture: what an SVG holds of scripts does not run
    return <img {...props} alt={name} className="m-auto max-h-full min-h-0 max-w-full object-contain p-4" />;
  if (type.startsWith('audio/'))
    return <audio {...props} controls aria-label={name} className="m-auto w-[min(32rem,90%)]" />;
  return <video {...props} controls aria-label={name} className="m-auto max-h-full min-h-0 max-w-full" />;
}

function Written({ file, bytes, none }: { file: ViewedFile; bytes: ArrayBuffer; none: ReactNode }) {
  const { t, locale } = useI18n();
  const labels = useReplyLabels();
  const found = useQuery({
    queryKey: ['upload-read', file.upload, locale],
    queryFn: () => read(file.name, bytes, locale),
    staleTime: Infinity,
    gcTime: 60_000,
    retry: false,
  });
  const r = found.data;
  const cut = useMemo(() => (r && 'text' in r && r.text.length > MOST ? r.text.slice(0, MOST) : undefined), [r]);
  if (found.error) return none;
  if (!r) return <Waiting />;
  if (r.is === 'none') return none;
  if (r.is === 'sheets') return <Sheets sheets={r.sheets} title={file.name} />;
  const scroll =
    'min-h-0 flex-1 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset';
  const note = (text: string) => (
    <p className="shrink-0 border-b px-4 py-2 text-xs text-pretty text-muted-foreground">{text}</p>
  );
  if (r.is === 'archive')
    return (
      <>
        {note(t('file_archive', { n: r.entries.length }))}
        <ul tabIndex={0} aria-label={file.name} className={`${scroll} p-2 font-mono text-xs`} dir="ltr">
          {r.entries.slice(0, 2000).map((e, i) => (
            <li key={i} className="flex gap-4 rounded-md px-2 py-1">
              <span className="min-w-0 flex-1 truncate" title={e.name}>
                {e.name}
              </span>
              <span className="shrink-0 text-muted-foreground tabular-nums">{formatBytes(e.size, locale)}</span>
            </li>
          ))}
        </ul>
      </>
    );
  if (r.is === 'page')
    return (
      <iframe
        title={file.name}
        // no origin of ours and no network, as an artifact's page
        sandbox="allow-scripts"
        srcDoc={framed(r.text)}
        className="min-h-0 w-full flex-1 border-0 bg-white"
      />
    );
  const text = cut ?? r.text;
  const about = cut ? t('file_cut') : r.words ? t('file_words') : null;
  return (
    <>
      {about ? note(about) : null}
      {r.is === 'code' ? (
        <div className="min-h-0 flex-1" dir="ltr">
          <Suspense fallback={<FileSkeleton />}>
            <FileEditor
              path={`upload/${file.upload}`}
              value={text}
              readOnly={t('file_as_is')}
              onChange={() => {}}
              onSave={() => {}}
            />
          </Suspense>
        </div>
      ) : (
        <div tabIndex={0} role="region" aria-label={file.name} className={scroll}>
          <div dir="auto" className="mx-auto max-w-3xl px-8 py-8 text-[15px] leading-7 [overflow-wrap:anywhere]">
            {r.is === 'markdown' ? (
              <ReplyMarkdown text={text} labels={labels} />
            ) : (
              <p className="whitespace-pre-wrap">{text}</p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
