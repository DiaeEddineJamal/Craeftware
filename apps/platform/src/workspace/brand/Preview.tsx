/*
 * The preview beside the form: the back office's own screens in a frame (apps/platform/preview), given the
 * identity being edited at each change. Here are only the choices of what to look at, and the frame's size.
 */
import { Desktop, DeviceMobile, List, Moon, Sun } from '@phosphor-icons/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { initialIcon, type UiText } from '@craeftware/schema';
import { Button } from '@craeftware/ui/button';
import { cn } from '@craeftware/ui/lib/utils';
import { Segmented } from '@craeftware/ui/segmented';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import type { PreviewReady, PreviewState, PreviewUpdate, PreviewView } from '../../../preview/protocol';

export type Device = 'desktop' | 'phone';
const SIZE: Record<Device, { width: number; min: number; max: number }> = {
  desktop: { width: 1120, min: 700, max: 1000 },
  phone: { width: 390, min: 600, max: 844 },
};
const VIEW_NAME = {
  'sign-in': 'brand_view_signin',
  office: 'brand_view_office',
  email: 'brand_view_email',
} as const satisfies Record<PreviewView, MessageKey>;
/** The frame says it is ready at once: past this, it is not coming. */
const PATIENCE = 15_000;

export function Preview({
  state,
  onView,
  onTheme,
  onMenu,
  onTexts,
  language,
  className,
}: {
  state: PreviewState;
  onView(v: PreviewView): void;
  onTheme(t: 'light' | 'dark'): void;
  onMenu(open: boolean): void;
  /** The back office's own words, for the form's placeholders. */
  onTexts(panel: UiText): void;
  language: ReactNode;
  className?: string;
}) {
  const { t } = useI18n();
  const room = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [chosen, setDevice] = useState<Device | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const { view } = state;
  // a narrow place shows a phone nearly full size rather than a computer too small to read
  const device = chosen ?? (box.width && box.width < 560 ? 'phone' : 'desktop');

  useEffect(() => {
    const el = room.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const seen = new ResizeObserver(([e]) => {
      const { width, height } = e!.contentRect;
      setBox({ width, height });
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  const texts = useRef(onTexts);
  useEffect(() => {
    texts.current = onTexts;
  });
  useEffect(() => {
    const onMessage = (e: MessageEvent<PreviewReady>) => {
      if (e.origin !== location.origin || e.source !== frame.current?.contentWindow) return;
      if (e.data?.type !== 'fk-preview-ready') return;
      setReady(true);
      setFailed(false);
      texts.current(e.data.texts.panel);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);
  useEffect(() => {
    if (ready) return;
    const late = setTimeout(() => setFailed(true), PATIENCE);
    return () => clearTimeout(late);
  }, [ready, attempt]);
  useEffect(() => {
    if (!ready) return;
    const update: PreviewUpdate = { type: 'fk-preview', state };
    frame.current?.contentWindow?.postMessage(update, location.origin);
  }, [ready, state]);

  const { width, min, max } = SIZE[device];
  // the edge takes a pixel on each side
  const [w, h] = [box.width - 2, box.height - 2];
  const scale = w > 0 && h > 0 ? Math.min(1, w / width, h / min) : 1;
  const height = h > 0 ? Math.min(max, Math.max(min, h / scale)) : min;
  const note =
    view === 'email' ? t('brand_email_light') : view === 'sign-in' && device === 'phone' ? t('brand_phone_signin') : '';
  return (
    <section aria-label={t('brand_preview')} className={cn('flex min-w-0 flex-col bg-background-subtle', className)}>
      <div className="flex flex-wrap items-center gap-2 border-b bg-background px-4 py-2">
        <Segmented
          label={t('brand_view')}
          value={view}
          onChange={onView}
          options={[
            { value: 'sign-in', label: t('brand_view_signin') },
            { value: 'office', label: t('brand_view_office') },
            { value: 'email', label: t('brand_view_email') },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2 sm:ms-auto">
          {language}
          <Segmented
            label={t('brand_device')}
            value={device}
            onChange={(v) => setDevice(v)}
            options={[
              { value: 'desktop', label: t('brand_desktop'), icon: <Desktop className="size-5" /> },
              { value: 'phone', label: t('brand_phone'), icon: <DeviceMobile className="size-5" /> },
            ]}
          />
          {view === 'email' ? null : (
            <Segmented
              label={t('theme')}
              value={state.theme}
              onChange={onTheme}
              options={[
                { value: 'light', label: t('theme_light'), icon: <Sun className="size-5" /> },
                { value: 'dark', label: t('theme_dark'), icon: <Moon className="size-5" /> },
              ]}
            />
          )}
        </div>
      </div>
      <div className="flex min-h-9 items-center gap-3 px-4 pt-2 text-xs text-muted-foreground">
        {device === 'desktop' && view !== 'email' ? (
          // the browser's tab, where the icon and the name also are
          <span className="flex h-7 max-w-56 min-w-0 items-center gap-2 rounded-t-md border border-b-0 bg-background px-3 text-foreground">
            <img
              src={state.look.favicon ?? initialIcon(state.look)}
              alt=""
              className="size-4 shrink-0 object-contain"
            />
            <bdi className="truncate">{state.look.name}</bdi>
          </span>
        ) : null}
        {view === 'office' && device === 'phone' ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-pressed={state.menuOpen}
            onClick={() => onMenu(!state.menuOpen)}
          >
            <List />
            {t('brand_show_menu')}
          </Button>
        ) : null}
        <span className="text-pretty">{note}</span>
      </div>
      <div className="min-h-0 flex-1 px-4 pb-4">
        {/* measured in left-to-right, so that the scaled frame starts at the same corner in every language */}
        <div ref={room} dir="ltr" className="relative size-full overflow-hidden">
          {failed && !ready ? (
            <div className="grid h-full content-center justify-items-center gap-3 text-center" dir="auto">
              <p className="max-w-xs text-sm text-pretty text-muted-foreground">{t('brand_preview_failed')}</p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setFailed(false);
                  setAttempt((n) => n + 1);
                }}
              >
                {t('retry')}
              </Button>
            </div>
          ) : (
            // the edge is the box's, at full size: scaled with the page it would be a broken line
            <div
              className={cn(
                'mx-auto box-content overflow-hidden border bg-background',
                device === 'phone' ? 'rounded-2xl' : 'rounded-b-lg rounded-se-lg',
              )}
              style={{ width: width * scale, height: height * scale }}
            >
              <iframe
                key={attempt}
                ref={frame}
                src="/brand-preview/index.html"
                title={`${t('brand_preview')} · ${t(VIEW_NAME[view])}`}
                tabIndex={-1}
                className="block origin-top-left border-0"
                style={{ width, height, transform: `scale(${scale})` }}
              />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
