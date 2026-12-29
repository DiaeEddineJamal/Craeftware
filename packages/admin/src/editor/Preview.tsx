/*
 * The preview: the client's own site showing what is on screen, saved or not (docs/preview-protocol.md).
 *
 * Every edit is sent to the API, which answers with a new address for the site to open. The next
 * page loads behind the one shown and takes its place once ready, at the same scroll when the site
 * says where it is, so the preview follows typing without blinking.
 *
 * It never passes off the site as a preview: the API says whether the site asked for the draft. A
 * site that doesn't is told so in plain words.
 */
import { ArrowSquareOut, DeviceMobile, EyeSlash, Monitor, WarningCircle, X } from '@phosphor-icons/react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { api } from '@/api/client';
import { useSchema } from '@/api/schema';
import { useI18n } from '@/i18n/i18n';
import { Button } from '@craeftware/ui/button';
import { EmptyState, Skeleton } from '@craeftware/ui/empty-state';
import { useIsMobile } from '@craeftware/ui/hooks/use-mobile';
import { cn } from '@craeftware/ui/lib/utils';
import { Sheet, SheetContent, SheetTitle } from '@craeftware/ui/sheet';

const WIDE = '(min-width: 1280px)';
const subscribe = (fn: () => void) => {
  const m = window.matchMedia(WIDE);
  m.addEventListener('change', fn);
  return () => m.removeEventListener('change', fn);
};
/** Room for the form and the preview side by side; else the preview takes the screen. */
export const useWide = () =>
  useSyncExternalStore(
    subscribe,
    () => window.matchMedia(WIDE).matches,
    () => false,
  );

/** `json`: what it shows. */
type Frame = { token: string; url: string; json: string };
type Support = 'unknown' | 'yes' | 'no';
/** When to ask whether the site read the draft, after its page loaded: a site drawn by scripts reads it late. */
const CHECKS = [0, 700, 1500, 3000];
const WAIT = 600;
/** What a computer's screen shows, whatever room the preview has: it is scaled to fit. */
const DESKTOP = 1280;

export function Preview({
  body,
  onlineUrl,
  className,
  onClose,
}: {
  /** What POST /api/admin/preview takes. */
  body: Record<string, unknown>;
  /** The same page as it is online, when it is. */
  onlineUrl?: string | null;
  className?: string;
  onClose(): void;
}) {
  const { t } = useI18n();
  const mobile = useIsMobile();
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [shown, setShown] = useState<Frame | null>(null);
  const [next, setNext] = useState<Frame | null>(null);
  const [support, setSupport] = useState<Support>('unknown');
  const [noSite, setNoSite] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const last = useRef('');
  const json = JSON.stringify(body);

  // what is typed goes to the API once the person pauses
  useEffect(() => {
    let gone = false;
    const id = setTimeout(
      async () => {
        try {
          const out = await api<{ token: string; url: string | null }>('/api/admin/preview', {
            body: { ...(JSON.parse(json) as object), previous: last.current || undefined },
          });
          if (gone) return;
          last.current = out.token;
          setFailed(false);
          setNoSite(!out.url);
          if (out.url) setNext({ token: out.token, url: out.url, json });
        } catch {
          if (!gone) setFailed(true);
        }
      },
      last.current ? WAIT : 0,
    );
    return () => {
      gone = true;
      clearTimeout(id);
    };
  }, [json, attempt]);

  // the site reports its scroll (fk:pv-scroll); the next page is put back where this one was
  const frames = useRef<Record<string, HTMLIFrameElement | null>>({});
  const scroll = useRef(0);
  const origin = shown || next ? new URL((shown ?? next)!.url).origin : '';
  const shownToken = shown?.token ?? '';
  useEffect(() => {
    if (!origin) return;
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== origin || !shownToken || e.source !== frames.current[shownToken]?.contentWindow) return;
      const m = e.data as { type?: unknown; y?: unknown } | null;
      if (m?.type === 'fk:pv-scroll' && typeof m.y === 'number' && m.y >= 0) scroll.current = Math.round(m.y);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [origin, shownToken]);

  const onLoad = (f: Frame) => {
    if (next?.token !== f.token) return;
    if (scroll.current)
      frames.current[f.token]?.contentWindow?.postMessage({ type: 'fk:scroll', y: scroll.current }, origin);
    setShown(f);
    setNext(null);
  };

  // did the site ask for the draft? Asked until it did once
  useEffect(() => {
    if (!shownToken || support === 'yes') return;
    let gone = false;
    void (async () => {
      for (const ms of CHECKS) {
        await new Promise((r) => setTimeout(r, ms));
        if (gone) return;
        const out = await api<{ seen: boolean }>(`/api/admin/preview/${shownToken}`).catch(() => null);
        if (gone) return;
        if (out?.seen) return setSupport('yes');
      }
      setSupport('no');
    })();
    return () => {
      gone = true;
    };
  }, [shownToken, support]);

  // a computer's page, scaled to the room there is
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const area = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = area.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setBox({ w: e!.contentRect.width, h: e!.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const scale = device === 'desktop' && !mobile && box?.w ? Math.min(1, box.w / DESKTOP) : 1;
  const all = [shown, next].filter((f): f is Frame => !!f && f !== null);
  const blank = noSite || support === 'no';

  const choice = (d: typeof device, label: string, icon: React.ReactNode) => (
    <Button
      size="sm"
      variant={device === d ? 'secondary' : 'ghost'}
      onClick={() => setDevice(d)}
      aria-pressed={device === d}
    >
      {icon}
      {label}
    </Button>
  );
  return (
    <section aria-label={t('preview')} className={cn('flex min-h-0 min-w-0 flex-col bg-muted', className)}>
      <div className="flex h-11 shrink-0 items-center gap-1 border-b bg-background px-3">
        {mobile || blank ? null : (
          <>
            {choice('desktop', t('preview_desktop'), <Monitor data-icon="inline-start" />)}
            {choice('mobile', t('preview_mobile'), <DeviceMobile data-icon="inline-start" />)}
          </>
        )}
        <p className="ms-auto min-w-0 truncate px-2 text-xs text-muted-foreground" aria-live="polite">
          {blank || failed ? '' : shown?.json !== json ? t('preview_updating') : t('preview_up_to_date')}
        </p>
        {shown && !blank ? (
          <Button variant="ghost" size={mobile ? 'icon' : 'icon-sm'} asChild>
            <a
              href={shown.url}
              target="_blank"
              rel="noreferrer"
              aria-label={t('preview_new_tab')}
              title={t('preview_new_tab')}
            >
              <ArrowSquareOut />
            </a>
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size={mobile ? 'icon' : 'icon-sm'}
          aria-label={t('preview_close')}
          title={t('preview_close')}
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      {failed ? (
        <div role="alert" className="flex items-center gap-2 border-b bg-destructive/10 px-4 py-2 text-sm">
          <WarningCircle className="shrink-0 text-destructive" />
          <span className="me-auto">{t('preview_failed')}</span>
          <Button size="sm" variant="outline" onClick={() => setAttempt((n) => n + 1)}>
            {t('retry')}
          </Button>
        </div>
      ) : null}
      {/* a page of the site keeps its own direction: placed from the left whatever the interface's */}
      <div ref={area} dir="ltr" className="relative flex min-h-0 flex-1 justify-center overflow-hidden">
        {blank ? (
          <div dir="auto" className="flex w-full items-center justify-center overflow-y-auto bg-background p-6">
            <EmptyState
              icon={<EyeSlash />}
              title={t(noSite ? 'preview_no_site' : 'preview_unsupported')}
              description={t(noSite ? 'preview_no_site_text' : 'preview_unsupported_text')}
              className="border-0 py-0"
              action={
                !noSite && onlineUrl ? (
                  <Button size="sm" variant="outline" asChild>
                    <a href={onlineUrl} target="_blank" rel="noreferrer">
                      <ArrowSquareOut data-icon="inline-start" />
                      {t('see_online')}
                    </a>
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <>
            {shown ? null : (
              <div className="absolute inset-0 flex flex-col gap-4 bg-background p-6" role="status">
                <span className="sr-only">{t('loading')}</span>
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-48 w-full" />
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-5 w-1/2" />
              </div>
            )}
            {all.map((f) => {
              const front = f.token === shownToken;
              return (
                <iframe
                  key={f.token}
                  ref={(el) => {
                    frames.current[f.token] = el;
                    if (!el) delete frames.current[f.token];
                  }}
                  title={t('preview')}
                  src={f.url}
                  onLoad={() => onLoad(f)}
                  aria-hidden={!front}
                  tabIndex={front ? undefined : -1}
                  className={cn(
                    'absolute top-0 border-0 bg-white',
                    front ? 'z-[1]' : 'z-0 opacity-0',
                    device === 'mobile' && !mobile && 'shadow-lg',
                  )}
                  style={
                    mobile || !box
                      ? { width: '100%', height: '100%' }
                      : device === 'mobile'
                        ? { width: Math.min(390, box.w), height: '100%' }
                        : {
                            width: box.w / scale,
                            height: box.h / scale,
                            left: 0,
                            transform: `scale(${scale})`,
                            transformOrigin: '0 0',
                          }
                  }
                />
              );
            })}
          </>
        )}
      </div>
    </section>
  );
}

/** The preview beside the form when there is room (`split`), else over the whole screen. */
export function PreviewPane({
  open,
  split,
  ...rest
}: { open: boolean; split: boolean } & Omit<Parameters<typeof Preview>[0], 'className'>) {
  const { t } = useI18n();
  const { data: schema } = useSchema();
  if (!schema) return null;
  if (split)
    return open ? (
      <Preview
        {...rest}
        className="sticky top-[5.75rem] h-[calc(100svh-5.75rem)] w-1/2 max-w-[60rem] shrink-0 border-s"
      />
    ) : null;
  return (
    <Sheet open={open} onOpenChange={(o) => !o && rest.onClose()}>
      <SheetContent className="w-full max-w-full gap-0 rounded-none border-0 p-0 sm:rounded-none">
        <SheetTitle className="sr-only">{t('preview')}</SheetTitle>
        <Preview {...rest} className="flex-1" />
      </SheetContent>
    </Sheet>
  );
}
