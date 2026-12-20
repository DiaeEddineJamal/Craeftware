/*
 * What the person attaches to a message in the Atelier (DECISIONS.md D115, D116): an element picked
 * or a region marked in the browser, each with an optional note, and images or files from this
 * computer. Shown as cards above the message box, as in Claude's desktop app; elements and regions
 * are sent as context the AI reads first, files are put beside the AI's working copy.
 */
import { CursorClick, File, Plus, BoundingBox, X } from '@phosphor-icons/react';
import { createContext, useContext, useState, type ReactNode } from 'react';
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
export function attachmentsText(items: Attachment[]): string {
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
export const attachedFiles = (items: Attachment[]) => items.flatMap((a) => (a.kind === 'file' ? [a.upload] : []));

const size = (n: number, locale: string) =>
  new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: n > 1e6 ? 'megabyte' : 'kilobyte',
    maximumFractionDigits: 1,
  }).format(n > 1e6 ? n / 1e6 : Math.max(1, n / 1e3));

/** The attachments, as cards above the message box. */
export function AttachmentCards() {
  const { t, locale } = useI18n();
  const store = useAttachments();
  if (!store?.items.length) return null;
  return (
    <div className="mb-2 flex gap-2 overflow-x-auto pb-1">
      {store.items.map((a, i) => {
        const title =
          a.kind === 'file'
            ? a.name
            : a.note || (a.kind === 'element' ? a.element.text || `<${a.element.tag}>` : t('br_region'));
        const subtitle =
          a.kind === 'file' ? size(a.size, locale) : a.kind === 'element' ? t('br_card_element') : t('br_card_region');
        return (
          <div
            key={a.id}
            className="group relative flex w-56 shrink-0 items-center gap-2.5 rounded-xl border bg-muted/40 p-2"
          >
            <span className="relative grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg border bg-background">
              {a.kind === 'file' && a.preview ? (
                <img src={a.preview} alt="" className="size-full object-cover" />
              ) : a.kind === 'file' ? (
                <File aria-hidden className="size-4 text-muted-foreground" />
              ) : a.kind === 'element' ? (
                <CursorClick aria-hidden className="size-4 text-primary" />
              ) : (
                <BoundingBox aria-hidden className="size-4 text-primary" />
              )}
              {a.kind !== 'file' ? (
                <span className="absolute -end-0.5 -top-0.5 grid size-4 place-items-center rounded-full bg-primary font-mono text-[10px] text-primary-foreground">
                  {i + 1}
                </span>
              ) : null}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium" title={title}>
                {title}
              </span>
              <span className="block truncate text-xs text-muted-foreground">{subtitle}</span>
            </span>
            <button
              type="button"
              aria-label={t('br_attachment_remove')}
              onClick={() => store.remove(a.id)}
              className={cn(
                'absolute -end-1.5 -top-1.5 grid size-5 place-items-center rounded-full border bg-background text-muted-foreground shadow-xs transition-opacity hover:text-foreground',
                'opacity-100 sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100',
              )}
            >
              <X className="size-3" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** Upload files to the project's Atelier and attach them (D116); images get a preview. */
export function useAttachFiles(projectId: string) {
  const store = useAttachments();
  return async (files: FileList | File[]) => {
    const { upload } = await import('@/api');
    for (const file of Array.from(files)) {
      const r = await upload<{ upload: string; name: string; size: number }>(
        `/api/projects/${projectId}/atelier/uploads?name=${encodeURIComponent(file.name)}`,
        file,
      );
      store?.add({
        kind: 'file',
        name: r.name,
        upload: r.upload,
        size: r.size,
        ...(file.type.startsWith('image/') ? { preview: URL.createObjectURL(file) } : {}),
      });
    }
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
