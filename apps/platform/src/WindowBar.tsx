/*
 * The window's own bar (DECISIONS.md D203), as in Claude's desktop app: the system's title bar is off, and the top of
 * every screen is the bar. At its start the menu, the sidebar's button, back and forward; at its end, in the desktop
 * app, minimize, maximize and close. Both stay where they are whatever the page shows between them: a page's header
 * leaves them room (`--bar-start`, `--bar-end`). Any empty part of the bar moves the window.
 */
import {
  ArrowLeft,
  ArrowRight,
  ChartLine,
  ChatsCircle,
  CodeSimple,
  CopySimple,
  GearSix,
  Keyboard,
  MagnifyingGlass,
  Minus,
  Plus,
  SidebarSimple,
  Square,
  X,
} from '@phosphor-icons/react';
import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate, useNavigationType } from 'react-router';
import { buttonClass } from '@craeftware/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@craeftware/ui/dropdown-menu';
import { cn } from '@craeftware/ui/lib/utils';
import { AnimatedSidebarTrigger, useAnimatedSidebar } from '@craeftware/ui/motion/animated-sidebar';
import { inDesktop, windowDo, windowIs } from '@/desktop';
import { useI18n } from '@/i18n/i18n';
import { Logo } from '@/Logo';

/** The room the window's three buttons take, at the end of the bar. */
export const CONTROLS_ROOM = 132;
/** The room of the menu, the sidebar's button, back and forward; without the last two on a phone. */
const LEAD_ROOM = 132;
const LEAD_ROOM_PHONE = 64;
/** The bar's height: a page's header is as tall. */
const BAR = 48;

/** What a page's header leaves at its ends: `start` when nothing stands before it, `end` when nothing stands after. */
export const barRoom = (start: number, end: boolean) =>
  ({ '--bar-start': `${start}px`, '--bar-end': end && inDesktop() ? `${CONTROLS_ROOM}px` : '0px' }) as CSSProperties;

/** The room at the start of a page's header now: none while the sidebar stands under the buttons. */
export function useLeadRoom() {
  const { isMobile, open } = useAnimatedSidebar();
  return isMobile ? LEAD_ROOM_PHONE : open ? 0 : LEAD_ROOM;
}

/** Whether there is a page to go back or forward to: the router numbers those of this tab. */
function useTrail() {
  const { key } = useLocation();
  const how = useNavigationType();
  const at = (window.history.state as { idx?: number } | null)?.idx ?? 0;
  const [seen, setSeen] = useState({ key, last: at });
  // a new page forgets those that were ahead
  if (seen.key !== key) setSeen({ key, last: how === 'PUSH' ? at : Math.max(seen.last, at) });
  return { back: at > 0, forward: at < seen.last };
}

function BarButton({
  label,
  children,
  ...rest
}: { label: string; children: ReactNode } & React.ComponentProps<'button'>) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...rest}
      className={buttonClass('ghost', 'icon-sm', 'text-muted-foreground disabled:opacity-35')}
    >
      {children}
    </button>
  );
}

export type LeadActions = { search(): void; settings(): void; shortcuts(): void; usage(): void };

export function WindowLead({ actions }: { actions: LeadActions }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const trail = useTrail();
  const project = /^\/atelier\/([^/]+)/.exec(pathname)?.[1];
  return (
    <div data-window-lead className="fixed start-0 top-0 z-50 flex h-12 items-center gap-0.5 ps-2">
      <DropdownMenu>
        <DropdownMenuTrigger>
          <BarButton label={t('bar_menu')}>
            {/* the app's mark, as at the start of any window's bar */}
            <Logo small className="size-4" />
          </BarButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {project ? (
            <DropdownMenuItem onSelect={() => navigate(`/atelier/${project}`)}>
              <CodeSimple />
              {t('ai_conv_new')}
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem onSelect={() => navigate('/chat')}>
            <ChatsCircle />
            {t('chat_new')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => navigate('/new')}>
            <Plus />
            {t('nav_new_client')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={actions.search}>
            <MagnifyingGlass />
            {t('search')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={actions.usage}>
            <ChartLine />
            {t('usage_title')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={actions.shortcuts}>
            <Keyboard />
            {t('settings_shortcuts')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={actions.settings}>
            <GearSix />
            {t('settings')}
          </DropdownMenuItem>
          {inDesktop() ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => windowDo('close')}>
                <X />
                {t('bar_quit')}
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      <AnimatedSidebarTrigger
        className={buttonClass('ghost', 'icon-sm', 'text-muted-foreground')}
        aria-label={t('toggle_sidebar')}
        title={`${t('toggle_sidebar')} ([)`}
      >
        <SidebarSimple className="size-4 rtl:-scale-x-100" />
      </AnimatedSidebarTrigger>
      <span className="hidden items-center gap-0.5 md:flex">
        <BarButton label={t('bar_back')} disabled={!trail.back} onClick={() => navigate(-1)}>
          <ArrowLeft className="rtl:-scale-x-100" />
        </BarButton>
        <BarButton label={t('bar_forward')} disabled={!trail.forward} onClick={() => navigate(1)}>
          <ArrowRight className="rtl:-scale-x-100" />
        </BarButton>
      </span>
    </div>
  );
}

/** What takes a press for itself: anywhere else in the bar moves the window. */
const TAKES =
  'button, a, input, textarea, select, label, [role="button"], [role="tab"], [role="menu"], [role="dialog"], [role="alertdialog"], [role="separator"], [contenteditable="true"], [data-no-drag]';

/** Minimize, maximize and close, above everything, and the bar that moves the window. In a browser, nothing. */
export function WindowControls() {
  return inDesktop() ? <Controls /> : null;
}

function Controls() {
  const { t } = useI18n();
  const [max, setMax] = useState(false);
  useEffect(() => windowIs(setMax), []);
  // what fills the whole window starts under them
  useEffect(() => {
    document.documentElement.style.setProperty('--window-bar', `${BAR}px`);
    return () => void document.documentElement.style.removeProperty('--window-bar');
  }, []);
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (e.button !== 0 || e.clientY >= BAR || !(e.target instanceof Element)) return;
      // what fills the window behind a dialog is a button, and the bar all the same
      const behind = e.target.matches('[data-window-drag]');
      if (!behind && e.target.closest(TAKES)) return;
      // the window follows the pointer from here, and a second press fills the screen, as with any title bar
      e.preventDefault();
      if (behind) {
        const swallow = (c: MouseEvent) => (c.preventDefault(), c.stopPropagation());
        window.addEventListener('click', swallow, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 400);
      }
      windowDo(e.detail === 2 ? 'toggleMaximize' : 'startDragging');
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, []);
  // pressed over a dialog, they are not a press outside it: it stays, with what is typed or drawn in it
  const apart = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const stop = (e: Event) => e.stopPropagation();
    const keep = (e: Event) => (e.preventDefault(), e.stopPropagation());
    el.addEventListener('pointerdown', stop);
    el.addEventListener('mousedown', keep);
    return () => {
      el.removeEventListener('pointerdown', stop);
      el.removeEventListener('mousedown', keep);
    };
  }, []);
  const button =
    'grid h-12 w-11 place-items-center text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [&_svg]:size-4';
  return createPortal(
    // over everything, dialogs too: the window can always be moved out of the way or closed. At the end of the bar, so
    // on the left in Arabic, in the order Windows has them
    <div ref={apart} className="pointer-events-auto fixed end-0 top-0 z-[10000]">
      <div dir="ltr" className="flex">
        <button type="button" aria-label={t('bar_minimize')} className={button} onClick={() => windowDo('minimize')}>
          <Minus />
        </button>
        <button
          type="button"
          aria-label={t(max ? 'bar_restore' : 'bar_maximize')}
          className={button}
          onClick={() => windowDo('toggleMaximize')}
        >
          {max ? <CopySimple className="-scale-x-100" /> : <Square />}
        </button>
        <button
          type="button"
          aria-label={t('bar_close')}
          className={cn(button, 'hover:bg-[#c42b1c] hover:text-white')}
          onClick={() => windowDo('close')}
        >
          <X />
        </button>
      </div>
    </div>,
    document.body,
  );
}
