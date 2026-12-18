/*
 * The outline canvas: the page's sections, their columns and blocks as cards. It works for any
 * site, with or without the live canvas (docs/preview-protocol.md). Blocks are dragged within and
 * across columns; every action also has a button, for the keyboard.
 */
import {
  closestCorners,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ArrowDown, ArrowUp, Copy, DotsSixVertical, Eye, EyeSlash, Plus, Trash } from '@phosphor-icons/react';
import { Fragment } from 'react';
import { sectionZone, type CPBlock, type CPSection } from '@frescokit/schema';
import { useSchema } from '@/api/schema';
import { useI18n } from '@/i18n/i18n';
import { Button } from '@/ui/base/button';
import { cn } from 'cn';
import { BlockIcon } from './BlockIcon';
import type { Zone } from './Inspector';
import { locate, type BlockTarget, type Sel } from './model';

export type Act = 'up' | 'down' | 'dup' | 'hide' | 'del';

type Props = {
  sections: CPSection[];
  sel: Sel;
  onSelect(sel: Sel): void;
  onAct(kind: 'block' | 'section', id: string, act: Act): void;
  onAddBlock(to: BlockTarget): void;
  onAddSection(index: number, zone?: string): void;
  onMoveBlock(id: string, to: BlockTarget): void;
  /** Blocks added to a site page are grouped by where they go on it. */
  zones?: Zone[];
};

const strip = (v: unknown) =>
  String(v ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** A line of text that says what a block contains: its title or text, never a setting's code. */
const TEXT_KEYS = ['title', 'heading', 'text', 'body', 'label', 'name', 'quote', 'intro', 'lead'];
function summary(block: CPBlock): string {
  const data = block.data ?? {};
  const keys = [...TEXT_KEYS.filter((k) => k in data), ...Object.keys(data).filter((k) => !TEXT_KEYS.includes(k))];
  for (const k of keys) {
    const v = data[k];
    if (typeof v === 'string') {
      const s = strip(v);
      // skip addresses and short codes (alignments, styles: "start", "dark")
      if (s && !/^(\/|https?:|#)/.test(v) && !/^[a-z0-9-]{1,12}$/.test(s)) return s.slice(0, 120);
    } else if (Array.isArray(v) && v.length && typeof v[0] === 'object') {
      const first = Object.values(v[0] as object).find((x) => typeof x === 'string' && strip(x));
      if (first) return `${strip(first).slice(0, 80)} · ${v.length}`;
    }
  }
  return '';
}

export function Outline(p: Props) {
  const { t } = useI18n();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const onDragEnd = (e: DragEndEvent) => {
    const id = String(e.active.id);
    const over = e.over ? String(e.over.id) : '';
    if (!over || over === id) return;
    if (over.startsWith('col:')) {
      const [, sid, col] = over.split(':');
      const s = p.sections.find((x) => x.id === sid);
      if (s) p.onMoveBlock(id, { sid: sid!, col: Number(col), index: s.columns[Number(col)]?.length ?? 0 });
      return;
    }
    const at = locate(p.sections, over);
    const from = locate(p.sections, id);
    if (!at || !from) return;
    // dropping on a block lower in the same column puts the dragged block after it
    const after = from.si === at.si && from.ci === at.ci && from.bi < at.bi;
    p.onMoveBlock(id, { sid: p.sections[at.si]!.id, col: at.ci, index: at.bi + (after ? 1 : 0) });
  };

  const groups: { zone?: Zone; sections: CPSection[] }[] = p.zones?.length
    ? p.zones.map((z) => ({ zone: z, sections: p.sections.filter((s) => sectionZone(s) === z.id) }))
    : [{ sections: p.sections }];

  return (
    <DndContext sensors={sensors} collisionDetection={closestCorners} onDragEnd={onDragEnd}>
      <div className="flex flex-col gap-3">
        {groups.map((g, gi) => (
          <div key={g.zone?.id ?? gi} className="flex flex-col gap-2">
            {g.zone ? <h3 className="text-xs font-medium text-muted-foreground">{g.zone.label}</h3> : null}
            {g.sections.map((s, i) => (
              <Fragment key={s.id}>
                <AddSection onClick={() => p.onAddSection(i, g.zone?.id)} />
                <SectionCard {...p} section={s} first={i === 0} last={i === g.sections.length - 1} />
              </Fragment>
            ))}
            <AddSection prominent={!g.sections.length} onClick={() => p.onAddSection(g.sections.length, g.zone?.id)} />
          </div>
        ))}
      </div>
      <span className="sr-only" aria-live="polite">
        {t('drag_to_move')}
      </span>
    </DndContext>
  );
}

function AddSection({ onClick, prominent }: { onClick(): void; prominent?: boolean }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'group flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground',
        prominent
          ? 'justify-center rounded-lg border border-dashed py-4'
          : 'h-4 opacity-60 hover:opacity-100 focus-visible:opacity-100',
      )}
    >
      {prominent ? null : <span className="h-px flex-1 bg-border group-hover:bg-border-strong" />}
      <Plus />
      {t('add_section')}
      {prominent ? null : <span className="h-px flex-1 bg-border group-hover:bg-border-strong" />}
    </button>
  );
}

function Tools({
  kind,
  id,
  hidden,
  first,
  last,
  onAct,
}: {
  kind: 'block' | 'section';
  id: string;
  hidden?: boolean;
  first?: boolean;
  last?: boolean;
  onAct: Props['onAct'];
}) {
  const { t } = useI18n();
  const b = (act: Act, label: string, icon: React.ReactNode, disabled = false) => (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      aria-label={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onAct(kind, id, act);
      }}
    >
      {icon}
    </Button>
  );
  return (
    <span className="flex shrink-0 items-center">
      {b('up', t('move_up'), <ArrowUp />, first)}
      {b('down', t('move_down'), <ArrowDown />, last)}
      {b('dup', t('duplicate'), <Copy />)}
      {b('hide', hidden ? t('show') : t('hide'), hidden ? <EyeSlash /> : <Eye />)}
      {b('del', t('delete'), <Trash />)}
    </span>
  );
}

function SectionCard({ section: s, first, last, ...p }: Props & { section: CPSection; first: boolean; last: boolean }) {
  const { t, label } = useI18n();
  const { data: schema } = useSchema();
  const layout = schema?.builder.layouts.find((l) => l.key === s.layout);
  const selected = p.sel?.kind === 'section' && p.sel.id === s.id;
  return (
    <section
      className={cn(
        'rounded-xl border bg-card',
        selected && 'border-primary ring-2 ring-primary/30',
        s.hidden && 'opacity-60',
      )}
      onClick={() => p.onSelect({ kind: 'section', id: s.id })}
    >
      <div className="flex items-center gap-2 border-b px-3 py-1.5">
        <button
          type="button"
          className="me-auto truncate text-start text-xs font-medium text-muted-foreground"
          onClick={() => p.onSelect({ kind: 'section', id: s.id })}
        >
          {t('section')} · {layout ? label(layout.label) : s.layout}
          {s.anchor ? ` · #${s.anchor}` : ''}
        </button>
        <Tools kind="section" id={s.id} hidden={s.hidden} first={first} last={last} onAct={p.onAct} />
      </div>
      <div
        className="grid gap-2 p-2"
        style={{
          gridTemplateColumns: (layout?.cols ?? s.columns.map(() => 1)).map((c) => `minmax(0, ${c}fr)`).join(' '),
        }}
      >
        {s.columns.map((col, ci) => (
          <Column key={ci} {...p} section={s} ci={ci} blocks={col} />
        ))}
      </div>
    </section>
  );
}

function Column({ section: s, ci, blocks, ...p }: Props & { section: CPSection; ci: number; blocks: CPBlock[] }) {
  const { t } = useI18n();
  const { setNodeRef, isOver } = useDroppable({ id: `col:${s.id}:${ci}` });
  return (
    <SortableContext items={blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
      <div
        ref={setNodeRef}
        className={cn('flex min-h-14 flex-col gap-1.5 rounded-lg bg-muted/50 p-1.5', isOver && 'bg-primary-soft')}
      >
        {blocks.map((b, bi) => (
          <BlockCard key={b.id} block={b} first={bi === 0} last={bi === blocks.length - 1} {...p} />
        ))}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="justify-start text-muted-foreground"
          onClick={(e) => {
            e.stopPropagation();
            p.onAddBlock({ sid: s.id, col: ci, index: blocks.length });
          }}
        >
          <Plus data-icon="inline-start" />
          {blocks.length ? t('add_block') : `${t('empty_column')} · ${t('add_block')}`}
        </Button>
      </div>
    </SortableContext>
  );
}

function BlockCard({ block: b, ...p }: Props & { block: CPBlock; first: boolean; last: boolean }) {
  const { t, label } = useI18n();
  const { data: schema } = useSchema();
  const def = schema?.builder.blocks.find((x) => x.type === b.type);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: b.id,
  });
  const selected = p.sel?.kind === 'block' && p.sel.id === b.id;
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      onClick={(e) => {
        e.stopPropagation();
        p.onSelect({ kind: 'block', id: b.id });
      }}
      className={cn(
        'group flex items-center gap-1.5 rounded-md border bg-background px-1.5 py-1.5',
        selected && 'border-primary ring-2 ring-primary/30',
        b.hidden && 'opacity-60',
        isDragging && 'relative z-10 shadow-lg',
      )}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={t('drag_to_move')}
        className="flex size-6 shrink-0 cursor-grab touch-none items-center justify-center rounded text-muted-foreground hover:bg-accent"
      >
        <DotsSixVertical />
      </button>
      <BlockIcon name={def?.icon} className="size-4 shrink-0 text-muted-foreground" />
      <button
        type="button"
        className="min-w-0 flex-1 text-start"
        onClick={() => p.onSelect({ kind: 'block', id: b.id })}
      >
        <span className="block truncate text-sm font-medium">{def ? label(def.label) : b.type}</span>
        <span className="block truncate text-xs text-muted-foreground" dir="auto">
          {summary(b)}
        </span>
      </button>
      <span className="hidden group-hover:flex group-focus-within:flex">
        <Tools kind="block" id={b.id} hidden={b.hidden} onAct={p.onAct} />
      </span>
    </div>
  );
}
