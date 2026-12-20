/*
 * What the person attaches to a message in the Atelier (DECISIONS.md D115, D116): an element picked
 * or a region marked in the browser, each with an optional note, and images or files from this
 * computer. Shown as cards above the message box, as in Claude's desktop app; elements and regions
 * are sent as context the AI reads first, files are put beside the AI's working copy.
 */
import {
  BoundingBox,
  CursorClick,
  File,
  FileCode,
  FileCsv,
  FileDoc,
  FileHtml,
  FilePdf,
  FilePpt,
  FileXls,
  FileZip,
  Plus,
  UploadSimple,
  X,
} from '@phosphor-icons/react';
import { createContext, useContext, useRef, useState, type ReactNode } from 'react';
import { cn } from '@frescokit/ui/lib/utils';
import { useI18n } from '@/i18n/i18n';

type Element = { selector: string; tag: string; text: string; html: string };
export type NewAttachment =
  | { kind: 'element'; page: string; note: string; element: Element }
  | { kind: 'region'; page: string; note: string; elements: Element[] }
  | { kind: 'file'; name: string; upload: string; size: number; preview?: string };
export type Attachment = NewAttachment & { id: string };

type Store = {
  items: Attachment[];
  add(a: NewAttachment): void;
  remove(id: string): void;
  clear(): void;
};
const Ctx = createContext<Store | null>(null);

export function AttachmentsProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Attachment[]>([]);
  const store: Store = {
    items,
    add: (a) => setItems((all) => [...all, { ...a, id: Math.random().toString(36).slice(2) } as Attachment].slice(-12)),
    remove: (id) =>
      setItems((all) => {
        const gone = all.find((x) => x.id === id);
        if (gone?.kind === 'file' && gone.preview) URL.revokeObjectURL(gone.preview);
        return all.filter((x) => x.id !== id);
      }),
    clear: () => setItems([]),
  };
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export const useAttachments = () => useContext(Ctx);

/** What was pointed at in the browser, as text the AI reads before the request. */
export function attachmentsText(items: NewAttachment[]): string {
  const block = (e: Element) =>
    `  ${e.selector} (<${e.tag}>${e.text ? `, text: "${e.text.slice(0, 120)}"` : ''})\n  ${e.html.slice(0, 600)}`;
  const parts = items.flatMap((a) =>
    a.kind === 'element'
      ? [
          `The person picked this element on the page ${a.page}${a.note ? `, noting: "${a.note}"` : ''}:\n${block(a.element)}`,
        ]
      : a.kind === 'region'
        ? [
            `The person marked a region on the page ${a.page}${a.note ? `, noting: "${a.note}"` : ''}. It holds:\n${a.elements.map(block).join('\n')}`,
          ]
        : [],
  );
  return parts.length ? `${parts.join('\n\n')}\n\n` : '';
}

/** The files attached, by their upload ids, for the request. */
export const attachedFiles = (items: NewAttachment[]) => items.flatMap((a) => (a.kind === 'file' ? [a.upload] : []));

const size = (n: number, locale: string) =>
  new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: n > 1e6 ? 'megabyte' : 'kilobyte',
    maximumFractionDigits: 1,
  }).format(n > 1e6 ? n / 1e6 : Math.max(1, n / 1e3));

/** A file's type: its Phosphor icon and the short label on its tile, from the extension. */
function fileKind(name: string): { icon: typeof File; label: string } {
  const ext = /\.([a-z0-9]{1,5})$/i.exec(name)?.[1]?.toLowerCase() ?? '';
  const icon =
    ext === 'pdf'
      ? FilePdf
      : ['ppt', 'pptx', 'key', 'odp'].includes(ext)
        ? FilePpt
        : ['xls', 'xlsx', 'ods', 'numbers'].includes(ext)
          ? FileXls
          : ext === 'csv'
            ? FileCsv
            : ['doc', 'docx', 'odt', 'rtf', 'pages'].includes(ext)
              ? FileDoc
              : ['html', 'htm'].includes(ext)
                ? FileHtml
                : ['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)
                  ? FileZip
                  : [
                        'ts',
                        'tsx',
                        'js',
                        'jsx',
                        'json',
                        'css',
                        'scss',
                        'py',
                        'php',
                        'java',
                        'cs',
                        'go',
                        'rs',
                        'sql',
                        'yml',
                        'yaml',
                        'xml',
                        'sh',
                      ].includes(ext)
                    ? FileCode
                    : File;
  return { icon, label: ext.toUpperCase().slice(0, 4) };
}

/** The attachments, as cards above the message box, drawn like Claude's desktop app (D116). */
export function AttachmentCards() {
  const { t, locale } = useI18n();
  const store = useAttachments();
  if (!store?.items.length) return null;
  const remove = (id: string) => (
    <button
      type="button"
      aria-label={t('br_attachment_remove')}
      onClick={() => store.remove(id)}
      className={cn(
        'absolute -end-1.5 -top-1.5 grid size-5 place-items-center rounded-full border bg-background text-muted-foreground shadow-xs transition-opacity hover:text-foreground',
        'opacity-100 sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100',
      )}
    >
      <X className="size-3" />
    </button>
  );
  return (
    <div className="flex gap-2 overflow-x-auto px-0.5 pb-1.5 pt-1.5 [scrollbar-width:thin]">
      {store.items.map((a, i) => {
        // an image: its thumbnail, as Claude shows one
        if (a.kind === 'file' && a.preview) {
          return (
            <div key={a.id} className="group relative shrink-0" title={a.name}>
              <img src={a.preview} alt={a.name} className="size-16 rounded-xl object-cover" />
              {remove(a.id)}
            </div>
          );
        }
        const title =
          a.kind === 'file'
            ? a.name
            : a.note || (a.kind === 'element' ? a.element.text || `<${a.element.tag}>` : t('br_region'));
        const subtitle =
          a.kind === 'file' ? size(a.size, locale) : a.kind === 'element' ? t('br_card_element') : t('br_card_region');
        const kind = a.kind === 'file' ? fileKind(a.name) : null;
        return (
          <div
            key={a.id}
            className="group relative flex h-16 w-60 shrink-0 items-center gap-3 rounded-xl bg-muted/70 px-2.5"
          >
            {kind ? (
              // the file's tile: its type's icon, its extension under it
              <span className="relative flex h-11 w-9 shrink-0 flex-col items-center justify-center gap-0.5 rounded-md border bg-background">
                <kind.icon aria-hidden className="size-4 text-muted-foreground" />
                <span className="font-mono text-[8.5px] leading-none font-semibold text-foreground-subtle">
                  {kind.label}
                </span>
              </span>
            ) : (
              <span className="relative grid size-10 shrink-0 place-items-center rounded-lg border bg-background">
                {a.kind === 'element' ? (
                  <CursorClick aria-hidden className="size-4 text-primary" />
                ) : (
                  <BoundingBox aria-hidden className="size-4 text-primary" />
                )}
                <span className="absolute -end-0.5 -top-0.5 grid size-4 place-items-center rounded-full bg-primary font-mono text-[10px] text-primary-foreground">
                  {i + 1}
                </span>
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium" title={title}>
                {title}
              </span>
              <span className="block truncate text-xs text-muted-foreground">{subtitle}</span>
            </span>
            {remove(a.id)}
          </div>
        );
      })}
    </div>
  );
}

/** A file sent with a request, as the conversation keeps it (D116). */
export type SentFile = { upload: string; name: string; size: number; preview?: string };

/** The files of the attachments, to keep with the request. */
export const sentAttachments = (items: NewAttachment[]): SentFile[] =>
  items.flatMap((a) =>
    a.kind === 'file'
      ? [{ upload: a.upload, name: a.name, size: a.size, ...(a.preview ? { preview: a.preview } : {}) }]
      : [],
  );

const IMAGE = /\.(png|jpe?g|gif|webp)$/i;

/** The files sent with a request, above it in the conversation, as Claude shows them. */
export function SentFiles({ files, projectId }: { files: SentFile[]; projectId: string }) {
  const { locale } = useI18n();
  return (
    <div className="ms-auto flex max-w-[85%] flex-wrap justify-end gap-2">
      {files.map((f) => {
        const image = IMAGE.test(f.upload);
        if (image)
          return (
            <a
              key={f.upload}
              href={`/api/projects/${projectId}/atelier/images/${f.upload}`}
              target="_blank"
              rel="noreferrer"
              title={f.name}
              className="block overflow-hidden rounded-xl"
            >
              <img
                src={f.preview ?? `/api/projects/${projectId}/atelier/images/${f.upload}`}
                alt={f.name}
                className="size-20 object-cover"
              />
            </a>
          );
        const kind = fileKind(f.name);
        return (
          <div
            key={f.upload}
            className="flex h-14 w-56 items-center gap-3 rounded-xl bg-muted/70 px-2.5"
            title={f.name}
          >
            <span className="flex h-10 w-8 shrink-0 flex-col items-center justify-center gap-0.5 rounded-md border bg-background">
              <kind.icon aria-hidden className="size-3.5 text-muted-foreground" />
              <span className="font-mono text-[8px] leading-none font-semibold text-foreground-subtle">
                {kind.label}
              </span>
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{f.name}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {f.size ? size(f.size, locale) : kind.label}
              </span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Files dragged over an area: whether some are, and the handlers that take them when dropped. */
export function useFileDrop(onFiles: (files: File[]) => void) {
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes('Files');
  return {
    dragging,
    bind: {
      onDragEnter: (e: React.DragEvent) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        depth.current += 1;
        setDragging(true);
      },
      onDragOver: (e: React.DragEvent) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      },
      onDragLeave: (e: React.DragEvent) => {
        if (!hasFiles(e)) return;
        depth.current = Math.max(0, depth.current - 1);
        if (!depth.current) setDragging(false);
      },
      onDrop: (e: React.DragEvent) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        depth.current = 0;
        setDragging(false);
        if (e.dataTransfer.files.length) onFiles(Array.from(e.dataTransfer.files));
      },
    },
  };
}

/** What the area shows while files are dragged over it. */
export function DropOverlay({ show }: { show: boolean }) {
  const { t } = useI18n();
  if (!show) return null;
  return (
    <div className="pointer-events-none absolute inset-2 z-40 grid place-items-center rounded-2xl border-2 border-dashed border-primary/60 bg-background/70 backdrop-blur-sm">
      <span className="flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-lg">
        <UploadSimple aria-hidden className="size-4" />
        {t('ai_drop_files')}
      </span>
    </div>
  );
}

/** Upload files to the project's Atelier (D116), as attachments to send; images get a preview. */
export async function uploadAttachments(projectId: string, files: FileList | File[]): Promise<NewAttachment[]> {
  const { upload } = await import('@/api');
  const out: NewAttachment[] = [];
  for (const file of Array.from(files)) {
    const r = await upload<{ upload: string; name: string; size: number }>(
      `/api/projects/${projectId}/atelier/uploads?name=${encodeURIComponent(file.name)}`,
      file,
    );
    out.push({
      kind: 'file',
      // the name as the person knows it; the server keeps a safe one
      name: file.name,
      upload: r.upload,
      size: r.size,
      ...(file.type.startsWith('image/') ? { preview: URL.createObjectURL(file) } : {}),
    });
  }
  return out;
}

/** Upload files and attach them to the next message (D116). */
export function useAttachFiles(projectId: string) {
  const store = useAttachments();
  return async (files: FileList | File[]) => {
    for (const a of await uploadAttachments(projectId, files)) store?.add(a);
  };
}

/** The + at the start of the composer's controls: add files or photos. */
export function AttachButton({ onFiles, label }: { onFiles(files: FileList): void; label: string }) {
  return (
    <label
      title={label}
      className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground transition-colors focus-within:ring-2 focus-within:ring-ring hover:bg-accent hover:text-foreground"
    >
      <Plus className="size-4" />
      <span className="sr-only">{label}</span>
      <input
        type="file"
        multiple
        className="sr-only"
        onChange={(e) => {
          if (e.target.files?.length) onFiles(e.target.files);
          e.target.value = '';
        }}
      />
    </label>
  );
}
