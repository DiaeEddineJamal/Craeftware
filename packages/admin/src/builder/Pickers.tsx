/*
 * Choosing a block (in its group, with a plan of what it looks like, or by searching) or a section
 * layout, for the canvases.
 */
import { MagnifyingGlass } from '@phosphor-icons/react';
import { useState } from 'react';
import { useSchema } from '@/api/schema';
import { useI18n } from '@/i18n/i18n';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@craeftware/ui/dialog';
import { EmptyState } from '@craeftware/ui/empty-state';
import { Input } from '@craeftware/ui/input';
import { BlockPreview } from './BlockPreview';

const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function BlockPicker({ open, onClose, onPick }: { open: boolean; onClose(): void; onPick(type: string): void }) {
  const { t, label } = useI18n();
  const { data: schema } = useSchema();
  const [q, setQ] = useState('');
  if (!schema) return null;
  const { blocks, categories } = schema.builder;
  const group = (c: string) => label(categories.find((x) => x.value === c)?.label ?? c);
  // every word typed, in the block's name, what it is for, or its group
  const words = norm(q).split(/\s+/).filter(Boolean);
  const shown = blocks.filter((b) => {
    const text = norm(`${label(b.label)} ${b.description ? label(b.description) : ''} ${group(b.category ?? '')}`);
    return words.every((w) => text.includes(w));
  });
  const cats = [...categories.map((c) => c.value), ...new Set(shown.map((b) => b.category ?? ''))].filter(
    (c, i, a) => a.indexOf(c) === i && shown.some((b) => (b.category ?? '') === c),
  );
  const first = cats.length ? shown.find((b) => (b.category ?? '') === cats[0]) : undefined;
  const close = () => {
    setQ('');
    onClose();
  };
  const pick = (type: string) => {
    onPick(type);
    close();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="flex h-[min(44rem,88svh)] flex-col sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{t('choose_block')}</DialogTitle>
          <DialogDescription className="sr-only">{t('add_block')}</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            // Enter adds the first block found
            e.preventDefault();
            e.stopPropagation();
            if (words.length && first) pick(first.type);
          }}
        >
          <Input
            autoFocus
            icon={<MagnifyingGlass />}
            placeholder={t('block_search')}
            aria-label={t('block_search')}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </form>
        <div className="-mx-2 min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {cats.length ? null : <EmptyState icon={<MagnifyingGlass />} title={t('block_none')} />}
          {cats.map((c) => (
            <section key={c || '_'} className="mb-6 last:mb-0">
              <h3 className="mb-2.5 text-xs font-medium text-muted-foreground">{group(c)}</h3>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                {shown
                  .filter((b) => (b.category ?? '') === c)
                  .map((b) => (
                    <li key={b.type}>
                      <button
                        type="button"
                        onClick={() => pick(b.type)}
                        className="flex size-full flex-col gap-2 rounded-xl border bg-card p-1.5 pb-2.5 text-start outline-none transition-colors duration-100 hover:border-border-strong hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <BlockPreview type={b.type} icon={b.icon} className="w-full" />
                        <span className="grid gap-0.5 px-1.5">
                          <span className="text-sm font-medium">{label(b.label)}</span>
                          {b.description ? (
                            <span className="text-xs text-pretty text-muted-foreground">{label(b.description)}</span>
                          ) : null}
                        </span>
                      </button>
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function LayoutPicker({
  open,
  onClose,
  onPick,
}: {
  open: boolean;
  onClose(): void;
  onPick(layout: string): void;
}) {
  const { t, label } = useI18n();
  const { data: schema } = useSchema();
  if (!schema) return null;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('choose_layout')}</DialogTitle>
          <DialogDescription className="sr-only">{t('add_section')}</DialogDescription>
        </DialogHeader>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {schema.builder.layouts.map((l) => (
            <li key={l.key}>
              <button
                type="button"
                onClick={() => {
                  onPick(l.key);
                  onClose();
                }}
                className="flex w-full flex-col gap-2 rounded-lg border p-3 hover:border-border-strong hover:bg-accent"
              >
                <span
                  className="grid h-8 w-full gap-1"
                  style={{ gridTemplateColumns: l.cols.map((c) => `${c}fr`).join(' ') }}
                >
                  {l.cols.map((_, i) => (
                    <span key={i} className="rounded bg-muted-foreground/25" />
                  ))}
                </span>
                <span className="text-sm">{label(l.label)}</span>
              </button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
