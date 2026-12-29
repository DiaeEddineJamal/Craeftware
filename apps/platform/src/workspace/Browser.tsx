/*
 * The Atelier's browser (DECISIONS.md D115), as in Claude's desktop app: a local address (the
 * project's back office, a dev server) beside the conversation. Back, forward, reload, the address,
 * desktop / tablet / phone widths; annotate the page to tell the AI what you mean (D124: a layer on the
 * page, with a toolbar under it as in Claude's browser: pick elements, draw, write, then add it to the chat);
 * the project's servers started and stopped from here (the runner the project page uses too; a project
 * from scratch's dev server once its dev command is set in Sinopis's settings, D135);
 * expand, pop out to its own window, minimize.
 */
import {
  ArrowClockwise,
  ArrowLeft,
  ArrowRight,
  ArrowSquareOut,
  ArrowUpRight,
  ArrowUUpLeft,
  ArrowUUpRight,
  ChatCircleText,
  Circle,
  Cursor,
  CursorClick,
  DesktopTower,
  DeviceMobile,
  DeviceTablet,
  Moon,
  PencilSimple,
  Play,
  Scribble,
  Square,
  Stop,
  TextT,
  Trash,
  X,
} from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@craeftware/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@craeftware/ui/dropdown-menu';
import { Input } from '@craeftware/ui/input';
import { Spinner } from '@craeftware/ui/loader';
import { cn } from '@craeftware/ui/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@craeftware/ui/tooltip';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey } from '@/api';
import { openWindow } from '@/desktop';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { annotationAttachment, MAX_ATTACHMENTS, roomIn, uploading, useAttachments, type Capture } from './Attachments';
import { devOf, useForgeSettings } from './forge-settings';
import { useVersion, VersionStrip } from './Version';

export type BrowserCommand = { id: string; action: string; args: Record<string, unknown>; agent: string };

type RunStatus = {
  state: 'stopped' | 'starting' | 'running' | 'failed';
  port: number | null;
  url: string | null;
  /** A dev server's failure (D135): a catalogue code. */
  error?: string | null;
};
const WIDTHS = { desktop: '100%', tablet: '768px', phone: '390px' } as const;

/**
 * The annotation toolbar's tools, colours and widths (D124). The overlay accepts exactly these tools and
 * widths; for a colour it takes any `#rrggbb`, which is all it needs to put one safely in an attribute.
 */
export type AnnotationTool = 'select' | 'pen' | 'rect' | 'ellipse' | 'arrow' | 'text';
const TOOLS: { tool: AnnotationTool; label: MessageKey; icon: typeof Cursor }[] = [
  { tool: 'select', label: 'br_ann_select', icon: Cursor },
  { tool: 'pen', label: 'br_ann_pen', icon: Scribble },
  { tool: 'rect', label: 'br_ann_rect', icon: Square },
  { tool: 'ellipse', label: 'br_ann_ellipse', icon: Circle },
  { tool: 'arrow', label: 'br_ann_arrow', icon: ArrowUpRight },
  { tool: 'text', label: 'br_ann_text', icon: TextT },
];
export const COLOURS = [
  { name: 'red', value: '#e5383b' },
  { name: 'orange', value: '#f08c00' },
  { name: 'yellow', value: '#f5c400' },
  { name: 'green', value: '#2f9e44' },
  { name: 'blue', value: '#2f6fde' },
  { name: 'black', value: '#1f1f1f' },
] as const;
export const STROKES = [
  { name: 'thin', value: 2 },
  { name: 'medium', value: 4 },
  { name: 'thick', value: 8 },
] as const;
type Annotation = { canUndo: boolean; canRedo: boolean; count: number; selected: boolean };
const BLANK: Annotation = { canUndo: false, canRedo: false, count: 0, selected: false };

/** "localhost:5173/x", "5173" or a full local address: its port and path. */
export function parseAddress(text: string): { port: number; path: string } | null {
  const t = text.trim().replace(/^https?:\/\//, '');
  const m = /^(?:(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])?:?)?(\d{2,5})([/?#].*)?$/.exec(t);
  if (!m) return null;
  const port = Number(m[1]);
  const path = m[2] || '/';
  return port > 0 && port < 65536 ? { port, path: path.startsWith('/') ? path : `/${path}` } : null;
}

/** Where to go in Sinopis's browser; `at` tells a second visit to the same address from the first. */
export type Visit = { port: number; path: string; at: number };
/**
 * A click on a link to something served on this computer, which Sinopis's browser shows (D184); null for any other
 * link, for the platform's own pages and files, and when the person asks for a tab (Ctrl, the middle button…).
 */
export function localVisit(e: React.MouseEvent): { port: number; path: string } | null {
  if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return null;
  const link = (e.target as Element).closest?.('a[href]');
  if (!(link instanceof HTMLAnchorElement) || link.hasAttribute('download')) return null;
  const href = link.getAttribute('href')!;
  // written in full: what is relative is the platform's
  const where = /^http:\/\//i.test(href) ? parseAddress(href) : null;
  return where && String(where.port) !== window.location.port ? where : null;
}

function Tool({
  label,
  onClick,
  pressed,
  disabled,
  children,
}: {
  label: string;
  onClick(): void;
  pressed?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={label}
          aria-pressed={pressed}
          disabled={disabled}
          onClick={onClick}
          className={cn('shrink-0 text-muted-foreground', pressed && 'bg-primary/12 text-primary')}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** A picture no larger than an AI needs (D153): 1,024 pixels a side, about 1,000 tokens. */
async function smaller(image: string): Promise<string> {
  const img = new Image();
  img.src = image;
  await img.decode();
  const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}

export function BrowserPanel({
  projectId,
  onWhere,
  follows = true,
  handled: done,
  reloadKey,
  commands = [],
  onHandled,
  scratch = false,
  cid,
  visit,
  onVisited,
}: {
  projectId: string;
  /** The conversation beside it, whose AI's version it can show (D151). */
  cid?: string;
  /** A link clicked in the conversation (D184), to go to. */
  visit?: Visit | null;
  onVisited?(): void;
  /** A project from scratch (D126): no back office, only local addresses; a run once its dev command is set (D135). */
  scratch?: boolean;
  /** The address it shows, for its tab's name (D203); null while it shows none. */
  onWhere?(address: string | null): void;
  /** Whether it goes to the AI's version when that runs (D151): one of several browsers does. */
  follows?: boolean;
  /** The commands taken already, by any of the browsers: one is carried out once. */
  handled?: Set<string>;
  /** Changes when the AI's changes reach the project: the page reloads. */
  reloadKey?: number;
  /** The AI's commands for this browser (D116), to carry out and answer. */
  commands?: BrowserCommand[];
  onHandled?(id: string): void;
}) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const attachments = useAttachments();
  const frame = useRef<HTMLIFrameElement>(null);
  // the AI at the controls (D116): its name while it acts, the overlay's answers, the next page load
  const [agent, setAgent] = useState<string | null>(null);
  const agentTimer = useRef(0);
  const results = useRef(new Map<string, (r: { ok: boolean; data?: unknown; error?: string }) => void>());
  const loaded = useRef<((how: 'read' | 'mute') => void) | null>(null);
  /** When the frame last finished loading: an app that is still empty well after that has nothing to say. */
  const settled = useRef(0);
  const [own] = useState(() => new Set<string>());
  const handled = done ?? own;
  const [base, setBase] = useState<string | null>(null);
  const [port, setPort] = useState<number | null>(null);
  const [path, setPath] = useState(scratch ? '/' : '/admin/');
  const [address, setAddress] = useState('');
  // where the page is, whatever is being typed
  const [at, setAt] = useState<string | null>(null);
  const [width, setWidth] = useState<keyof typeof WIDTHS>('desktop');
  const [dark, setDark] = useState(false);
  // annotating (D124): the layer on the page, the toolbar's choices, what the page says it holds
  const [annotating, setAnnotating] = useState(false);
  const [tool, setTool] = useState<AnnotationTool>('select');
  const [colour, setColour] = useState<string>(COLOURS[0].value);
  const [stroke, setStroke] = useState<number>(STROKES[1].value);
  const [marks, setMarks] = useState<Annotation>(BLANK);
  const [adding, setAdding] = useState(false);
  const captures = useRef(new Map<string, (c: (Capture & { ok: boolean }) | null) => void>());
  // the page is on another origin: a reload starts its frame again
  const [nonce, setNonce] = useState(0);
  const reload = () => setNonce((n) => n + 1);
  // a project from scratch runs here once its dev command and address are set in Sinopis's settings (D135)
  const forge = useForgeSettings(projectId);
  const dev = scratch ? devOf(forge.effective) : null;
  const devPort = dev ? Number(new URL(dev.url).port) : null;
  const devPath = dev ? new URL(dev.url).pathname + new URL(dev.url).search : '/';
  const runs = !scratch || !!dev;
  const run = useQuery({
    queryKey: ['run', projectId],
    queryFn: () => api<RunStatus>(`/api/projects/${projectId}/run`),
    enabled: runs,
    refetchInterval: (q) => (q.state.data?.state === 'starting' ? 1500 : 10_000),
  });
  // a dev server that ends or never answers says why, once (D135)
  const lastState = useRef<string | undefined>(undefined);
  useEffect(() => {
    const now = run.data?.state;
    if (dev && now === 'failed' && lastState.current === 'starting')
      toast.error(t(`error_${run.data?.error ?? 'dev_exited'}` as MessageKey));
    lastState.current = now;
  }, [run.data, dev, t]);

  const go = async (target: number, p = '/') => {
    try {
      const r = await api<{ url: string }>('/api/previews', { body: { port: target } });
      // the page shown already has this address: nothing would load, so it is loaded again
      if (r.url === shownBase && p === shownPath) reload();
      setBase(r.url);
      setPort(target);
      setPath(p);
      setAddress(`localhost:${target}${p}`);
      setAt(`localhost:${target}${p}`);
    } catch (e) {
      toast.error(t(errorKey(e)));
    }
  };

  // the project's run, once it answers: its back office, until another address is chosen
  const runPort = run.data?.state === 'running' ? run.data.port : null;
  const auto = useQuery({
    queryKey: ['preview', runPort],
    queryFn: () => api<{ url: string }>('/api/previews', { body: { port: runPort } }),
    enabled: !!runPort && !port,
    staleTime: Infinity,
  });
  const shownBase = base ?? (auto.data && runPort ? auto.data.url : null);
  const shownPort = port ?? (auto.data ? runPort : null);
  // the run's own page while nothing else was chosen: the back office, or the dev server's address (D135)
  const shownPath = base ? path : dev ? devPath : path;

  // the AI's version (D151): shown when it answers, left when it ends
  const version = useVersion(projectId, cid);
  const versionPort = version.status?.port ?? null;
  const shownVersion = useRef<number | null>(null);
  useEffect(() => {
    if (versionPort === shownVersion.current) return;
    const was = shownVersion.current;
    shownVersion.current = versionPort;
    void (async () => {
      await Promise.resolve();
      if (versionPort) return follows ? go(versionPort, version.status!.path) : undefined;
      if (was !== port) return;
      setBase(null);
      setPort(null);
      setAddress('');
      setPath(scratch ? '/' : '/admin/');
    })();
    // when it starts to answer, or stops
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [versionPort]);

  // the page's own origin: messages go only there, and are taken only from there (D124)
  const frameOrigin = shownBase ? new URL(shownBase).origin : null;

  // the overlay inside the page: where it is, what the annotation holds, the AI's answers, a capture
  useEffect(() => {
    const on = (e: MessageEvent) => {
      const m = e.data;
      if (!m || m.source !== 'craeftware-overlay' || e.source !== frame.current?.contentWindow) return;
      if (e.origin !== frameOrigin) return;
      if (m.type === 'location') {
        if (shownPort) {
          setAddress(`localhost:${shownPort}${m.page}`);
          setAt(`localhost:${shownPort}${m.page}`);
        }
        // there and answering: its last pictures are not waited for (D184)
        loaded.current?.('read');
        loaded.current = null;
      }
      if (m.type === 'result') results.current.get(m.id)?.(m);
      if (m.type === 'annotation')
        setMarks({ canUndo: !!m.canUndo, canRedo: !!m.canRedo, count: Number(m.count) || 0, selected: !!m.selected });
      if (m.type === 'capture') captures.current.get(m.id)?.(m);
      if (m.type === 'close') {
        setAnnotating(false);
        setMarks(BLANK);
        (e.source as Window).postMessage({ source: 'craeftware-atelier', type: 'mode', mode: 'off' }, e.origin);
      }
    };
    addEventListener('message', on);
    return () => removeEventListener('message', on);
  }, [shownPort, frameOrigin]);

  const tell = (msg: object) =>
    frameOrigin && frame.current?.contentWindow?.postMessage({ source: 'craeftware-atelier', ...msg }, frameOrigin);
  /** The layer on the page, on or off; on, with the tool, colour and width chosen (and its labels). */
  const annotate = (on: boolean, withTool: AnnotationTool = tool) => {
    setAnnotating(on);
    if (on) setTool(withTool);
    else setMarks(BLANK);
    tell({ type: 'mode', mode: on ? 'annotate' : 'off', labels: { text: t('br_ann_text_placeholder') } });
    if (on) {
      tell({ type: 'tool', tool: withTool });
      tell({ type: 'style', color: colour, width: stroke });
    }
  };
  const pickTool = (next: AnnotationTool) => {
    setTool(next);
    tell({ type: 'tool', tool: next });
  };
  /** The page's picture, with what is drawn on it; null when the page does not answer. */
  const capture = async () => {
    const id = Math.random().toString(36).slice(2);
    const c = await new Promise<(Capture & { ok: boolean }) | null>((resolve) => {
      captures.current.set(id, resolve);
      setTimeout(() => resolve(null), 20_000);
      tell({ type: 'capture', id });
    });
    captures.current.delete(id);
    return c;
  };
  /** "Add to chat": the page's picture with the drawing, uploaded, and attached with what was picked. */
  const addToChat = async () => {
    if (attachments && !roomIn(attachments.draft))
      return void toast.warning(t('ai_files_left', { n: 1, max: MAX_ATTACHMENTS }));
    setAdding(true);
    try {
      const c = await capture();
      if (!c?.ok) throw new Error('capture');
      if (attachments)
        await uploading(attachments.draft, async () => attachments.add(await annotationAttachment(projectId, c)));
      if (c.whole === false) toast.warning(t('br_ann_partial'));
      else toast.success(t('br_ann_added'));
      annotate(false);
    } catch {
      toast.error(t('br_ann_failed'));
    } finally {
      setAdding(false);
    }
  };

  /** The next page load (after opening or navigating), or a few seconds at most. */
  /** `read`: its overlay is there; `mute`: it loaded without one (nothing answers, or not a page); null: neither came. */
  const nextLoad = (ms = 8000) =>
    new Promise<'read' | 'mute' | null>((resolve) => {
      loaded.current = resolve;
      setTimeout(() => resolve(null), ms);
    });
  /** The project's run, started if needed, until it answers: its port. */
  const ensureRun = async (): Promise<number> => {
    let s = await api<RunStatus>(`/api/projects/${projectId}/run`);
    if (s.state !== 'running') {
      if (s.state !== 'starting') await api(`/api/projects/${projectId}/run`, { body: {} });
      const end = Date.now() + 240_000;
      while (s.state !== 'running' && Date.now() < end) {
        await new Promise((r) => setTimeout(r, 500));
        s = await api<RunStatus>(`/api/projects/${projectId}/run`);
        if (s.state === 'failed')
          throw new Error(
            dev
              ? `The dev server did not start (${s.error ?? 'failed'}): ask the person to look at its command in Sinopis's settings.`
              : 'The project failed to start; see its log on the project page.',
          );
      }
      void qc.invalidateQueries({ queryKey: ['run', projectId] });
    }
    if (!s.port) throw new Error('The project did not start in time.');
    return s.port;
  };
  /** A command for the overlay, carried out in the page. */
  const inPage = async (id: string, action: string, args: object, by: string, ms = 15_000) => {
    const answer = await new Promise<{ ok: boolean; data?: unknown; error?: string }>((resolve) => {
      results.current.set(id, resolve);
      setTimeout(
        () => resolve({ ok: false, error: 'The page did not answer (it may still be loading).' }),
        action === 'wait' ? 25_000 : ms,
      );
      // to the frame as it is now: a page just opened may be at another address than when this began
      frame.current?.contentWindow?.postMessage(
        { source: 'craeftware-atelier', type: 'command', id, action, args, agent: by },
        new URL(frame.current.src).origin,
      );
    });
    results.current.delete(id);
    return answer;
  };
  /** What a page just opened says, once it says something: an app draws itself a moment after it loads. */
  const read = async (c: BrowserCommand) => {
    const from = Date.now();
    // a dev server just started prepares its packages before the first page shows, and may load it twice
    for (;;) {
      const page = await inPage(`${c.id}-${Date.now()}`, 'snapshot', {}, c.agent, 2500);
      const empty = page.ok && /\n\nElements:\n\n\nText:\n$/.test(String(page.data));
      const blank = settled.current > 0 && Date.now() - Math.max(settled.current, from) > 4000;
      if ((page.ok && !empty) || blank || Date.now() - from > 15_000) return page;
      await new Promise((r) => setTimeout(r, 400));
    }
  };
  const carryOut = async (c: BrowserCommand): Promise<{ ok: boolean; data?: unknown; error?: string }> => {
    if (c.action === 'open') {
      const target = String(c.args.target ?? '').trim();
      // for the AI, in English: a project from scratch has no back office to start (D126)
      if (scratch && /^back.?office$|^admin$/i.test(target))
        return { ok: false, error: 'This project has no back office: give a local address such as localhost:5173.' };
      const where = /^back.?office$|^admin$/i.test(target)
        ? { port: await ensureRun(), path: '/admin/' }
        : parseAddress(target);
      if (!where) return { ok: false, error: 'Give "backoffice" or a local address such as localhost:5173/page.' };
      // the project's dev server's address starts it first, as the back office starts its run (D135)
      if (devPort && where.port === devPort) await ensureRun();
      // the AI's first run of a project sets its command: its state and Stop show from now on (D184)
      if (scratch && !dev)
        for (const key of ['forge-settings', 'run']) void qc.invalidateQueries({ queryKey: [key, projectId] });
      settled.current = 0;
      const load = nextLoad(25_000);
      await go(where.port, where.path);
      const came = await load;
      if (came === 'mute')
        return { ok: false, error: `Nothing answers at localhost:${where.port}, or it is not an HTML page.` };
      if (!came)
        return {
          ok: true,
          data: `localhost:${where.port}${where.path} is still loading: use browser_wait, then browser_snapshot.`,
        };
      // read at once: the AI would ask for it next, in a call of its own (D184)
      const page = await read(c);
      return {
        ok: true,
        data: `Opened localhost:${where.port}${where.path}.\n${page.ok ? String(page.data).slice(0, 6000) : page.error}`,
      };
    }
    if (!frame.current?.contentWindow) return { ok: false, error: 'No page is open: use browser_open first.' };
    // its widths and its light or dark mode (D153), the same the person sees and can change
    if (c.action === 'view') {
      const w = c.args.width as keyof typeof WIDTHS;
      if (w in WIDTHS) setWidth(w);
      if (typeof c.args.dark === 'boolean') setDark(c.args.dark);
      // laid out again before the next command
      await new Promise((r) => setTimeout(r, 300));
      return { ok: true, data: 'Done.' };
    }
    if (c.action === 'screenshot') {
      const shot = await capture();
      if (!shot?.ok || shot.whole === false)
        return { ok: false, error: 'This page cannot be pictured: use browser_snapshot.' };
      return { ok: true, data: { image: await smaller(shot.image) } };
    }
    const load = c.action === 'navigate' || c.action === 'back' || c.action === 'forward' ? nextLoad() : null;
    const answer = await inPage(c.id, c.action, c.args, c.agent);
    if (load) await load;
    return answer;
  };
  useEffect(() => {
    for (const c of commands) {
      if (handled.has(c.id)) continue;
      handled.add(c.id);
      void (async () => {
        await Promise.resolve();
        setAgent(c.agent);
        window.clearTimeout(agentTimer.current);
        const r = await carryOut(c).catch((e) => ({ ok: false, error: String(e?.message ?? e) }));
        agentTimer.current = window.setTimeout(() => setAgent(null), 3000);
        await api(`/api/projects/${projectId}/browser/results/${c.id}`, { body: r }).catch(() => {});
        onHandled?.(c.id);
      })();
    }
    // each command once, as it arrives
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commands]);

  // a link of the conversation (D184): the project's own server is started for it, as for the AI
  const visited = useRef(0);
  useEffect(() => {
    if (!visit || visited.current === visit.at || (scratch && forge.isPending)) return;
    visited.current = visit.at;
    onVisited?.();
    void (async () => {
      await Promise.resolve();
      if (devPort === visit.port) await ensureRun();
      await go(visit.port, visit.path);
    })().catch(() => toast.error(t('error_dev_exited')));
    // once for each click, when the settings are known
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visit, forge.isPending]);

  const startRun = () =>
    void api(`/api/projects/${projectId}/run`, { body: {} })
      .then(() => qc.invalidateQueries({ queryKey: ['run', projectId] }))
      .catch((e) => toast.error(t(errorKey(e))));
  const stopRun = () =>
    void api(`/api/projects/${projectId}/run/stop`, { body: {} })
      .then(() => {
        setBase(null);
        setPort(null);
        return qc.invalidateQueries({ queryKey: ['run', projectId] });
      })
      .catch((e) => toast.error(t(errorKey(e))));

  const src = shownBase ? `${shownBase}${shownPath}` : null;
  const where = shownPort ? (at ?? `localhost:${shownPort}${shownPath}`) : null;
  const told = useRef(onWhere);
  useEffect(() => {
    told.current = onWhere;
  });
  useEffect(() => {
    told.current?.(where);
  }, [where]);

  return (
    <section aria-label={t('br_title')} className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-background">
      <div className="flex flex-wrap items-center gap-x-0.5 gap-y-1 border-b px-2 py-1.5">
        {/* the address keeps the first row when the panel is narrow, the rest goes under it together (D187) */}
        <div className="flex min-w-0 flex-[1_1_18rem] items-center gap-0.5">
          <Tool label={t('br_back')} onClick={() => tell({ type: 'back' })}>
            <ArrowLeft className="rtl:-scale-x-100" />
          </Tool>
          <Tool label={t('br_forward')} onClick={() => tell({ type: 'forward' })}>
            <ArrowRight className="rtl:-scale-x-100" />
          </Tool>
          <Tool label={t('br_reload')} onClick={reload}>
            <ArrowClockwise />
          </Tool>
          <form
            className="mx-1 min-w-24 flex-1"
            onSubmit={(e) => {
              e.preventDefault();
              const a = parseAddress(address);
              if (a) void go(a.port, a.path);
              else toast.error(t('error_preview_port'));
            }}
          >
            <Input
              dir="ltr"
              aria-label={t('br_address')}
              value={address || (shownPort ? `localhost:${shownPort}${shownPath}` : '')}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="localhost:3000"
              className="h-7 font-mono text-xs"
            />
          </form>
          {agent ? (
            <span
              role="status"
              // the AI's own colour, as its cursor in the page (D116)
              style={{ color: agent === 'Codex' ? '#2f6fde' : '#c96442' }}
              className="flex shrink-0 items-center gap-1.5 rounded-full bg-current/12 px-2 py-1 text-xs font-medium"
            >
              <span className="size-1.5 animate-pulse rounded-full bg-current motion-reduce:animate-none" />
              {t('br_agent', { name: agent })}
            </span>
          ) : null}
          {!runs ? null : (
            <DropdownMenu>
              <DropdownMenuTrigger>
                <button
                  type="button"
                  aria-label={t('br_servers')}
                  className="flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <span
                    className={cn(
                      'size-1.5 rounded-full',
                      run.data?.state === 'running'
                        ? 'bg-success'
                        : run.data?.state === 'starting'
                          ? 'bg-primary'
                          : 'bg-foreground-subtle',
                    )}
                  />
                  {t('br_servers')}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>{t(dev ? 'br_dev_server' : 'br_backoffice')}</DropdownMenuLabel>
                {run.data?.state === 'running' && run.data.port ? (
                  <>
                    <DropdownMenuItem onSelect={() => void go(run.data!.port!, dev ? devPath : '/admin/')}>
                      <DesktopTower />
                      {t(dev ? 'br_open_dev' : 'br_open_backoffice')}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={stopRun}>
                      <Stop />
                      {t('br_stop_run')}
                    </DropdownMenuItem>
                  </>
                ) : (
                  <DropdownMenuItem onSelect={startRun} disabled={run.data?.state === 'starting'}>
                    {run.data?.state === 'starting' ? <Spinner size={14} /> : <Play />}
                    {run.data?.state === 'starting' ? t('br_starting') : t('br_start_run')}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
        <div className="ms-auto flex shrink-0 items-center gap-0.5">
          <Tool
            label={t('br_select')}
            pressed={annotating && tool === 'select'}
            onClick={() => (annotating && tool === 'select' ? annotate(false) : annotate(true, 'select'))}
          >
            <CursorClick />
          </Tool>
          <Tool
            label={t('br_annotate')}
            pressed={annotating && tool !== 'select'}
            onClick={() => (annotating && tool !== 'select' ? annotate(false) : annotate(true, 'pen'))}
          >
            <PencilSimple />
          </Tool>
          <span className="mx-1 h-4 w-px bg-border" aria-hidden />
          <DropdownMenu>
            <DropdownMenuTrigger>
              <button
                type="button"
                aria-label={t('br_width', { name: t(`br_${width}`) })}
                className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                {width === 'desktop' ? (
                  <DesktopTower className="size-4" />
                ) : width === 'tablet' ? (
                  <DeviceTablet className="size-4" />
                ) : (
                  <DeviceMobile className="size-4" />
                )}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {(['desktop', 'tablet', 'phone'] as const).map((w) => (
                <DropdownMenuItem key={w} onSelect={() => setWidth(w)}>
                  {w === 'desktop' ? <DesktopTower /> : w === 'tablet' ? <DeviceTablet /> : <DeviceMobile />}
                  <span className={w === width ? 'font-medium' : undefined}>{t(`br_${w}`)}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Tool label={t('br_dark')} pressed={dark} onClick={() => setDark((d) => !d)}>
            <Moon />
          </Tool>
          <Tool label={t('br_popout')} onClick={() => src && void openWindow(src, t('br_title'))}>
            <ArrowSquareOut />
          </Tool>
        </div>
      </div>
      {version.status ? (
        <VersionStrip
          status={version.status}
          onUpdate={() => void version.start().catch((e) => toast.error(t(errorKey(e))))}
          onStop={() => void version.stop()}
        />
      ) : null}
      <div className="relative flex min-h-0 flex-1 justify-center overflow-auto bg-muted/40">
        {src ? (
          <iframe
            key={`${nonce}-${reloadKey ?? 0}`}
            ref={frame}
            title={t('br_title')}
            src={src}
            onLoad={() => {
              // a new page starts with nothing drawn; the layer comes back on it if it was on
              if (annotating) annotate(true);
              settled.current = Date.now();
              // a page with the overlay has said so before this; a moment more in case its word comes after
              const waiting = loaded.current;
              if (waiting) setTimeout(() => waiting('mute'), 300);
            }}
            className="h-full border-0 bg-white"
            // the page reads its light or dark mode from its frame's (prefers-color-scheme)
            style={{ width: WIDTHS[width], maxWidth: '100%', colorScheme: dark ? 'dark' : 'light' }}
          />
        ) : version.status?.state === 'starting' ? (
          // the strip above says what is being prepared; starting the project itself is not what comes next
          <Spinner size={20} className="m-auto text-muted-foreground" />
        ) : (
          <div className="m-auto grid max-w-sm gap-3 p-6 text-center">
            <DesktopTower aria-hidden className="mx-auto size-8 text-muted-foreground" />
            <p className="text-sm font-medium">{t('br_empty_title')}</p>
            <p className="text-sm text-muted-foreground">
              {t(dev ? 'br_empty_dev_lead' : scratch ? 'br_empty_scratch_lead' : 'br_empty_lead')}
            </p>
            {dev ? (
              // the command and its address as typed in Sinopis's settings, left to right in every language
              <p dir="ltr" className="truncate font-mono text-xs text-foreground-subtle">
                {dev.command} · {dev.url}
              </p>
            ) : null}
            {!runs ? null : (
              <div className="flex justify-center">
                <Button size="sm" onClick={startRun} disabled={run.data?.state === 'starting'}>
                  {run.data?.state === 'starting' ? <Spinner size={14} className="text-current" /> : <Play />}
                  {run.data?.state === 'starting' ? t('br_starting') : t('br_start_run')}
                </Button>
              </div>
            )}
          </div>
        )}
        {annotating && src ? (
          <AnnotationBar
            tool={tool}
            onTool={pickTool}
            colour={colour}
            onColour={(c) => {
              setColour(c);
              tell({ type: 'style', color: c });
            }}
            stroke={stroke}
            onStroke={(w) => {
              setStroke(w);
              tell({ type: 'style', width: w });
            }}
            marks={marks}
            onEdit={(cmd) => tell({ type: 'edit', cmd })}
            adding={adding}
            onAdd={() => void addToChat()}
            onClose={() => annotate(false)}
          />
        ) : null}
      </div>
    </section>
  );
}

/** The toolbar under the annotated page (D124), as in Claude's browser. */
export function AnnotationBar({
  tool,
  onTool,
  colour,
  onColour,
  stroke,
  onStroke,
  marks,
  onEdit,
  adding,
  onAdd,
  onClose,
}: {
  tool: AnnotationTool;
  onTool(t: AnnotationTool): void;
  colour: string;
  onColour(c: string): void;
  stroke: number;
  onStroke(w: number): void;
  marks: { canUndo: boolean; canRedo: boolean; count: number; selected: boolean };
  onEdit(cmd: 'undo' | 'redo' | 'delete'): void;
  adding: boolean;
  onAdd(): void;
  onClose(): void;
}) {
  const { t } = useI18n();
  const colourName = COLOURS.find((c) => c.value === colour)?.name ?? 'red';
  const strokeName = STROKES.find((s) => s.value === stroke)?.name ?? 'medium';
  return (
    <div
      role="toolbar"
      aria-label={t('br_ann_toolbar')}
      className="absolute inset-x-0 bottom-4 mx-auto flex w-fit max-w-[calc(100%-2rem)] flex-wrap items-center justify-center gap-0.5 rounded-xl border bg-popover p-1 shadow-lg"
    >
      {TOOLS.map(({ tool: name, label, icon: Icon }) => (
        <Tool key={name} label={t(label)} pressed={tool === name} onClick={() => onTool(name)}>
          <Icon />
        </Tool>
      ))}
      <span className="mx-1 h-4 w-px bg-border" aria-hidden />
      <DropdownMenu>
        <DropdownMenuTrigger>
          <button
            type="button"
            aria-label={t('br_ann_colour', { name: t(`br_colour_${colourName}`) })}
            title={t('br_ann_colour', { name: t(`br_colour_${colourName}`) })}
            className="grid size-7 shrink-0 place-items-center rounded-md hover:bg-accent"
          >
            <span className="size-4 rounded-full border border-foreground/15" style={{ background: colour }} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center">
          {COLOURS.map((c) => (
            <DropdownMenuItem key={c.value} onSelect={() => onColour(c.value)}>
              <span className="size-3.5 rounded-full border border-foreground/15" style={{ background: c.value }} />
              <span className={c.value === colour ? 'font-medium' : undefined}>{t(`br_colour_${c.name}`)}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu>
        <DropdownMenuTrigger>
          <button
            type="button"
            aria-label={t('br_ann_stroke', { name: t(`br_stroke_${strokeName}`) })}
            title={t('br_ann_stroke', { name: t(`br_stroke_${strokeName}`) })}
            className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <span className="w-4 rounded-full bg-current" style={{ blockSize: Math.max(1.5, stroke / 2) }} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center">
          {STROKES.map((s) => (
            <DropdownMenuItem key={s.value} onSelect={() => onStroke(s.value)}>
              <span className="w-5 rounded-full bg-current" style={{ blockSize: Math.max(1.5, s.value / 2) }} />
              <span className={s.value === stroke ? 'font-medium' : undefined}>{t(`br_stroke_${s.name}`)}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <span className="mx-1 h-4 w-px bg-border" aria-hidden />
      <Tool label={t('br_ann_undo')} onClick={() => onEdit('undo')} disabled={!marks.canUndo}>
        <ArrowUUpLeft className="rtl:-scale-x-100" />
      </Tool>
      <Tool label={t('br_ann_redo')} onClick={() => onEdit('redo')} disabled={!marks.canRedo}>
        <ArrowUUpRight className="rtl:-scale-x-100" />
      </Tool>
      <Tool label={t('br_ann_delete')} onClick={() => onEdit('delete')} disabled={!marks.count}>
        <Trash />
      </Tool>
      <span className="mx-1 h-4 w-px bg-border" aria-hidden />
      <Button size="sm" className="h-7" onClick={onAdd} disabled={!marks.count || adding}>
        {adding ? <Spinner size={14} className="text-current" /> : <ChatCircleText />}
        {t('br_ann_add')}
      </Button>
      <Tool label={t('br_ann_close')} onClick={onClose}>
        <X />
      </Tool>
    </div>
  );
}
