/* Choosing a block (by category) or a section layout, for the canvases. */
import { useState } from 'react';
import { useSchema } from '@/api/schema';
import { useI18n } from '@/i18n/i18n';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@frescokit/ui/dialog';
import { Input } from '@frescokit/ui/input';
import { BlockIcon } from './BlockIcon';

export function BlockPicker({ open, onClose, onPick }: { open: boolean; onClose(): void; onPick(type: string): void }) {
  const { t, label } = useI18n();
  const { data: schema } = useSchema();
  const [q, setQ] = useState('');
  if (!schema) return null;
  const { blocks, categories } = schema.builder;
  const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const shown = blocks.filter((b) => !q || norm(label(b.label)).includes(norm(q)));
  const cats = [...categories.map((c) => c.value), ...new Set(shown.map((b) => b.category ?? ''))].filter(
    (c, i, a) => a.indexOf(c) === i && shown.some((b) => (b.category ?? '') === c),
  );
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[85svh] flex-col sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('choose_block')}</DialogTitle>
          <DialogDescription className="sr-only">{t('add_block')}</DialogDescription>
        </DialogHeader>
        <Input
          autoFocus
          placeholder={t('filter')}
          aria-label={t('filter')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <div className="min-h-0 flex-1 overflow-y-auto">
          {cats.map((c) => (
            <section key={c || '_'} className="mb-4">
              <h3 className="mb-2 text-xs font-medium text-muted-foreground">
                {label(categories.find((x) => x.value === c)?.label ?? c)}
              </h3>
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {shown
                  .filter((b) => (b.category ?? '') === c)
                  .map((b) => (
                    <li key={b.type}>
                      <button
                        type="button"
                        onClick={() => {
                          onPick(b.type);
                          onClose();
                          setQ('');
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg border px-3 py-2.5 text-start hover:border-border-strong hover:bg-accent"
                      >
                        <BlockIcon name={b.icon} className="size-5 shrink-0 text-muted-foreground" />
                        <span className="truncate">{label(b.label)}</span>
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
