/*
 * What the person pointed at in the Atelier's browser (DECISIONS.md D115): an element picked, or a
 * region marked with a note. Shown as chips above the message box, and sent with the message as
 * context the AI reads first.
 */
import { Crosshair, Selection, X } from '@phosphor-icons/react';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { useI18n } from '@/i18n/i18n';

type Element = { selector: string; tag: string; text: string; html: string };
export type Attachment =
  | { id: string; kind: 'element'; page: string; element: Element }
  | { id: string; kind: 'region'; page: string; note: string; elements: Element[] };

export type NewAttachment =
  | { kind: 'element'; page: string; element: Element }
  | { kind: 'region'; page: string; note: string; elements: Element[] };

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
    add: (a) => setItems((all) => [...all, { ...a, id: Math.random().toString(36).slice(2) } as Attachment].slice(-8)),
    remove: (id) => setItems((all) => all.filter((x) => x.id !== id)),
    clear: () => setItems([]),
  };
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export const useAttachments = () => useContext(Ctx);

/** The attachments as text the AI reads before the request. */
export function attachmentsText(items: Attachment[]): string {
  if (!items.length) return '';
  const block = (e: Element) =>
    `  ${e.selector} (<${e.tag}>${e.text ? `, text: "${e.text.slice(0, 120)}"` : ''})\n  ${e.html.slice(0, 600)}`;
  const parts = items.map((a) =>
    a.kind === 'element'
      ? `The person picked this element on the page ${a.page}:\n${block(a.element)}`
      : `The person marked a region on the page ${a.page}${a.note ? `, noting: "${a.note}"` : ''}. It holds:\n${a.elements.map(block).join('\n')}`,
  );
  return `${parts.join('\n\n')}\n\n`;
}

export function AttachmentChips() {
  const { t } = useI18n();
  const store = useAttachments();
  if (!store?.items.length) return null;
  return (
    <div className="mb-2 flex flex-wrap gap-1.5">
      {store.items.map((a) => (
        <span
          key={a.id}
          className="inline-flex max-w-full items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 text-xs"
        >
          {a.kind === 'element' ? (
            <Crosshair aria-hidden className="size-3.5 text-primary" />
          ) : (
            <Selection aria-hidden className="size-3.5 text-primary" />
          )}
          <span className="max-w-64 truncate font-mono" dir="ltr">
            {a.kind === 'element' ? a.element.selector : a.note || t('br_region')}
          </span>
          <button
            type="button"
            aria-label={t('br_attachment_remove')}
            onClick={() => store.remove(a.id)}
            className="-me-1 rounded-full p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
    </div>
  );
}
