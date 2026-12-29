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
import {
  ArrowDown,
  ArrowUp,
  Copy,
  DotsSixVertical,
  DotsThree,
  Eye,
  EyeSlash,
  Plus,
  Trash,
} from '@phosphor-icons/react';
import { Fragment } from 'react';
import { blockDef } from './defs';
import { sectionZone, type CPBlock, type CPSection, type Field } from '@craeftware/schema';
import { useSchema } from '@/api/schema';
import { holdsAddress } from '@/fields/LinkPicker';
import { useI18n } from '@/i18n/i18n';
import { Button } from '@craeftware/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@craeftware/ui/dropdown-menu';
import { useIsMobile } from '@craeftware/ui/hooks/use-mobile';
import { cn } from '@craeftware/ui/lib/utils';
import { BlockIcon } from './BlockIcon';
import type { Zone } from './Inspector';
import { useDragMessages } from '@/fields/dragMessages';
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

/**
 * What a block shows, in a line: its title or text, its image or video's name, its buttons; never a
 * setting's code. `fields` tell which values are content.
 */
const FIRST = 'title heading question text body quote value label name intro lead caption'.split(' ');
const fileName = (src: string) => {
  const last = src.split(/[?#]/)[0]!.split('/').filter(Boolean).at(-1) ?? src;
  try {
    // uploads end with a random part: facade-9b237754.png
    return decodeURIComponent(last).replace(/-[0-9a-f]{8}(?=\.\w+$)/, '');
  } catch {
    return last;
  }
};
export function blockContent(
  data: Record<string, any> | undefined,
  fields: readonly Field[] | undefined,
): { text: string; image?: string } {
  const list = [...(fields ?? [])].sort((a, b) => {
    const at = (f: Field) => (FIRST.includes(f.name) ? FIRST.indexOf(f.name) : FIRST.length);
    return at(a) - at(b);
  });
  let text = '';
  let image: string | undefined;
  const take = (s: string) => {
    if (!text) text = s;
  };
  for (const f of list) {
    const v = data?.[f.name];
    if (!v) continue;
    if (f.type === 'text' || f.type === 'textarea' || f.type === 'richtext') {
      if (typeof v === 'string' && !holdsAddress(f)) take(strip(v));
    } else if (f.type === 'link') take(strip(v.label));
    else if (f.type === 'image') {
      if (v.src) image ??= String(v.src);
    } else if (f.type === 'list' && Array.isArray(v) && v.length) {
      const names = v.map((x) => blockContent(x, f.fields));
      image ??= names.find((x) => x.image)?.image;
      take(
        names
          .map((x) => x.text)
          .filter(Boolean)
          .join(' · '),
      );
    } else if (f.type === 'group') {
      const inner = blockContent(v, f.fields);
      image ??= inner.image;
      take(inner.text);
    }
  }
  // no words: the name of its picture or its film
  for (const f of list) {
    const v = data?.[f.name];
    if (f.type === 'image' && v?.src) take(strip(v.alt) || fileName(v.src));
    if (f.type === 'video' && v?.src) take(/^https?:/.test(v.src) ? String(v.src) : fileName(v.src));
  }
  return { text: text.slice(0, 160), image };
}

export function Outline(p: Props) {
  const { t, label } = useI18n();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const { data: schema } = useSchema();
  const spoken = useDragMessages((id) => {
    const at = locate(p.sections, String(id));
    if (!at) return t('empty_column');
    const def = blockDef(schema, at.block.type);
    return blockContent(at.block.data, def?.fields).text || (def ? label(def.label) : at.block.type);
  });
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
    <DndContext sensors={sensors} collisionDetection={closestCorners} onDragEnd={onDragEnd} accessibility={spoken}>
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
        'group flex items-center gap-2 rounded-md text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
        prominent ? 'justify-center rounded-lg border border-dashed py-4' : 'h-6',
      )}
    >
      {prominent ? null : <span className="h-px flex-1 bg-border group-hover:bg-border-strong" />}
      <Plus />
      {t('add_section')}
      {prominent ? null : <span className="h-px flex-1 bg-border group-hover:bg-border-strong" />}
    </button>
  );
}

/** What can be done with a block or a section: buttons with room, a menu without. */
function Tools({
  kind,
  id,
  name,
  hidden,
  first,
  last,
  menu,
  onAct,
}: {
  kind: 'block' | 'section';
  id: string;
  name: string;
  hidden?: boolean;
  first?: boolean;
  last?: boolean;
  menu?: boolean;
  onAct: Props['onAct'];
}) {
  const { t } = useI18n();
  const mobile = useIsMobile();
  const all: { act: Act; label: string; icon: React.ReactNode; off?: boolean }[] = [
    { act: 'up', label: t('move_up'), icon: <ArrowUp />, off: first },
    { act: 'down', label: t('move_down'), icon: <ArrowDown />, off: last },
    { act: 'dup', label: t('duplicate'), icon: <Copy /> },
    { act: 'hide', label: hidden ? t('show') : t('hide'), icon: hidden ? <EyeSlash /> : <Eye /> },
    { act: 'del', label: t('delete'), icon: <Trash /> },
  ];
  if (menu || mobile)
    return (
      <span className="shrink-0" onClick={(e) => e.stopPropagation()}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size={mobile ? 'icon' : 'icon-sm'}
              aria-label={t('actions_for', { name })}
            >
              <DotsThree weight="bold" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {all.map((x) => (
              <Fragment key={x.act}>
                {x.act === 'del' ? <DropdownMenuSeparator /> : null}
                <DropdownMenuItem
                  disabled={x.off}
                  variant={x.act === 'del' ? 'destructive' : 'default'}
                  onSelect={() => onAct(kind, id, x.act)}
                >
                  {x.icon}
                  {x.label}
                </DropdownMenuItem>
              </Fragment>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </span>
    );
  return (
    <span className="flex shrink-0 items-center">
      {all.map((x) => (
        <Button
          key={x.act}
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={t('about', { name: x.label, text: name })}
          title={x.label}
          disabled={x.off}
          onClick={(e) => {
            e.stopPropagation();
            onAct(kind, id, x.act);
          }}
        >
          {x.icon}
        </Button>
      ))}
    </span>
  );
}

function SectionCard({ section: s, first, last, ...p }: Props & { section: CPSection; first: boolean; last: boolean }) {
  const { t, label } = useI18n();
  const { data: schema } = useSchema();
  const layout = schema?.builder.layouts.find((l) => l.key === s.layout);
  const selected = p.sel?.kind === 'section' && p.sel.id === s.id;
  const mobile = useIsMobile();
  const name = `${t('section')} · ${layout ? label(layout.label) : s.layout}`;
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
          {name}
          {s.anchor ? ` · #${s.anchor}` : ''}
        </button>
        <Tools kind="section" id={s.id} name={name} hidden={s.hidden} first={first} last={last} onAct={p.onAct} />
      </div>
      <div
        className="grid gap-2 p-2"
        style={{
          // columns side by side need room: on a phone they follow each other, as on the site
          gridTemplateColumns: mobile
            ? 'minmax(0, 1fr)'
            : (layout?.cols ?? s.columns.map(() => 1)).map((c) => `minmax(0, ${c}fr)`).join(' '),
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
  const def = blockDef(schema, b.type);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: b.id,
  });
  const selected = p.sel?.kind === 'block' && p.sel.id === b.id;
  const type = def ? label(def.label) : b.type;
  const content = blockContent(b.data, def?.fields);
  const name = content.text ? t('about', { name: type, text: content.text.slice(0, 40) }) : type;
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      onClick={(e) => {
        e.stopPropagation();
        p.onSelect({ kind: 'block', id: b.id });
      }}
      className={cn(
        'flex items-center gap-1.5 rounded-md border bg-background px-1.5 py-1.5',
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
        aria-label={t('move_named', { name })}
        className="flex size-7 shrink-0 cursor-grab touch-none items-center justify-center rounded text-muted-foreground hover:bg-accent"
      >
        <DotsSixVertical />
      </button>
      {content.image ? (
        <img src={content.image} alt="" loading="lazy" className="size-8 shrink-0 rounded-sm bg-muted object-cover" />
      ) : (
        <BlockIcon name={def?.icon} className="mx-2 size-4 shrink-0 text-muted-foreground" />
      )}
      <button
        type="button"
        className="min-w-0 flex-1 rounded-sm text-start outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => p.onSelect({ kind: 'block', id: b.id })}
      >
        {content.text ? (
          <>
            <span className="block truncate text-sm font-medium" dir="auto">
              {content.text}
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              {type}
              {b.hidden ? ` · ${t('hidden_on_site')}` : ''}
            </span>
          </>
        ) : (
          <>
            <span className="block truncate text-sm font-medium">{type}</span>
            {def?.fields.some((f) => f.type !== 'select' && f.type !== 'boolean') ? (
              <span className="block truncate text-xs text-foreground-subtle">{t('block_empty')}</span>
            ) : null}
          </>
        )}
      </button>
      <Tools kind="block" id={b.id} name={name} hidden={b.hidden} menu onAct={p.onAct} />
    </div>
  );
}
