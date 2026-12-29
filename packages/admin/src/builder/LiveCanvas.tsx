/*
 * The live canvas: the site's own page in a frame (`?fk-edit=1`), showing the added sections as
 * they are edited and sending back what the user does there (docs/preview-protocol.md). Messages
 * are taken only from that frame and the site's origin, and every value is checked. A site that
 * doesn't answer `fk:ready` doesn't speak the protocol: the screen goes to the outline.
 */
import { DeviceMobile, Monitor } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { toast } from '@craeftware/ui/toast';
import type { CPSection } from '@craeftware/schema';
import { siteHref } from '@/app/format';
import { useI18n } from '@/i18n/i18n';
import { Button } from '@craeftware/ui/button';
import { Skeleton } from '@craeftware/ui/empty-state';
import { cn } from '@craeftware/ui/lib/utils';
import type { BuilderApi } from './Builder';
import type { Zone } from './Inspector';
import { locate, updateBlock, type BlockTarget, type Sel } from './model';

const isId = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,80}$/.test(v);
const isZone = (v: unknown): v is string =>
  v === 'top' || v === 'bottom' || (typeof v === 'string' && /^after:[\w-]{1,60}$/.test(v));
const isIndex = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 1000;
const FIELD = /^[a-z][a-z0-9_]{0,40}(\.\d{1,3}\.[a-z][a-z0-9_]{0,40})?$/i;

/** Applies a text typed in the page: field `title`, or `items.2.title` in a list. */
export function applyEdit(sections: CPSection[], id: string, f: string, value: string): CPSection[] {
  const at = locate(sections, id);
  if (!at || !FIELD.test(f)) return sections;
  const [name, i, sub] = f.split('.') as [string, string?, string?];
  const b = at.block;
  const v = value.slice(0, 20000);
  if (sub === undefined) return updateBlock(sections, { ...b, data: { ...b.data, [name]: v } });
  const list = Array.isArray(b.data?.[name]) ? b.data[name].slice() : [];
  if (!list[Number(i)]) return sections;
  list[Number(i)] = { ...list[Number(i)], [sub]: v };
  return updateBlock(sections, { ...b, data: { ...b.data, [name]: list } });
}

export function LiveCanvas({
  siteUrl,
  route,
  locale,
  sections,
  sel,
  setSel,
  actions,
  undo,
  onSave,
  onZones,
  onEdit,
  onSilent,
}: {
  siteUrl: string;
  route: string;
  /** The language edited, for the site to show. */
  locale: string;
  sections: CPSection[];
  sel: Sel;
  setSel(s: Sel): void;
  actions: BuilderApi;
  undo: { undo(): void; redo(): void };
  onSave(): void;
  onZones(z: Zone[]): void;
  onEdit(next: (s: CPSection[]) => CPSection[], key: string): void;
  /** The site never answered. */
  onSilent(): void;
}) {
  const { t } = useI18n();
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const origin = new URL(siteUrl).origin;
  const src = `${siteHref(siteUrl, route)}${route.includes('?') ? '&' : '?'}fk-edit=1&fk-locale=${locale}`;
  const post = (m: Record<string, unknown>) => frame.current?.contentWindow?.postMessage(m, origin);
  const sendRef = useRef<() => void>(() => {});
  const show = (d: typeof device) => {
    if (d === device) return;
    // another frame: it says again when it is ready
    setReady(false);
    setLoaded(false);
    setDevice(d);
  };

  // the latest handlers, for the message listener registered once
  const live = useRef({ sections, sel, setSel, actions, undo, onSave, onZones, onEdit });
  useEffect(() => {
    live.current = { sections, sel, setSel, actions, undo, onSave, onZones, onEdit };
  });

  useEffect(() => {
    const zonesOf = (list: unknown): Zone[] =>
      Array.isArray(list)
        ? list
            .filter((z) => isZone(z?.id))
            .slice(0, 60)
            .map((z) => ({ id: z.id, label: typeof z.label === 'string' && z.label ? z.label.slice(0, 120) : z.id }))
        : [];
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== origin || e.source !== frame.current?.contentWindow) return;
      const m = e.data;
      if (!m || typeof m.type !== 'string' || !m.type.startsWith('fk:')) return;
      const L = live.current;
      switch (m.type) {
        case 'fk:ready':
        case 'fk:zones': {
          const z = zonesOf(m.zones);
          if (z.length) L.onZones(z);
          if (m.type === 'fk:ready') {
            setReady(true);
            // a page that loaded again starts from nothing
            sendRef.current();
          }
          return;
        }
        case 'fk:select':
          if (m.sel === null) L.setSel(null);
          else if (isId(m.sel?.id) && (m.sel.kind === 'block' || m.sel.kind === 'section'))
            L.setSel({ kind: m.sel.kind, id: m.sel.id });
          return;
        case 'fk:act':
          if (
            isId(m.id) &&
            (m.kind === 'block' || m.kind === 'section') &&
            ['up', 'down', 'dup', 'hide', 'del'].includes(m.act)
          )
            L.actions.act(m.kind, m.id, m.act);
          return;
        case 'fk:add-section':
          if (isIndex(m.index) && isZone(m.zone)) L.actions.askSection(m.index, m.zone);
          return;
        case 'fk:add-block':
          if (isId(m.sid) && isIndex(m.col) && isIndex(m.index))
            L.actions.askBlock({ sid: m.sid, col: m.col, index: m.index });
          return;
        case 'fk:drop': {
          const w = m.what ?? {};
          const to = m.to ?? {};
          const col: BlockTarget | null =
            to.kind === 'col' && isId(to.sid) && isIndex(to.col) && isIndex(to.index)
              ? { sid: to.sid, col: to.col, index: to.index }
              : null;
          if (w.kind === 'new' && typeof w.type === 'string' && col) L.actions.addBlock(col, w.type);
          else if (w.kind === 'block' && isId(w.id) && col) L.actions.move(w.id, col);
          else if (w.kind === 'section' && isId(w.id) && to.kind === 'gap' && isIndex(to.index) && isZone(to.zone))
            L.actions.moveSectionTo(w.id, to.index, to.zone);
          return;
        }
        case 'fk:edit':
          if (isId(m.id) && typeof m.f === 'string' && typeof m.value === 'string')
            L.onEdit((s) => applyEdit(s, m.id, m.f, m.value), `edit:${m.id}:${m.f}`);
          return;
        case 'fk:key': {
          const key = typeof m.key === 'string' ? m.key.toLowerCase() : '';
          if (m.mod && key === 's') L.onSave();
          else if (m.mod && key === 'z') (m.shift ? L.undo.redo : L.undo.undo)();
          else if (m.mod && key === 'y') L.undo.redo();
          else if ((key === 'delete' || key === 'backspace') && L.sel && 'id' in L.sel)
            L.actions.act(L.sel.kind, L.sel.id, 'del');
          else if (key === 'escape') L.setSel(null);
          return;
        }
        case 'fk:page-link':
          toast(t('preview'), { description: t('page_blocks_lead') });
          return;
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [origin, t]);

  // every change reaches the page
  const selForSite = sel && 'id' in sel ? sel : null;
  const state = JSON.stringify({ sections, sel: selForSite });
  useEffect(() => {
    sendRef.current = () => post({ type: 'fk:state', ...JSON.parse(state) });
    if (ready) sendRef.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, state]);

  // no answer some time after the page loaded, or at all: this site has no live canvas
  const [loaded, setLoaded] = useState(false);
  const silent = useRef(onSilent);
  useEffect(() => {
    silent.current = onSilent;
  });
  useEffect(() => {
    if (ready) return;
    const id = setTimeout(() => silent.current(), loaded ? 3000 : 12_000);
    return () => clearTimeout(id);
  }, [ready, loaded]);

  return (
    <div
      className="flex h-[calc(100svh-10.75rem)] flex-col overflow-hidden rounded-xl border bg-muted"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-center gap-1 border-b bg-background p-1.5">
        <Button
          size="sm"
          variant={device === 'desktop' ? 'secondary' : 'ghost'}
          onClick={() => show('desktop')}
          aria-pressed={device === 'desktop'}
        >
          <Monitor data-icon="inline-start" />
          {t('preview_desktop')}
        </Button>
        <Button
          size="sm"
          variant={device === 'mobile' ? 'secondary' : 'ghost'}
          onClick={() => show('mobile')}
          aria-pressed={device === 'mobile'}
        >
          <DeviceMobile data-icon="inline-start" />
          {t('preview_mobile')}
        </Button>
      </div>
      <div className="relative flex flex-1 justify-center overflow-hidden">
        {ready ? null : (
          <div role="status" className="absolute inset-0 z-[1] flex flex-col gap-4 bg-background p-6">
            <p className="text-sm text-muted-foreground">{t('canvas_opening')}</p>
            <Skeleton className="h-40 w-full" />
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-5 w-1/2" />
          </div>
        )}
        <iframe
          ref={frame}
          key={device}
          src={src}
          title={t('live_canvas')}
          onLoad={() => setLoaded(true)}
          className={cn('h-full border-0 bg-white', device === 'mobile' ? 'w-[390px] shadow-lg' : 'w-full')}
        />
      </div>
    </div>
  );
}
