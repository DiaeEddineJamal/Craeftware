/*
 * The Atelier's browser (DECISIONS.md D115), as in Claude's desktop app: a local address (the
 * project's back office, a dev server) beside the conversation. Back, forward, reload, the address,
 * desktop / tablet / phone widths; pick an element or mark a region to tell the AI what you mean;
 * the project's servers started and stopped from here (the runner the project page uses too);
 * expand, pop out to its own window, minimize.
 */
import {
  ArrowClockwise,
  ArrowLeft,
  ArrowRight,
  ArrowSquareOut,
  ArrowsInSimple,
  ArrowsOutSimple,
  Crosshair,
  DesktopTower,
  DeviceMobile,
  DeviceTablet,
  Minus,
  Play,
  Selection,
  Stop,
  X,
} from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@frescokit/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@frescokit/ui/dropdown-menu';
import { Input } from '@frescokit/ui/input';
import { Spinner } from '@frescokit/ui/loader';
import { cn } from '@frescokit/ui/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@frescokit/ui/tooltip';
import { toast } from '@frescokit/ui/toast';
import { api, errorKey } from '@/api';
import { openWindow } from '@/desktop';
import { useI18n } from '@/i18n/i18n';
import { useAttachments } from './Attachments';
import { ResizeHandle, useStoredWidth } from '@frescokit/ui/resize-handle';

type RunStatus = { state: 'stopped' | 'starting' | 'running' | 'failed'; port: number | null; url: string | null };
type Mode = 'off' | 'select' | 'annotate';
const WIDTHS = { desktop: '100%', tablet: '768px', phone: '390px' } as const;

/** "localhost:5173/x", "5173" or a full local address: its port and path. */
export function parseAddress(text: string): { port: number; path: string } | null {
  const t = text.trim().replace(/^https?:\/\//, '');
  const m = /^(?:(?:localhost|127\.0\.0\.1)?:?)?(\d{2,5})(\/.*)?$/.exec(t);
  if (!m) return null;
  const port = Number(m[1]);
  return port > 0 && port < 65536 ? { port, path: m[2] || '/' } : null;
}

function Tool({
  label,
  onClick,
  pressed,
  children,
}: {
  label: string;
  onClick(): void;
  pressed?: boolean;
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

export function BrowserPanel({
  projectId,
  expanded,
  onExpand,
  onClose,
  reloadKey,
}: {
  projectId: string;
  expanded: boolean;
  onExpand(): void;
  onClose(): void;
  /** Changes when the AI's changes reach the project: the page reloads. */
  reloadKey?: number;
}) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const attachments = useAttachments();
  const frame = useRef<HTMLIFrameElement>(null);
  const [base, setBase] = useState<string | null>(null);
  const [port, setPort] = useState<number | null>(null);
  const [path, setPath] = useState('/admin/');
  const [address, setAddress] = useState('');
  const [width, setWidth] = useState<keyof typeof WIDTHS>('desktop');
  const [mode, setMode] = useState<Mode>('off');
  const [minimized, setMinimized] = useState(false);
  const size = useStoredWidth('fk-atelier-browser-width', 520, 380, 1200);
  const [note, setNote] = useState<{ page: string; elements: any[] } | null>(null);
  // the page is on another origin: a reload starts its frame again
  const [nonce, setNonce] = useState(0);
  const reload = () => setNonce((n) => n + 1);
  const [noteText, setNoteText] = useState('');
  const run = useQuery({
    queryKey: ['run', projectId],
    queryFn: () => api<RunStatus>(`/api/projects/${projectId}/run`),
    refetchInterval: (q) => (q.state.data?.state === 'starting' ? 1500 : 10_000),
  });

  const go = async (target: number, p = '/') => {
    try {
      const r = await api<{ url: string }>('/api/previews', { body: { port: target } });
      setBase(r.url);
      setPort(target);
      setPath(p);
      setAddress(`localhost:${target}${p}`);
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

  // the overlay inside the page: where it is, what was picked or marked
  useEffect(() => {
    const on = (e: MessageEvent) => {
      const m = e.data;
      if (!m || m.source !== 'frescokit-overlay' || e.source !== frame.current?.contentWindow) return;
      if (m.type === 'location' && shownPort) setAddress(`localhost:${shownPort}${m.page}`);
      if (m.type === 'element') {
        attachments?.add({ kind: 'element', page: m.page, element: m.element });
        toast.success(t('br_picked'));
      }
      if (m.type === 'region') {
        setNote({ page: m.page, elements: m.elements });
        setNoteText('');
      }
    };
    addEventListener('message', on);
    return () => removeEventListener('message', on);
  }, [shownPort, attachments, t]);

  const tell = (msg: object) => frame.current?.contentWindow?.postMessage({ source: 'frescokit-atelier', ...msg }, '*');
  const setOverlay = (next: Mode) => {
    setMode(next);
    tell({ type: 'mode', mode: next });
  };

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

  const src = shownBase ? `${shownBase}${path}` : null;

  return (
    <section
      aria-label={t('br_title')}
      className={cn(
        'relative flex min-h-0 min-w-0 shrink-0 flex-col border-s bg-background',
        expanded && 'flex-1',
        minimized && 'self-start',
      )}
      // never so wide that the conversation gets narrower than a column of reading
      style={expanded ? undefined : { width: Math.max(size.min, Math.min(size.width, window.innerWidth - 700)) }}
    >
      {expanded ? null : (
        <ResizeHandle
          edge="start"
          width={size.width}
          min={size.min}
          max={size.max}
          onResize={size.setWidth}
          onReset={size.reset}
          label={t('br_resize')}
          className="start-0 -translate-x-1/2 rtl:translate-x-1/2"
        />
      )}
      <div className="flex flex-wrap items-center gap-0.5 border-b px-2 py-1.5">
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
          className="mx-1 min-w-28 flex-1"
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
            value={address || (shownPort ? `localhost:${shownPort}${path}` : '')}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="localhost:3000"
            className="h-7 font-mono text-xs"
          />
        </form>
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
            <DropdownMenuLabel>{t('br_backoffice')}</DropdownMenuLabel>
            {run.data?.state === 'running' && run.data.port ? (
              <>
                <DropdownMenuItem onSelect={() => void go(run.data!.port!, '/admin/')}>
                  <DesktopTower />
                  {t('br_open_backoffice')}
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
        <span className="mx-1 h-4 w-px bg-border" aria-hidden />
        <Tool
          label={t('br_select')}
          pressed={mode === 'select'}
          onClick={() => setOverlay(mode === 'select' ? 'off' : 'select')}
        >
          <Crosshair />
        </Tool>
        <Tool
          label={t('br_annotate')}
          pressed={mode === 'annotate'}
          onClick={() => setOverlay(mode === 'annotate' ? 'off' : 'annotate')}
        >
          <Selection />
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
        <span className="mx-1 h-4 w-px bg-border" aria-hidden />
        <Tool label={expanded ? t('br_shrink') : t('br_expand')} onClick={onExpand}>
          {expanded ? <ArrowsInSimple /> : <ArrowsOutSimple />}
        </Tool>
        <Tool label={t('br_popout')} onClick={() => src && void openWindow(src, t('br_title'))}>
          <ArrowSquareOut />
        </Tool>
        <Tool label={minimized ? t('br_restore') : t('br_minimize')} onClick={() => setMinimized((m) => !m)}>
          <Minus />
        </Tool>
        <Tool label={t('br_close')} onClick={onClose}>
          <X />
        </Tool>
      </div>
      {minimized ? null : (
        <div className="relative flex min-h-0 flex-1 justify-center overflow-auto bg-muted/40">
          {src ? (
            <iframe
              key={`${nonce}-${reloadKey ?? 0}`}
              ref={frame}
              title={t('br_title')}
              src={src}
              onLoad={() => tell({ type: 'mode', mode })}
              className="h-full border-0 bg-white"
              style={{ width: WIDTHS[width], maxWidth: '100%' }}
            />
          ) : (
            <div className="m-auto grid max-w-sm gap-3 p-6 text-center">
              <DesktopTower aria-hidden className="mx-auto size-8 text-muted-foreground" />
              <p className="text-sm font-medium">{t('br_empty_title')}</p>
              <p className="text-sm text-muted-foreground">{t('br_empty_lead')}</p>
              <div className="flex justify-center">
                <Button size="sm" onClick={startRun} disabled={run.data?.state === 'starting'}>
                  {run.data?.state === 'starting' ? <Spinner size={14} className="text-current" /> : <Play />}
                  {run.data?.state === 'starting' ? t('br_starting') : t('br_start_run')}
                </Button>
              </div>
            </div>
          )}
          {note ? (
            // a region marked: what the person wants to say about it
            <form
              className="absolute inset-x-4 bottom-4 flex items-center gap-2 rounded-xl border bg-popover p-2 shadow-lg"
              onSubmit={(e) => {
                e.preventDefault();
                attachments?.add({ kind: 'region', page: note.page, note: noteText.trim(), elements: note.elements });
                setNote(null);
                toast.success(t('br_marked'));
              }}
            >
              <Input
                autoFocus
                aria-label={t('br_note')}
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder={t('br_note_placeholder')}
              />
              <Button size="sm" type="submit">
                {t('br_attach')}
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                type="button"
                aria-label={t('cancel')}
                onClick={() => setNote(null)}
              >
                <X />
              </Button>
            </form>
          ) : null}
        </div>
      )}
    </section>
  );
}
