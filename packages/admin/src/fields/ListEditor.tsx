/*
 * A list of items (slides, team members, FAQ entries…): add, duplicate, remove, reorder by drag and
 * drop or with the move buttons (keyboard). Items carry no id, so the editor keeps stable keys of its
 * own alongside the value; an item being typed in never remounts.
 */
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ArrowDown,
  ArrowUp,
  CaretDown,
  Copy,
  DotsSixVertical,
  DotsThree,
  Images,
  Plus,
  Trash,
} from '@phosphor-icons/react';
import { useState } from 'react';
import type { Field } from '@craeftware/schema';
import { useI18n } from '@/i18n/i18n';
import { Button } from '@craeftware/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@craeftware/ui/dropdown-menu';
import { MediaPicker } from '@/media/MediaPicker';
import { cn } from '@craeftware/ui/lib/utils';
import { useDragMessages } from './dragMessages';
import type { EditorProps } from './FieldEditor';
import { FieldsForm } from './FieldsForm';
import { FieldPath, useFieldPath, useRevealInside } from './reveal';

type Item = Record<string, any>;
let seq = 0;
const newKey = () => `i${++seq}`;

/** An empty item: each field's natural empty value. */
export function emptyItem(fields: readonly Field[]): Item {
  const out: Item = {};
  for (const f of fields) {
    if (f.type === 'boolean') out[f.name] = false;
    else if (f.type === 'list') out[f.name] = [];
    else if (f.type === 'group') out[f.name] = emptyItem(f.fields);
    else if (f.type === 'image' || f.type === 'video') out[f.name] = { src: '' };
    else if (f.type === 'link') out[f.name] = { label: '', href: '' };
    else if (f.type === 'reference') out[f.name] = f.multiple ? [] : '';
    else if (f.type === 'number') out[f.name] = null;
    else out[f.name] = '';
  }
  return out;
}

/** The title shown on a folded item: its `itemLabel` field, else its first filled text field. */
function itemTitle(field: Extract<Field, { type: 'list' }>, item: Item): string {
  const strip = (v: unknown) =>
    String(v ?? '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  if (field.itemLabel) {
    const v = item?.[field.itemLabel];
    return strip(typeof v === 'object' && v ? (v.label ?? v.alt ?? '') : v);
  }
  for (const f of field.fields)
    if ((f.type === 'text' || f.type === 'textarea') && strip(item?.[f.name])) return strip(item[f.name]);
  return '';
}

export function ListEditor({ field, value, hint, onChange }: EditorProps<Item[] | undefined>) {
  const { t, label, dir } = useI18n();
  const items = Array.isArray(value) ? value : [];
  const [stored, setKeys] = useState<string[]>(() => items.map(() => newKey()));
  // one key per item; a list replaced from outside (history, reset) gets new keys
  let keys = stored;
  if (stored.length !== items.length) {
    keys = items.map(() => newKey());
    setKeys(keys);
  }
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const path = useFieldPath();
  useRevealInside(path, (rest) => {
    const k = keys[Number(rest.split('.')[0])];
    if (k) setOpen((o) => new Set(o).add(k));
  });
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const titleOf = (i: number) =>
    (field.type === 'list' && items[i] && itemTitle(field, items[i])) || t('item_n', { n: i + 1 });
  const spoken = useDragMessages((id) => titleOf(keys.indexOf(String(id))));
  if (field.type !== 'list') return null;
  // a list of pictures (a gallery, logos): several can be added at once, and each shows its own
  const picture = field.fields.find((x) => x.type === 'image');
  const pictures = field.fields[0]?.type === 'image' ? field.fields[0] : undefined;
  const name = field.itemName ? label(field.itemName) : '';

  const commit = (next: Item[], nextKeys: string[]) => {
    setKeys(nextKeys);
    onChange(next);
  };
  const add = () => {
    const k = newKey();
    commit([...items, emptyItem(field.fields)], [...keys, k]);
    setOpen((o) => new Set(o).add(k));
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= items.length) return;
    commit(arrayMove(items, from, to), arrayMove(keys, from, to));
  };
  const remove = (i: number) =>
    commit(
      items.filter((_, j) => j !== i),
      keys.filter((_, j) => j !== i),
    );
  const duplicate = (i: number) => {
    const k = newKey();
    commit(
      [...items.slice(0, i + 1), structuredClone(items[i]), ...items.slice(i + 1)],
      [...keys.slice(0, i + 1), k, ...keys.slice(i + 1)],
    );
    setOpen((o) => new Set(o).add(k));
  };
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    move(keys.indexOf(String(e.active.id)), keys.indexOf(String(e.over.id)));
  };
  const toggle = (k: string) =>
    setOpen((o) => {
      const n = new Set(o);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  return (
    <fieldset className="min-w-0 rounded-lg border">
      <legend className="ms-3 px-1 text-sm font-medium">{label(field.label)}</legend>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd} accessibility={spoken}>
        <SortableContext items={keys} strategy={verticalListSortingStrategy}>
          <ol className="flex flex-col gap-2 p-3" dir={dir}>
            {items.length === 0 ? <li className="py-2 text-center text-muted-foreground">{t('empty_list')}</li> : null}
            {items.map((item, i) => {
              const k = keys[i]!;
              return (
                <SortableItem
                  key={k}
                  id={k}
                  title={titleOf(i)}
                  image={picture ? (item?.[picture.name]?.src ?? '') : undefined}
                  open={open.has(k)}
                  onToggle={() => toggle(k)}
                  onUp={i > 0 ? () => move(i, i - 1) : undefined}
                  onDown={i < items.length - 1 ? () => move(i, i + 1) : undefined}
                  onDuplicate={() => duplicate(i)}
                  onRemove={() => remove(i)}
                >
                  <FieldPath value={`${path}${i}.`}>
                    <FieldsForm
                      fields={field.fields}
                      value={item}
                      hint={Array.isArray(hint) ? hint[i] : undefined}
                      onChange={(next) =>
                        commit(
                          items.map((x, j) => (j === i ? next : x)),
                          keys,
                        )
                      }
                    />
                  </FieldPath>
                </SortableItem>
              );
            })}
          </ol>
        </SortableContext>
      </DndContext>
      <div className="flex flex-wrap gap-1 border-t px-3 py-2">
        <Button type="button" variant="ghost" size="sm" onClick={add}>
          <Plus data-icon="inline-start" />
          {name ? t('add_named', { name }) : t('add_item')}
        </Button>
        {pictures ? (
          <MediaPicker
            kind="image"
            onPickMany={(list) =>
              commit(
                [
                  ...items,
                  ...list.map((m) => ({
                    ...emptyItem(field.fields),
                    [pictures.name]: { src: m.url, alt: m.alt ?? '' },
                  })),
                ],
                [...keys, ...list.map(newKey)],
              )
            }
          >
            <Button type="button" variant="ghost" size="sm">
              <Images data-icon="inline-start" />
              {t('choose_images')}
            </Button>
          </MediaPicker>
        ) : null}
      </div>
    </fieldset>
  );
}

function SortableItem({
  id,
  title,
  image,
  open,
  onToggle,
  onUp,
  onDown,
  onDuplicate,
  onRemove,
  children,
}: {
  id: string;
  title: string;
  /** Its picture, '' when it has none yet; undefined when its items have no picture. */
  image?: string;
  open: boolean;
  onToggle(): void;
  onUp?: () => void;
  onDown?: () => void;
  onDuplicate(): void;
  onRemove(): void;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id,
  });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn('@container rounded-md border bg-card', isDragging && 'relative z-10 shadow-lg')}
    >
      <div className="flex items-center gap-1 px-1.5 py-1">
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={t('move_named', { name: title })}
          className="flex size-7 cursor-grab touch-none items-center justify-center rounded text-muted-foreground hover:bg-accent active:cursor-grabbing"
        >
          <DotsSixVertical />
        </button>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-2 rounded px-1 py-1 text-start hover:bg-accent"
        >
          <CaretDown className={cn('size-3.5 shrink-0 transition-transform', !open && '-rotate-90 rtl:rotate-90')} />
          {image ? <img src={image} alt="" className="size-7 shrink-0 rounded-sm bg-muted object-cover" /> : null}
          <span className="truncate" dir="auto">
            {title}
          </span>
        </button>
        {/* one menu where the row is narrow, buttons where there is room */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="@sm:hidden"
              aria-label={t('actions_for', { name: title })}
            >
              <DotsThree weight="bold" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {onUp ? (
              <DropdownMenuItem onSelect={onUp}>
                <ArrowUp />
                {t('move_up')}
              </DropdownMenuItem>
            ) : null}
            {onDown ? (
              <DropdownMenuItem onSelect={onDown}>
                <ArrowDown />
                {t('move_down')}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onSelect={onDuplicate}>
              <Copy />
              {t('duplicate')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onRemove}>
              <Trash />
              {t('remove')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="hidden items-center gap-1 @sm:flex">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onUp}
            disabled={!onUp}
            aria-label={t('move_up')}
          >
            <ArrowUp />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onDown}
            disabled={!onDown}
            aria-label={t('move_down')}
          >
            <ArrowDown />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" onClick={onDuplicate} aria-label={t('duplicate')}>
            <Copy />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" onClick={onRemove} aria-label={t('remove')}>
            <Trash />
          </Button>
        </div>
      </div>
      {open ? <div className="border-t p-3">{children}</div> : null}
    </li>
  );
}
