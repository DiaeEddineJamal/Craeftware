/*
 * The page builder's frame, shared by new pages and blocks added to site pages: a small bar (undo,
 * redo, the page's settings), the canvas (the outline, or the live canvas inside the site), the
 * inspector of what is selected, the block and layout pickers, and the keyboard (Ctrl+Z,
 * Ctrl+Shift+Z, Delete, Escape). With room, the inspector stands beside the canvas; on a phone or
 * a tablet it slides over it.
 */
import { ArrowArcLeft, ArrowArcRight, CaretLeft, SlidersHorizontal } from '@phosphor-icons/react';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Button } from '@craeftware/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@craeftware/ui/sheet';
import { toast } from '@craeftware/ui/toast';
import type { CPSection } from '@craeftware/schema';
import { useSchema } from '@/api/schema';
import { useI18n } from '@/i18n/i18n';
import { BlockInspector, SectionInspector, type Zone } from './Inspector';
import {
  duplicateBlock,
  duplicateSection,
  insertBlock,
  locate,
  moveBlock,
  moveSection,
  newBlock,
  newSection,
  removeBlock,
  removeSection,
  stepBlock,
  stepSection,
  updateBlock,
  updateSection,
  type BlockTarget,
  type Sel,
} from './model';
import { Outline, type Act } from './Outline';
import { BlockPicker, LayoutPicker } from './Pickers';

/** An undo history of a value. Typing in the same field coalesces into one step. */
export function useUndo<T>(initial: T) {
  const [state, setState] = useState({ past: [] as T[], present: initial, future: [] as T[], key: '' });
  const set = useCallback((next: T | ((v: T) => T), key = '') => {
    setState((s) => {
      const value = typeof next === 'function' ? (next as (v: T) => T)(s.present) : next;
      if (value === s.present) return s;
      // successive edits of the same thing (keystrokes in one field) are one step
      if (key && key === s.key) return { ...s, present: value };
      return { past: [...s.past, s.present].slice(-100), present: value, future: [], key };
    });
  }, []);
  const undo = useCallback(
    () =>
      setState((s) =>
        s.past.length
          ? { past: s.past.slice(0, -1), present: s.past.at(-1)!, future: [s.present, ...s.future], key: '' }
          : s,
      ),
    [],
  );
  const redo = useCallback(
    () =>
      setState((s) =>
        s.future.length
          ? { past: [...s.past, s.present], present: s.future[0]!, future: s.future.slice(1), key: '' }
          : s,
      ),
    [],
  );
  /** The same content as the server stored it: not a step to undo. */
  const swap = useCallback((v: T) => setState((s) => ({ ...s, present: v })), []);
  const reset = useCallback((v: T) => setState({ past: [], present: v, future: [], key: '' }), []);
  return {
    value: state.present,
    set,
    undo,
    redo,
    swap,
    reset,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
  };
}

export type BuilderApi = ReturnType<typeof useBuilderActions>;

/** Every change the canvases can ask for, as one object (the live canvas messages map onto it). */
export function useBuilderActions(
  sections: CPSection[],
  setSections: (next: (s: CPSection[]) => CPSection[], key?: string) => void,
  sel: Sel,
  setSel: (s: Sel) => void,
  undo: () => void,
) {
  const { t } = useI18n();
  const { data: schema } = useSchema();
  const [blockAt, setBlockAt] = useState<BlockTarget | null>(null);
  const [sectionAt, setSectionAt] = useState<{ index: number; zone?: string } | null>(null);

  const act = (kind: 'block' | 'section', id: string, what: Act) => {
    if (kind === 'block') {
      const at = locate(sections, id);
      if (!at) return;
      if (what === 'up' || what === 'down') setSections((s) => stepBlock(s, id, what === 'up' ? -1 : 1));
      else if (what === 'dup') {
        const [next, copy] = duplicateBlock(sections, id);
        setSections(() => next);
        setSel({ kind: 'block', id: copy });
      } else if (what === 'hide') setSections((s) => updateBlock(s, { ...at.block, hidden: !at.block.hidden }));
      else if (what === 'del') {
        setSections((s) => removeBlock(s, id));
        if (sel?.kind === 'block' && 'id' in sel && sel.id === id) setSel(null);
        toast(t('deleted'), { action: { label: t('undo'), onClick: undo } });
      }
    } else {
      const s0 = sections.find((x) => x.id === id);
      if (!s0) return;
      if (what === 'up' || what === 'down') setSections((s) => stepSection(s, id, what === 'up' ? -1 : 1));
      else if (what === 'dup') {
        const [next, copy] = duplicateSection(sections, id);
        setSections(() => next);
        setSel({ kind: 'section', id: copy });
      } else if (what === 'hide') setSections((s) => updateSection(s, { ...s0, hidden: !s0.hidden }));
      else if (what === 'del') {
        setSections((s) => removeSection(s, id));
        setSel(null);
        toast(t('deleted'), { action: { label: t('undo'), onClick: undo } });
      }
    }
  };
  const addBlock = (to: BlockTarget, type: string) => {
    if (!schema) return;
    const b = newBlock(schema, type);
    setSections((s) => insertBlock(s, to, b));
    setSel({ kind: 'block', id: b.id });
  };
  const addSection = (index: number, layout: string, zone?: string) => {
    if (!schema) return;
    const s = newSection(schema, layout, zone);
    setSections((list) => moveSection([...list, s], s.id, index, zone));
    setSel({ kind: 'section', id: s.id });
  };
  const move = (id: string, to: BlockTarget) => setSections((s) => moveBlock(s, id, to));
  const moveSectionTo = (id: string, index: number, zone?: string) =>
    setSections((s) => moveSection(s, id, index, zone));

  const pickers = (
    <>
      <BlockPicker
        open={!!blockAt}
        onClose={() => setBlockAt(null)}
        onPick={(type) => blockAt && addBlock(blockAt, type)}
      />
      <LayoutPicker
        open={!!sectionAt}
        onClose={() => setSectionAt(null)}
        onPick={(layout) => sectionAt && addSection(sectionAt.index, layout, sectionAt.zone)}
      />
    </>
  );
  return {
    act,
    move,
    moveSectionTo,
    addBlock,
    askBlock: setBlockAt,
    askSection: (index: number, zone?: string) => setSectionAt({ index, zone }),
    pickers,
  };
}

const ROOM = '(min-width: 1024px)';
const useRoom = () =>
  useSyncExternalStore(
    (fn) => {
      const m = window.matchMedia(ROOM);
      m.addEventListener('change', fn);
      return () => m.removeEventListener('change', fn);
    },
    () => window.matchMedia(ROOM).matches,
    () => true,
  );

export function Builder({
  sections,
  setSections,
  sel,
  setSel,
  undo,
  zones,
  canvas,
  inspector,
  notice,
}: {
  sections: CPSection[];
  setSections(next: (s: CPSection[]) => CPSection[], key?: string): void;
  sel: Sel;
  setSel(s: Sel): void;
  undo: { undo(): void; redo(): void; canUndo: boolean; canRedo: boolean };
  zones?: Zone[];
  /** The live canvas, when the site implements it; else the outline. */
  canvas?: (actions: BuilderApi) => ReactNode;
  /** Panels of the page itself (header, SEO, links), shown when nothing in the canvas is selected. */
  inspector?: ReactNode;
  /** A line above the canvas. */
  notice?: ReactNode;
}) {
  const { t } = useI18n();
  const room = useRoom();
  // the page's own settings, over the canvas when there is no room beside it
  const [page, setPage] = useState(false);
  const actions = useBuilderActions(sections, setSections, sel, setSel, undo.undo);
  const actionsRef = useRef(actions);
  useEffect(() => {
    actionsRef.current = actions;
  });

  // shortcuts, outside text fields
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = el.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]');
      // a menu or a dialog has its own keys
      if (el.closest('[role="menu"], [role="alertdialog"]')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z' && !typing) {
        e.preventDefault();
        if (e.shiftKey) undo.redo();
        else undo.undo();
      } else if (mod && e.key.toLowerCase() === 'y' && !typing) {
        e.preventDefault();
        undo.redo();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && sel && 'id' in sel) {
        e.preventDefault();
        actionsRef.current.act(sel.kind, sel.id, 'del');
      } else if (e.key === 'Escape' && !typing) setSel(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sel, setSel, undo]);

  const block = sel?.kind === 'block' ? locate(sections, sel.id)?.block : undefined;
  const section = sel?.kind === 'section' ? sections.find((s) => s.id === sel.id) : undefined;
  const selected = block ? (
    <BlockInspector
      key={block.id}
      block={block}
      onChange={(b) => setSections((s) => updateBlock(s, b), `block:${b.id}`)}
    />
  ) : section ? (
    <SectionInspector
      key={section.id}
      section={section}
      zones={zones}
      onChange={(s) =>
        setSections((list) => {
          const moved = s.place !== section.place;
          const next = updateSection(list, s);
          // a new spot puts the section at the end of that spot
          return moved ? moveSection(next, s.id, Number.MAX_SAFE_INTEGER, s.place ?? 'bottom') : next;
        }, `section:${s.id}`)
      }
    />
  ) : null;

  return (
    <div className="flex min-h-0 flex-1 items-start">
      <div className="min-w-0 flex-1 px-4 pt-3 pb-32 md:px-6 md:pb-8" onClick={() => setSel(null)}>
        <div className="mb-3 flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          <Button
            variant="ghost"
            size="sm"
            onClick={undo.undo}
            disabled={!undo.canUndo}
            aria-label={t('undo')}
            title={`${t('undo')} (Ctrl+Z)`}
          >
            <ArrowArcLeft data-icon="inline-start" />
            <span className="max-sm:hidden">{t('undo')}</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={undo.redo}
            disabled={!undo.canRedo}
            aria-label={t('redo')}
            title={`${t('redo')} (Ctrl+Shift+Z)`}
          >
            <ArrowArcRight data-icon="inline-start" />
            <span className="max-sm:hidden">{t('redo')}</span>
          </Button>
          {!room && inspector ? (
            <Button variant="outline" size="sm" className="ms-auto whitespace-nowrap" onClick={() => setPage(true)}>
              <SlidersHorizontal data-icon="inline-start" />
              {t('page_settings')}
            </Button>
          ) : null}
        </div>
        {notice}
        {canvas ? (
          canvas(actions)
        ) : (
          <Outline
            sections={sections}
            sel={sel}
            zones={zones}
            onSelect={setSel}
            onAct={actions.act}
            onAddBlock={actions.askBlock}
            onAddSection={actions.askSection}
            onMoveBlock={actions.move}
          />
        )}
      </div>
      {room ? (
        <aside
          aria-label={selected ? t('block') : t('page_settings')}
          className="sticky top-[5.75rem] h-[calc(100svh-5.75rem)] w-80 shrink-0 overflow-y-auto border-s bg-background-subtle p-4 xl:w-96"
        >
          {selected ? (
            <>
              {inspector ? (
                <Button variant="ghost" size="sm" className="-ms-2 mb-3" onClick={() => setSel(null)}>
                  <CaretLeft data-icon="inline-start" className="rtl:-scale-x-100" />
                  {t('page_settings')}
                </Button>
              ) : null}
              {selected}
            </>
          ) : (
            (inspector ?? <p className="text-sm text-muted-foreground">{t('select_to_edit')}</p>)
          )}
        </aside>
      ) : (
        <Sheet
          open={!!selected || page}
          onOpenChange={(o) => {
            if (o) return;
            setSel(null);
            setPage(false);
          }}
        >
          <SheetContent className="w-full max-w-full gap-0 p-0 sm:max-w-md">
            <SheetHeader className="flex-row items-center border-b px-4 py-2">
              <SheetTitle className="me-auto">{selected ? t('block') : t('page_settings')}</SheetTitle>
              <Button
                size="lg"
                variant="ghost"
                onClick={() => {
                  setSel(null);
                  setPage(false);
                }}
              >
                {t('close')}
              </Button>
            </SheetHeader>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">{selected ?? inspector}</div>
          </SheetContent>
        </Sheet>
      )}
      {actions.pickers}
    </div>
  );
}
