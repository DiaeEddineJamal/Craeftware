/*
 * The back office's menu: the order inside each group, a name per language, what is hidden. A row is moved
 * by dragging its handle, or with the arrows on it: one place at a time, at once, with nothing to pick up first.
 */
import { closestCenter, DndContext, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { DotsSixVertical, Eye, EyeSlash, PencilSimple } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { BRAND_TEXT_MAX, labelText, type BrandMenuEntry, type MenuGroup } from '@craeftware/schema';
import { Button } from '@craeftware/ui/button';
import { Input } from '@craeftware/ui/input';
import { cn } from '@craeftware/ui/lib/utils';
import { useI18n } from '@/i18n/i18n';
import { UI_LOCALES, type MessageKey } from '@/i18n/messages';
import { fieldId, useBrand, useField } from './context';
import { LanguageChoice, Origin, Problems, Unsaved } from './Fields';
import { menuEntries, menuRows, moveRow, type MenuRow } from './model';

const GROUP: Record<MenuGroup, MessageKey | null> = {
  home: null,
  content: 'brand_menu_content',
  appearance: 'brand_menu_appearance',
  management: 'brand_menu_management',
  admin: 'brand_menu_admin',
};

export function MenuEditor() {
  const { t } = useI18n();
  const { identity, lang, set } = useBrand();
  const { value, problems } = useField('menu');
  const [said, setSaid] = useState('');
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const id = fieldId('menu');
  if (!identity.menu.length) return <p className="text-sm text-pretty text-muted-foreground">{t('brand_menu_wait')}</p>;

  const rows = menuRows(identity.menu, value as BrandMenuEntry[] | undefined);
  const nameOf = (r: MenuRow) => r.names[lang] || labelText(r.label, lang, identity.site?.defaultLocale ?? 'fr');
  const write = (next: MenuRow[]) => set('menu', menuEntries(next, identity.menu));
  const change = (key: string, over: Partial<MenuRow>) =>
    write(rows.map((r) => (r.key === key ? { ...r, ...over } : r)));
  const move = (key: string, to: number | string) => {
    const next = moveRow(rows, key, to);
    write(next);
    const row = next.find((r) => r.key === key)!;
    const peers = next.filter((r) => r.group === row.group);
    setSaid(t('brand_menu_at', { name: nameOf(row), n: peers.indexOf(row) + 1, total: peers.length }));
  };
  const onDragEnd = (e: DragEndEvent) => {
    if (e.over && e.over.id !== e.active.id) move(String(e.active.id), String(e.over.id));
  };
  const groups = [...new Set(rows.map((r) => r.group))];
  return (
    <div className="grid gap-4" data-field="menu">
      <div className="flex min-h-5 items-center gap-2">
        <LanguageChoice />
        <Unsaved path="menu" />
        <span className="ms-auto">
          <Origin path="menu" />
        </span>
      </div>
      <p className="text-xs text-pretty text-muted-foreground">{t('brand_menu_hint')}</p>
      {problems.length ? <Problems path="menu" id={`${id}-problem`} /> : null}
      <div id={id} tabIndex={-1} className="grid gap-4 outline-none">
        {groups.map((g) => {
          const list = rows.filter((r) => r.group === g);
          const title = GROUP[g];
          return (
            <div key={g} className="grid gap-1">
              {title ? <h3 className="text-xs text-foreground-subtle">{t(title)}</h3> : null}
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
                <SortableContext items={list.map((r) => r.key)} strategy={verticalListSortingStrategy}>
                  <ul className="divide-y rounded-lg border">
                    {list.map((r, i) => (
                      <Row
                        key={r.key}
                        row={r}
                        name={nameOf(r)}
                        usual={labelText(r.label, lang, identity.site?.defaultLocale ?? 'fr')}
                        alone={list.length < 2}
                        onMove={(by) => {
                          if (list[i + by]) move(r.key, by);
                        }}
                        onName={(v) => {
                          const names = { ...r.names, [lang]: v };
                          if (!v) delete names[lang];
                          change(r.key, { names });
                        }}
                        onHide={() => change(r.key, { hidden: !r.hidden })}
                      />
                    ))}
                  </ul>
                </SortableContext>
              </DndContext>
            </div>
          );
        })}
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {said}
      </p>
    </div>
  );
}

function Row({
  row,
  name,
  usual,
  alone,
  onMove,
  onName,
  onHide,
}: {
  row: MenuRow;
  name: string;
  /** Its name without the client's. */
  usual: string;
  /** The only one of its group: nowhere to go. */
  alone: boolean;
  onMove(by: number): void;
  onName(v: string): void;
  onHide(): void;
}) {
  const { t } = useI18n();
  const { lang } = useBrand();
  const [renaming, setRenaming] = useState(false);
  const pencil = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (renaming) field.current?.select();
  }, [renaming]);
  const { listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: row.key,
    disabled: alone,
    // a move shows at once: only the other rows, making room under the pointer, slide
    animateLayoutChanges: () => false,
  });
  const language = UI_LOCALES.find((l) => l.code === lang)!;
  const close = () => {
    setRenaming(false);
    pencil.current?.focus();
  };
  const home = row.key === 'dashboard';
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn('bg-background first:rounded-t-lg last:rounded-b-lg', isDragging && 'relative z-10 shadow-md')}
    >
      <div className="flex h-10 items-center gap-1 px-1.5">
        {home || alone ? (
          <span className="w-7 shrink-0" />
        ) : (
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...listeners}
            aria-label={t('brand_menu_move', { name })}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
              e.preventDefault();
              onMove(e.key === 'ArrowUp' ? -1 : 1);
            }}
            className="flex size-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-foreground-subtle outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
          >
            <DotsSixVertical className="size-4" />
          </button>
        )}
        {/* beside its handle whatever its language: only the words themselves follow their own direction */}
        <span className={cn('min-w-0 flex-1 truncate text-sm', row.hidden && 'text-foreground-subtle line-through')}>
          <bdi lang={lang}>{name}</bdi>
        </span>
        {home ? <span className="px-1 text-xs text-foreground-subtle">{t('brand_menu_first')}</span> : null}
        <Button
          ref={pencil}
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-expanded={renaming}
          aria-label={t('brand_menu_rename', { name })}
          title={t('brand_menu_rename', { name })}
          onClick={() => setRenaming(!renaming)}
          className="text-muted-foreground"
        >
          <PencilSimple />
        </Button>
        {home ? null : (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t(row.hidden ? 'brand_menu_show' : 'brand_menu_hide', { name })}
            title={t(row.hidden ? 'brand_menu_show' : 'brand_menu_hide', { name })}
            onClick={onHide}
            className="text-muted-foreground"
          >
            {row.hidden ? <EyeSlash /> : <Eye />}
          </Button>
        )}
      </div>
      {renaming ? (
        <div className="px-2 pb-2">
          <Input
            ref={field}
            autoFocus
            aria-label={t('brand_menu_name', { name: usual, language: language.label })}
            lang={lang}
            dir={language.dir}
            maxLength={BRAND_TEXT_MAX.menu}
            placeholder={usual}
            value={row.names[lang] ?? ''}
            onChange={(e) => onName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' && e.key !== 'Escape') return;
              e.preventDefault();
              e.stopPropagation();
              close();
            }}
          />
        </div>
      ) : null}
    </li>
  );
}
