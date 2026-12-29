/*
 * What the person attaches to a message in the Atelier (DECISIONS.md D115, D116): images or files from
 * this computer, and pages annotated in the browser (D124). Shown as cards above the message box, as in
 * Claude's desktop app; files are put beside the AI's working copy. An annotated page is both: its picture
 * goes as a file, the elements picked and notes written as context the AI reads first (the request's note).
 */
import {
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
import { createContext, useContext, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { cn } from '@craeftware/ui/lib/utils';
import { useI18n } from '@/i18n/i18n';
import { readDraft, updateDraft, useDraft } from './drafts';
import { drawable, FileViewer, type ViewedFile } from './FileViewer';

type Element = { selector: string; tag: string; text: string; html: string };
/** A page annotated in the browser (D124): its picture, uploaded, and what was picked and written on it. */
type Annotation = {
  kind: 'annotation';
  page: string;
  /** False when only the drawing could be captured, not the page under it. */
  whole: boolean;
  notes: string[];
  elements: Element[];
  name: string;
  upload: string;
  size: number;
  preview?: string;
};
export type NewAttachment =
  // `pasted`: a large text pasted in the box (D152), to open or put back in it
  { kind: 'file'; name: string; upload: string; size: number; preview?: string; pasted?: true } | Annotation;
export type Attachment = NewAttachment & { id: string };
/** A text pasted in the box, which can go back in it. */
export const isPasted = (a: NewAttachment) => a.kind === 'file' && !!a.pasted;

/** At most this many files in a message. */
export const MAX_ATTACHMENTS = 100;

type Store = {
  draft: string;
  items: Attachment[];
  add(a: NewAttachment): void;
  remove(...ids: string[]): void;
};
const Ctx = createContext<Store | null>(null);

/** Files on their way up, by draft (D205), and how many failed so far: a message waits for its own. */
type Going = { n: number; failed: number };
const NONE: Going = { n: 0, failed: 0 };
const going = new Map<string, Going>();
const watchers = new Set<() => void>();
const goingOf = (draft: string) => going.get(draft) ?? NONE;
const count = (draft: string, n: number, failed = 0) => {
  const now = goingOf(draft);
  going.set(draft, { n: now.n + n, failed: now.failed + failed });
  watchers.forEach((w) => w());
};
const watch = (w: () => void) => {
  watchers.add(w);
  return () => void watchers.delete(w);
};
export const useGoing = (draft: string) => useSyncExternalStore(watch, () => goingOf(draft));
/** How many more files a message takes, as it is now. */
export const roomIn = (draft: string) =>
  Math.max(0, MAX_ATTACHMENTS - readDraft(draft).items.length - goingOf(draft).n);
/** Counts a file while `work` sends and attaches it: attached by the time it no longer counts. */
export async function uploading(draft: string, work: () => Promise<unknown>) {
  count(draft, 1);
  try {
    await work();
    count(draft, -1);
  } catch (e) {
    count(draft, -1, 1);
    throw e;
  }
}

/** `draft`: the draft these belong to (drafts.ts), so each conversation keeps its own (D140). */
export function AttachmentsProvider({ children, draft = 'new' }: { children: ReactNode; draft?: string }) {
  const { items } = useDraft(draft);
  const store: Store = {
    draft,
    items,
    add: (a) =>
      updateDraft(draft, (d) => ({
        items: [...d.items, { ...a, id: Math.random().toString(36).slice(2) } as Attachment],
      })),
    remove: (...ids) => updateDraft(draft, (d) => ({ items: d.items.filter((x) => !ids.includes(x.id)) })),
  };
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export const useAttachments = () => useContext(Ctx);

/** What was pointed at in the browser, as text the AI reads before the request. */
export function attachmentsText(items: NewAttachment[]): string {
  const block = (e: Element) =>
    `  ${e.selector} (<${e.tag}>${e.text ? `, text: "${e.text.slice(0, 120)}"` : ''})\n  ${e.html.slice(0, 600)}`;
  const parts = items.flatMap((a) =>
    a.kind === 'annotation'
      ? [
          `The person annotated the page ${a.page} in the browser: the attached picture ${a.name} shows ${
            a.whole
              ? 'what they saw, with their drawing on it'
              : 'their drawing only (the page under it could not be captured)'
          }.${a.notes.length ? ` Notes written on it: ${a.notes.map((n) => `"${n}"`).join(', ')}.` : ''}${
            a.elements.length
              ? `\nThe elements they picked, numbered as on the picture:\n${a.elements.map((e, i) => `${i + 1}.${block(e).slice(1)}`).join('\n')}`
              : ''
          }`,
        ]
      : [],
  );
  return parts.length ? `${parts.join('\n\n')}\n\n` : '';
}

/** The files attached, by their upload ids, for the request. */
export const attachedFiles = (items: NewAttachment[]) =>
  items.flatMap((a) => (a.kind === 'file' || a.kind === 'annotation' ? [a.upload] : []));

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

/** A card's name, which opens its file from anywhere on the card. */
function CardButton({ name, onOpen, children }: { name: string; onOpen(): void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={name}
      onClick={onOpen}
      className="block max-w-full truncate rounded-sm text-start text-sm font-medium outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring"
    >
      {children}
    </button>
  );
}

/** The attachments, as cards above the message box, drawn like Claude's desktop app (D116). */
export function AttachmentCards({ onOpen }: { onOpen(a: Attachment): void }) {
  const { t, locale } = useI18n();
  const store = useAttachments();
  if (!store?.items.length) return null;
  const remove = (id: string) => (
    <button
      type="button"
      aria-label={t('br_attachment_remove')}
      onClick={() => store.remove(id)}
      className={cn(
        'absolute -end-1.5 -top-1.5 z-10 grid size-5 place-items-center rounded-full border bg-background text-muted-foreground shadow-xs transition-opacity hover:text-foreground',
        'opacity-100 sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100',
      )}
    >
      <X className="size-3" />
    </button>
  );
  return (
    <div className="flex gap-2 overflow-x-auto px-0.5 pb-1.5 pt-1.5">
      {store.items.map((a) => {
        // an image: its thumbnail, as Claude shows one
        if (a.preview && drawable(a.name)) {
          return (
            <div key={a.id} className="group relative shrink-0" title={a.name}>
              <button
                type="button"
                aria-label={t('ai_img_open_name', { name: a.name })}
                onClick={() => onOpen(a)}
                className="block cursor-zoom-in overflow-hidden rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <img src={a.preview} alt={a.name} className="size-16 object-cover" />
              </button>
              {remove(a.id)}
            </div>
          );
        }
        const kind = fileKind(a.name);
        const pasted = isPasted(a);
        return (
          <div
            key={a.id}
            className="group relative flex h-16 w-60 shrink-0 items-center gap-3 rounded-xl bg-muted/70 px-2.5 transition-colors hover:bg-muted"
          >
            {/* the file's tile: its type's icon, its extension under it */}
            <span className="relative flex h-11 w-9 shrink-0 flex-col items-center justify-center gap-0.5 rounded-md border bg-background">
              <kind.icon aria-hidden className="size-4 text-muted-foreground" />
              <span className="font-mono text-[8.5px] leading-none font-semibold text-foreground-subtle">
                {kind.label}
              </span>
            </span>
            <span className="min-w-0 flex-1">
              <CardButton name={a.name} onOpen={() => onOpen(a)}>
                {pasted ? t('ai_paste_title') : a.name}
              </CardButton>
              <span className="block truncate text-xs text-muted-foreground">{size(a.size, locale)}</span>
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
  items.flatMap((a) => [
    { upload: a.upload, name: a.name, size: a.size, ...(a.preview ? { preview: a.preview } : {}) },
  ]);

const IMAGE = /\.(png|jpe?g|gif|webp)$/i;

/** The files sent with a request, above it in the conversation, as Claude shows them; each opens full screen. */
export function SentFiles({ files, projectId }: { files: SentFile[]; projectId: string }) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState<ViewedFile | null>(null);
  return (
    <div className="ms-auto flex max-h-64 max-w-[85%] flex-wrap justify-end gap-2 overflow-y-auto">
      {files.map((f) => {
        const image = IMAGE.test(f.upload);
        if (image) {
          const src = f.preview ?? `/api/projects/${projectId}/atelier/images/${f.upload}`;
          return (
            <button
              key={f.upload}
              type="button"
              onClick={() => setOpen(f)}
              aria-label={t('ai_img_open_name', { name: f.name })}
              title={f.name}
              className="block cursor-zoom-in overflow-hidden rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <img src={src} alt={f.name} className="size-20 object-cover" />
            </button>
          );
        }
        const kind = fileKind(f.name);
        return (
          <div
            key={f.upload}
            className="relative flex h-14 w-56 items-center gap-3 rounded-xl bg-muted/70 px-2.5 transition-colors hover:bg-muted"
          >
            <span className="flex h-10 w-8 shrink-0 flex-col items-center justify-center gap-0.5 rounded-md border bg-background">
              <kind.icon aria-hidden className="size-3.5 text-muted-foreground" />
              <span className="font-mono text-[8px] leading-none font-semibold text-foreground-subtle">
                {kind.label}
              </span>
            </span>
            <span className="min-w-0 flex-1">
              <CardButton name={f.name} onOpen={() => setOpen(f)}>
                {f.name}
              </CardButton>
              <span className="block truncate text-xs text-muted-foreground">
                {f.size ? size(f.size, locale) : kind.label}
              </span>
            </span>
          </div>
        );
      })}
      <FileViewer projectId={projectId} file={open} onClose={() => setOpen(null)} />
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
export async function uploadAttachments(
  projectId: string,
  files: FileList | File[],
  /** Each file as soon as it is up, so the ones before a failed upload are not lost (review fix D128). */
  onEach?: (a: NewAttachment) => void,
): Promise<NewAttachment[]> {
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
    onEach?.(out.at(-1)!);
  }
  return out;
}

/** What the overlay sends back for "Add to chat" (D124). */
export type Capture = { image: string; whole: boolean; page: string; elements: Element[]; notes: string[] };

/** A PNG data URL as a file; anything else is refused. */
export function pngFile(dataUrl: string, name: string): globalThis.File {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) throw new Error('not a PNG');
  const bin = atob(m[1]!);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  // `File` here is Phosphor's icon: the browser's own is on globalThis
  return new globalThis.File([bytes], name, { type: 'image/png' });
}

/** The picture's name, from the page: "/admin/news" gives "annotated-admin-news.png". */
export const annotationName = (page: string) =>
  `annotated-${
    page
      .split(/[?#]/)[0]!
      .split('/')
      .filter(Boolean)
      .join('-')
      .replace(/[^\w.-]+/g, '-')
      .slice(0, 60) || 'page'
  }.png`;

/** A page annotated in the browser (D124): its picture uploaded like any attached file, with its context. */
export async function annotationAttachment(projectId: string, c: Capture): Promise<NewAttachment> {
  const [up] = await uploadAttachments(projectId, [pngFile(c.image, annotationName(c.page))]);
  if (up?.kind !== 'file') throw new Error('upload');
  const { kind: _file, ...file } = up;
  return {
    kind: 'annotation',
    page: c.page,
    whole: c.whole !== false,
    notes: (c.notes ?? []).map(String).slice(0, 20),
    elements: (c.elements ?? []).slice(0, 12),
    ...file,
  };
}

/**
 * Upload files and attach them to the next message (D116), each as it finishes. Says what was left out (D205): the
 * files past the most a message takes, and those that failed, which do not stop the others.
 */
export function useAttachFiles(projectId: string) {
  const store = useAttachments();
  /** `onLeft`: told at once, before the others are up. */
  return async (files: FileList | globalThis.File[], onLeft?: (n: number) => void) => {
    const all = Array.from(files);
    const draft = store?.draft ?? 'new';
    const taken = all.slice(0, roomIn(draft));
    if (all.length > taken.length) onLeft?.(all.length - taken.length);
    const failed: string[] = [];
    let why: unknown;
    // counted from the start, all of them, and sent one after the other
    let before: Promise<unknown> = Promise.resolve();
    const each = taken.map((file) => {
      const turn = before;
      const up = uploading(draft, () =>
        turn.then(() => uploadAttachments(projectId, [file], (a) => store?.add(a))),
      ).catch((e) => {
        failed.push(file.name);
        why = e;
      });
      before = up;
      return up;
    });
    await Promise.all(each);
    return { failed, why };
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
