/*
 * The frame around every screen (D96): beUI's animated sidebar with the logo and its collapse toggle
 * at the top (Linear), Usage and Settings at the bottom. Between them, one of the platform's three places,
 * picked with the switch under the logo (D177, D198): Studio's projects, Sinopis's chats, or its code. Each screen draws its own PageHeader; there is no empty top bar.
 */
import {
  ArrowsClockwise,
  ChatCircle,
  ChatsCircle,
  Code,
  CodeSimple,
  Desktop,
  ChartLine,
  GearSix,
  Info,
  Keyboard,
  Microphone,
  MagnifyingGlass,
  IntersectThree,
  Palette,
  Graph,
  Cube,
  ArrowCircleUp,
  Pulse,
  Browsers,
  Plug,
  Moon,
  Plus,
  Shapes,
  SlidersHorizontal,
  SquaresFour,
  Sun,
  Translate,
} from '@phosphor-icons/react';
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode, type CSSProperties } from 'react';
import { Link, Outlet, useHref, useLocation, useNavigate } from 'react-router';
import { Button } from '@craeftware/ui/button';
import {
  AnimatedSidebar,
  AnimatedSidebarContent,
  AnimatedSidebarFooter,
  AnimatedSidebarGroup,
  AnimatedSidebarHeader,
  AnimatedSidebarInset,
  AnimatedSidebarMenu,
  AnimatedSidebarMenuButton,
  AnimatedSidebarMenuItem,
  AnimatedSidebarMenuSub,
  AnimatedSidebarMenuSubButton,
  AnimatedSidebarMenuSubItem,
  AnimatedSidebarProvider,
  useAnimatedSidebar,
} from '@craeftware/ui/motion/animated-sidebar';
import { CommandPalette, type CommandItem } from '@craeftware/ui/motion/command-palette';
import { ResizeHandle, useStoredWidth } from '@craeftware/ui/resize-handle';
import { DARK, LIGHT, ThemeSelector } from '@craeftware/ui/rare/theme-selector';
import { Segmented } from '@craeftware/ui/segmented';
import { SettingsDialog, SettingsGroup, SettingsRow, useSettingsShortcut } from '@craeftware/ui/settings-dialog';
import { Kbd } from '@craeftware/ui/small';
import { useTheme } from '@craeftware/ui/theme/theme';
import { api, errorKey, projectHome, useProjects, useSession } from '@/api';
import { SoundProvider } from '@craeftware/ui/lib/sound';
import { cn } from '@craeftware/ui/lib/utils';
import { toast } from '@craeftware/ui/toast';
import { Logo } from '@/Logo';
import { Wordmark } from '@/Wordmark';
import { useI18n } from '@/i18n/i18n';
import { UI_LOCALES } from '@/i18n/messages';
import { VoiceSettings } from '@/speech/Voice';
import { LaunchUpdateCheck, SystemSettings, UpdatesSettings, VersionBadge, Versions } from './SettingsExtras';
import { SinopisNav } from './workspace/Atelier';
import { ChatNav } from './workspace/Chat';
import { CHATS, convPath } from './workspace/chats';
import { byNeed, News, useAllConversations, usePlaceMarks, useWaiting, type Waits } from './workspace/News';
import { useWhyItWaits, WaitingRow } from './workspace/Waiting';
import { hitPath, useMessageSearch } from './workspace/Search';
import { ConnectorsSettings } from './workspace/Connectors';
import { ForgeSettings } from './workspace/ForgeSettings';
import { Monogram } from './Monogram';
import { barRoom, useLeadRoom, WindowLead } from './WindowBar';
import { OPEN_SETTINGS } from './settings-link';
import { UsageWindow } from './UsageWindow';

/** A project's sections, in the sidebar under the open project (D116). */
const SECTIONS = [
  ['canvas', Graph, 'tab_canvas'],
  ['modules', Cube, 'tab_modules'],
  ['brand', Palette, 'tab_brand'],
  ['code', Code, 'tab_code'],
  ['upgrades', ArrowCircleUp, 'tab_upgrades'],
  ['activity', Pulse, 'tab_activity'],
  ['backoffice', Browsers, 'bo_button'],
] as const;

/** Whether Sinopis's conversations were folded away last time (D108). */
const LIST_KEY = 'fk-platform-ai-list';
/** And Chat's (D198). */
const CHATS_KEY = 'fk-platform-chat-list';

/** A sidebar entry: a real link (new tab works) that routes inside the app on a plain click. */
function NavButton({
  to,
  ...rest
}: {
  to: string;
  icon?: ReactNode;
  badge?: ReactNode;
  isActive?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const href = useHref(to);
  const navigate = useNavigate();
  return <AnimatedSidebarMenuButton href={href} navigate={() => navigate(to)} {...rest} />;
}

type Place = 'studio' | 'chat' | 'code';
/** Which of the three places an address is in (D198); Sinopis is the last two. */
const placeOf = (pathname: string): Place =>
  /^\/chat(?:\/|$)/.test(pathname) ? 'chat' : /^\/atelier(?:\/|$)/.test(pathname) ? 'code' : 'studio';
const PLACES = [
  ['studio', 'nav_studio', SquaresFour],
  ['chat', 'nav_chat', ChatsCircle],
  ['code', 'nav_code', CodeSimple],
] as const;
/** Where each place starts. */
const START = { studio: '/', chat: '/chat', code: '/atelier' };
/**
 * The narrowest the sidebar gets: its margins and the switch's three words, whole in every language (D198). They
 * take 191 px in Arabic, the widest; a longer word one day needs more, and its test says so.
 */
export const SIDEBAR_MIN = 216;

/**
 * Between the platform's three places (D177, D198), each going back to where it was left; from a place, its own
 * entry goes to its start. A line sets Studio apart from Sinopis's two.
 */
function PlaceSwitch({ here, left }: { here: Place; left: Record<Place, string> }) {
  const { t } = useI18n();
  const { isMobile, setOpenMobile } = useAnimatedSidebar();
  const to = (place: Place) => (place === here ? START[place] : left[place]);
  // what waits in the others (D205)
  const marks: Partial<Record<Place, 'asks' | 'unread'>> = usePlaceMarks();
  return (
    <nav aria-label={t('nav_places')} className="mb-1 flex items-center rounded-lg bg-muted p-0.5">
      {PLACES.map(([place, label]) => (
        <Fragment key={place}>
          <Link
            to={to(place)}
            aria-current={place === here ? 'true' : undefined}
            onClick={() => isMobile && setOpenMobile(false)}
            // never cut short: each word keeps its room, and the sidebar stops before they meet
            className={cn(
              'relative flex h-7 flex-auto shrink-0 items-center justify-center rounded-md px-2 text-[13px] font-medium whitespace-nowrap text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
              place === here && 'bg-background text-foreground shadow-sm',
            )}
          >
            {t(label)}
            {place !== here && marks[place] ? (
              // in the corner, so it takes no width from the words
              <span
                role="img"
                aria-label={t(marks[place] === 'asks' ? 'atelier_conv_asking' : 'atelier_conv_unread')}
                className={cn(
                  'absolute end-0.5 top-0.5 size-1.5 rounded-full',
                  marks[place] === 'asks' ? 'bg-warning' : 'bg-primary',
                )}
              />
            ) : null}
          </Link>
          {place === 'studio' ? <span aria-hidden className="mx-0.5 h-3.5 w-px shrink-0 bg-border-strong" /> : null}
        </Fragment>
      ))}
    </nav>
  );
}

/** The sidebar's edge: drag to resize, click to close (D115). */
function SidebarEdge({ width }: { width: ReturnType<typeof useStoredWidth> }) {
  const { t } = useI18n();
  const { state, toggleSidebar } = useAnimatedSidebar();
  if (state === 'collapsed') return null;
  return (
    <ResizeHandle
      width={width.width}
      min={width.min}
      max={width.max}
      onResize={width.setWidth}
      onReset={width.reset}
      onClick={toggleSidebar}
      label={t('sidebar_resize')}
      title={t('sidebar_resize_hint')}
      className="start-full hidden -translate-x-1/2 md:block rtl:translate-x-1/2"
    />
  );
}

/** The page beside the sidebar; its header leaves the window's buttons their room (D203). */
function Page() {
  const room = useLeadRoom();
  return (
    <AnimatedSidebarInset style={barRoom(room, true)}>
      <div className="flex min-h-svh flex-1 flex-col">
        <Outlet />
      </div>
    </AnimatedSidebarInset>
  );
}

/** The window's edge while the sidebar is closed (D203): the pointer that touches it brings the sidebar over the page. */
function Edge({ onReach }: { onReach(): void }) {
  const { isMobile, open } = useAnimatedSidebar();
  if (open || isMobile) return null;
  return (
    <div
      aria-hidden
      data-testid="sidebar-edge"
      onPointerEnter={(e) => e.pointerType === 'mouse' && !e.buttons && onReach()}
      className="fixed inset-y-0 start-0 z-30 w-2"
    />
  );
}

/** What belongs to the sidebar though it is drawn elsewhere: its menus and dialogs, and the bar's buttons over it. */
const OF_SIDEBAR =
  '[data-slot="sidebar"], [data-window-lead], [role="menu"], [role="dialog"], [role="alertdialog"], [data-radix-popper-content-wrapper]';

/** While the sidebar is over the page: it goes once the pointer has left it, or on Escape. */
function Peeking({ on, onEnd }: { on: boolean; onEnd(): void }) {
  const { open } = useAnimatedSidebar();
  const end = useRef(onEnd);
  useEffect(() => {
    end.current = onEnd;
  });
  // kept open with its button, it is not over the page any more
  useEffect(() => {
    if (on && open) end.current();
  }, [on, open]);
  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stay = () => {
      clearTimeout(timer);
      timer = undefined;
    };
    const leave = () => {
      timer ??= setTimeout(() => {
        timer = undefined;
        // a menu opened from it is still there, or something is being typed in it: it waits
        const typing = document.activeElement?.matches('[data-slot="sidebar"] :is(input, textarea)');
        if (!typing && !document.querySelector('[role="menu"], [role="dialog"], [role="alertdialog"]')) end.current();
      }, 250);
    };
    const onMove = (e: PointerEvent) =>
      e.buttons || (e.target instanceof Element && e.target.closest(OF_SIDEBAR)) ? stay() : leave();
    // over a frame no move is heard: leaving the sidebar is enough
    // a conversation dragged to a folder: the browser says the pointer is gone when it takes the drag over
    let dragging = false;
    const onDrag = (e: DragEvent) => {
      dragging = e.type === 'dragstart';
      stay();
    };
    const onOut = (e: PointerEvent) => {
      const to = e.relatedTarget;
      if (!dragging && !e.buttons && !(to instanceof Element && to.closest(OF_SIDEBAR))) leave();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !e.defaultPrevented && end.current();
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerout', onOut);
    for (const type of ['dragstart', 'dragend'] as const) document.addEventListener(type, onDrag);
    document.addEventListener('keydown', onKey);
    return () => {
      stay();
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerout', onOut);
      for (const type of ['dragstart', 'dragend'] as const) document.removeEventListener(type, onDrag);
      document.removeEventListener('keydown', onKey);
    };
  }, [on]);
  return null;
}

export function Shell() {
  const { t, locale, setLocale } = useI18n();
  const { mode, setMode } = useTheme();
  const { pathname, search } = useLocation();
  // where each place was left, for the switch to go back to (D177)
  const here = placeOf(pathname);
  const [left, setLeft] = useState<Record<Place, string>>(START);
  // a form being filled or a setup is not a place to go back to
  const at = here === 'studio' && !/^\/(projects\/|$)/.test(pathname) ? '/' : pathname + search;
  if (left[here] !== at) setLeft({ ...left, [here]: at });
  // open or folded, each place its own; Sinopis's are kept for next time (D108)
  const [open, setOpen] = useState<Record<Place, boolean>>(() => ({
    studio: true,
    chat: localStorage.getItem(CHATS_KEY) !== 'closed',
    code: localStorage.getItem(LIST_KEY) !== 'closed',
  }));
  const [, , projectId, cid] = here === 'code' ? pathname.split('/') : [];
  const chatId = /^\/chat\/([0-9a-f]{12})$/.exec(pathname)?.[1];
  const projectSection = new URLSearchParams(search).get('tab');
  const navigate = useNavigate();
  const session = useSession();
  const projects = useProjects();
  const [palette, setPalette] = useState(false);
  // Ctrl+K looks in the conversations' messages too (D155)
  const [typed, setTyped] = useState('');
  const { words, hits } = useMessageSearch(palette ? typed : '', 'all');
  const sidebar = useStoredWidth('fk-platform-sidebar-width', 240, SIDEBAR_MIN, 360);
  const [settings, setSettings] = useState(false);
  const [usage, setUsage] = useState(false);
  const [section, setSection] = useState('general');
  // the project Forge's section opens on, when Forge's own menu opened it (D134)
  const [forgeScope, setForgeScope] = useState<string | undefined>();
  const openSettings = useCallback(() => {
    setForgeScope(undefined);
    setSettings(true);
  }, []);
  // the launch update check opens Settings on Updates (D111)
  const openUpdates = useCallback(() => {
    setSection('updates');
    setSettings(true);
  }, []);
  useSettingsShortcut(openSettings);
  // another screen asks for a section of Settings (the Atelier's Manage connectors, D116)
  useEffect(() => {
    const open = (e: Event) => {
      const detail = (e as CustomEvent).detail as string | { section: string; project?: string } | undefined;
      setSection(typeof detail === 'object' ? detail.section : String(detail ?? 'general'));
      setForgeScope(typeof detail === 'object' ? detail.project : undefined);
      setSettings(true);
    };
    window.addEventListener(OPEN_SETTINGS, open);
    return () => window.removeEventListener(OPEN_SETTINGS, open);
  }, []);
  const openShortcuts = useCallback(() => {
    setSection('shortcuts');
    setSettings(true);
  }, []);
  // Ctrl+/ anywhere, typing included (D158); by the character, which moves with the keyboard's layout
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.key !== '/') return;
      e.preventDefault();
      openShortcuts();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openShortcuts]);
  const found = (projects.data ?? []).filter((p) => p.found);
  const current = found.find((p) => pathname.startsWith(`/projects/${p.id}`));

  // what waits for the person, and the way to the next of them from the keyboard (D207)
  const waiting = useWaiting();
  const why = useWhyItWaits();
  const { lists } = useAllConversations();
  const [told, setTold] = useState('');
  const opened = `${here === 'chat' ? CHATS : projectId}:${here === 'chat' ? chatId : cid}`;
  const next = useRef(() => {});
  const last = useRef<Waits | null>(null);
  useEffect(() => {
    next.current = () => {
      // from the one that is open, also when opening it was all it waited for
      const from = waiting.find((x) => x.key === opened) ?? (last.current?.key === opened ? last.current : null);
      const others = waiting.filter((x) => x.key !== opened);
      const x = (from && others.find((o) => byNeed(from, o) <= 0)) || others[0];
      last.current = x ?? null;
      // said, not shown: nothing moves for a key that has nowhere to go
      setTold(x ? '' : t('waiting_none'));
      if (x) void navigate(convPath(x.project, x.c.id));
    };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // by the character, which moves with the keyboard's layout (with Shift on a French one); an editor has its own use of it
      if (!e.ctrlKey || e.altKey || e.key !== '.' || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      e.preventDefault();
      next.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const [peek, setPeek] = useState(false);
  const lead = {
    search: () => setPalette(true),
    settings: openSettings,
    shortcuts: openShortcuts,
    usage: () => setUsage(true),
  };

  const go = t('palette_go');
  const actions = t('palette_actions');
  const asked = !!typed.trim();
  const items: CommandItem[] = [
    // before anything is typed, what waits; then any conversation, by its name or its project's
    ...(asked ? [] : waiting).map((x) => ({
      id: `waiting:${x.key}`,
      label: x.title,
      group: t('waiting_title'),
      keywords: [x.name, why(x)],
      icon: ChatCircle,
      onSelect: () => navigate(convPath(x.project, x.c.id)),
    })),
    ...(asked ? lists : []).flatMap((l) =>
      (l.convs ?? []).map((c) => ({
        id: `conversation:${l.id}:${c.id}`,
        label: c.title || t(l.id === CHATS ? 'chat_untitled' : 'ai_conv_untitled'),
        group: t('palette_conversations'),
        keywords: [l.name || t('nav_chat')],
        icon: ChatCircle,
        onSelect: () => navigate(convPath(l.id, c.id)),
      })),
    ),
    { id: 'go:clients', label: t('nav_studio'), group: go, icon: SquaresFour, onSelect: () => navigate('/') },
    { id: 'go:chat', label: t('chat_new'), group: go, icon: ChatsCircle, onSelect: () => navigate('/chat') },
    { id: 'go:artifacts', label: t('art_title'), group: go, icon: Shapes, onSelect: () => navigate('/chat/artifacts') },
    ...found.map((p) => ({
      id: `project:${p.id}`,
      label: p.name,
      group: go,
      keywords: [p.path],
      icon: SquaresFour,
      onSelect: () => navigate(projectHome(p)),
    })),
    { id: 'new-client', label: t('nav_new_client'), group: actions, icon: Plus, onSelect: () => navigate('/new') },
    { id: 'settings', label: t('settings'), group: actions, icon: GearSix, onSelect: openSettings },
    { id: 'shortcuts', label: t('settings_shortcuts'), group: actions, icon: Keyboard, onSelect: openShortcuts },
    { id: 'usage', label: t('usage_title'), group: actions, icon: ChartLine, onSelect: () => setUsage(true) },
    // inside a project: its folder in VS Code (the header exports it instead, D101)
    ...(current
      ? [
          {
            id: 'open-vscode',
            label: t('open_vscode'),
            group: actions,
            icon: Code,
            onSelect: () =>
              void api(`/api/projects/${current.id}/open`, { method: 'POST' })
                .then(() => toast.success(t('opened_vscode')))
                .catch((e) => toast.error(t(errorKey(e)))),
          },
        ]
      : []),
    {
      id: 'theme:light',
      label: `${t('theme')}: ${t('theme_light')}`,
      group: actions,
      icon: Sun,
      onSelect: () => setMode('light'),
    },
    {
      id: 'theme:dark',
      label: `${t('theme')}: ${t('theme_dark')}`,
      group: actions,
      icon: Moon,
      onSelect: () => setMode('dark'),
    },
    {
      id: 'theme:system',
      label: `${t('theme')}: ${t('theme_system')}`,
      group: actions,
      icon: Desktop,
      onSelect: () => setMode('system'),
    },
    ...UI_LOCALES.filter((l) => l.code !== locale).map((l) => ({
      id: `language:${l.code}`,
      label: t('switch_language', { language: l.label }),
      group: actions,
      keywords: ['language', 'langue', 'لغة'],
      icon: Translate,
      onSelect: () => setLocale(l.code),
    })),
    // already matched by the server; its words as keywords keep them in the palette's own filter
    ...hits.slice(0, 12).map((h) => ({
      id: `message:${h.turn}:${h.from}`,
      label: `${h.title || t('ai_conv_untitled')}: ${h.before}${h.match}${h.after}`,
      group: t('atelier_search_messages'),
      keywords: words.split(/\s+/),
      icon: ChatCircle,
      onSelect: () => navigate(hitPath(h)),
    })),
  ];

  /** Sinopis's own (D158), under the platform's. */
  const sinopis: [string, string][] = [
    ['Enter', t('sk_send')],
    ['Shift Enter', t('sk_line')],
    ['/', t('sk_skills')],
    ['@', t('sk_mention')],
    ['↑', t('sk_last')],
    ['Ctrl U', t('sk_files')],
    ['Ctrl Shift 9', t('sk_quote')],
    ['Ctrl 1–9', t('sk_model')],
    ['↑ ↓  Shift  Enter', t('sk_note')],
    ['Ctrl Enter', t('sk_commit')],
    ['Ctrl .', t('sk_next_waiting')],
    ['Ctrl /', t('sk_page')],
  ];
  const shortcuts: [string, string][] = [
    ['Ctrl K', t('shortcut_palette')],
    ['[', t('toggle_sidebar')],
    ['Ctrl ,', t('settings')],
    ['Ctrl S', t('shortcut_save')],
  ];

  return (
    // the sidebar is dragged wider or narrower (D115); its width is kept for next time
    <AnimatedSidebarProvider
      open={open[here]}
      onOpenChange={(o) => {
        setOpen((all) => (all[here] === o ? all : { ...all, [here]: o }));
        if (here !== 'studio') localStorage.setItem(here === 'chat' ? CHATS_KEY : LIST_KEY, o ? 'open' : 'closed');
      }}
      style={{ '--sidebar-width': `${sidebar.width}px` } as CSSProperties}
    >
      <p role="status" className="sr-only">
        {told}
      </p>
      <WindowLead actions={lead} />
      {/* the chats' own page tells of its questions; their library and memory do not */}
      <News
        projectId={here === 'chat' ? (chatId || pathname === '/chat' ? CHATS : undefined) : projectId}
        cid={here === 'chat' ? chatId : cid}
      />
      <Edge onReach={() => setPeek(true)} />
      <AnimatedSidebar collapsible="offcanvas" peek={peek} ariaLabel={t('app_name')}>
        <Peeking on={peek} onEnd={() => setPeek(false)} />
        {/* under the bar's buttons */}
        <AnimatedSidebarHeader className="pt-12">
          <PlaceSwitch here={here} left={left} />
          <WaitingRow list={waiting} />
        </AnimatedSidebarHeader>
        {here !== 'studio' ? (
          // Chat App's sounds are Sinopis's only (D131)
          <SoundProvider enabled>
            {here === 'chat' ? (
              <ChatNav pathname={pathname} cid={chatId} />
            ) : (
              <SinopisNav projectId={projectId} cid={cid} />
            )}
          </SoundProvider>
        ) : (
          <nav aria-label={t('nav_studio')} className="flex min-h-0 flex-1 flex-col">
            <AnimatedSidebarHeader className="pt-0">
              <AnimatedSidebarMenu>
                <AnimatedSidebarMenuItem>
                  <AnimatedSidebarMenuButton
                    onSelect={() => setPalette(true)}
                    icon={<MagnifyingGlass />}
                    badge={<Kbd className="h-[18px] px-1 text-[10px]">Ctrl K</Kbd>}
                  >
                    {t('search')}
                  </AnimatedSidebarMenuButton>
                </AnimatedSidebarMenuItem>
              </AnimatedSidebarMenu>
            </AnimatedSidebarHeader>
            <AnimatedSidebarContent>
              <AnimatedSidebarGroup>
                <AnimatedSidebarMenu>
                  <AnimatedSidebarMenuItem>
                    <NavButton
                      to="/"
                      isActive={pathname === '/'}
                      icon={<SquaresFour weight={pathname === '/' ? 'fill' : 'regular'} />}
                    >
                      {t('nav_all_clients')}
                    </NavButton>
                  </AnimatedSidebarMenuItem>
                  {found.map((p) => {
                    const to = projectHome(p);
                    // a project from scratch opens in Forge, with none of the template's sections (D126)
                    if (p.kind === 'scratch')
                      return (
                        <AnimatedSidebarMenuItem key={p.id}>
                          <NavButton
                            to={to}
                            icon={<Monogram name={p.name} />}
                            // it has no page of its own: it opens in Sinopis, and says so
                            badge={<IntersectThree role="img" aria-label={t('nav_in_sinopis')} className="size-3.5" />}
                          >
                            {p.name}
                          </NavButton>
                        </AnimatedSidebarMenuItem>
                      );
                    return (
                      <AnimatedSidebarMenuItem key={p.id}>
                        <NavButton
                          to={to}
                          isActive={pathname === to && !projectSection}
                          icon={<Monogram name={p.name} />}
                        >
                          {p.name}
                        </NavButton>
                        {/* the open project's sections, under it (D116): no tab strip on its page */}
                        <AnimatedSidebarMenuSub open={pathname === to}>
                          {SECTIONS.map(([key, Icon, label]) => (
                            <AnimatedSidebarMenuSubItem key={key}>
                              <AnimatedSidebarMenuSubButton
                                icon={<Icon className="size-3.5" />}
                                isActive={pathname === to && (projectSection ?? 'canvas') === key}
                                onSelect={() => navigate(`${to}?tab=${key}`)}
                              >
                                {t(label)}
                                {key === 'upgrades' && p.upgrade.available ? (
                                  <span aria-hidden className="ms-1.5 inline-block size-1.5 rounded-full bg-primary" />
                                ) : null}
                              </AnimatedSidebarMenuSubButton>
                            </AnimatedSidebarMenuSubItem>
                          ))}
                        </AnimatedSidebarMenuSub>
                      </AnimatedSidebarMenuItem>
                    );
                  })}
                  <AnimatedSidebarMenuItem>
                    <NavButton to="/new" isActive={pathname.startsWith('/new')} icon={<Plus />}>
                      {t('nav_new_client')}
                    </NavButton>
                  </AnimatedSidebarMenuItem>
                </AnimatedSidebarMenu>
              </AnimatedSidebarGroup>
            </AnimatedSidebarContent>
          </nav>
        )}
        <AnimatedSidebarFooter>
          <AnimatedSidebarMenu>
            {/* cost, tokens and limits of Claude Code and Codex on this computer (D116) */}
            <AnimatedSidebarMenuItem>
              <AnimatedSidebarMenuButton onSelect={() => setUsage(true)} icon={<ChartLine />}>
                {t('usage_title')}
              </AnimatedSidebarMenuButton>
            </AnimatedSidebarMenuItem>
            <AnimatedSidebarMenuItem>
              <AnimatedSidebarMenuButton onSelect={openSettings} icon={<GearSix />} badge={<VersionBadge />}>
                {t('settings')}
              </AnimatedSidebarMenuButton>
            </AnimatedSidebarMenuItem>
          </AnimatedSidebarMenu>
        </AnimatedSidebarFooter>
        <SidebarEdge width={sidebar} />
        <UsageWindow open={usage} onOpenChange={setUsage} />
      </AnimatedSidebar>
      <Page />
      <CommandPalette
        items={items}
        open={palette}
        onOpenChange={setPalette}
        onQueryChange={setTyped}
        placeholder={t('palette_placeholder')}
        emptyMessage={t('palette_none')}
        labels={{ dialog: t('palette_title') }}
      />
      <SettingsDialog
        open={settings}
        onOpenChange={setSettings}
        section={section}
        onSectionChange={setSection}
        title={t('settings')}
        sections={[
          {
            id: 'general',
            label: t('settings_general'),
            icon: <SlidersHorizontal />,
            content: (
              <>
                <SettingsGroup>
                  <SettingsRow label={t('theme')} description={t('theme_lead')} stacked>
                    <ThemeSelector
                      label={t('theme')}
                      value={mode}
                      onChange={(v) => setMode(v as typeof mode)}
                      themes={[
                        { value: 'light', label: t('theme_light'), colors: LIGHT },
                        { value: 'dark', label: t('theme_dark'), colors: DARK },
                        { value: 'system', label: t('theme_system'), colors: [LIGHT, DARK] },
                      ]}
                    />
                  </SettingsRow>
                  <SettingsRow label={t('language')} description={t('language_lead')}>
                    <Segmented
                      label={t('language')}
                      value={locale}
                      onChange={(v) => setLocale(v)}
                      options={UI_LOCALES.map((l) => ({ value: l.code, label: l.label, lang: l.code }))}
                    />
                  </SettingsRow>
                  {/* the first-launch onboarding again (D114): the tools check and installs, the projects folder */}
                  <SettingsRow label={t('setup_again')} description={t('setup_again_lead')}>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSettings(false);
                        navigate('/setup');
                      }}
                    >
                      {t('setup_again_open')}
                    </Button>
                  </SettingsRow>
                </SettingsGroup>
              </>
            ),
          },
          {
            id: 'shortcuts',
            label: t('settings_shortcuts'),
            icon: <Keyboard />,
            content: (
              <>
                {[
                  { title: t('app_name'), rows: shortcuts },
                  { title: t('ai_page_title'), rows: sinopis },
                ].map((group) => (
                  <SettingsGroup key={group.title} title={group.title}>
                    {group.rows.map(([keys, what]) => (
                      <SettingsRow key={keys} label={what}>
                        <Kbd dir="ltr">{keys}</Kbd>
                      </SettingsRow>
                    ))}
                  </SettingsGroup>
                ))}
              </>
            ),
          },
          // the desktop app's updates and this computer's tools (D111); the same in a browser, where they apply
          {
            id: 'updates',
            label: t('settings_updates'),
            icon: <ArrowsClockwise />,
            content: <UpdatesSettings />,
          },
          // Forge's own settings (D134): for all projects, or one project's own
          {
            id: 'forge',
            label: t('settings_forge'),
            icon: <IntersectThree />,
            // a new key for each project asked for: the picker starts there
            content: <ForgeSettings key={forgeScope ?? 'global'} initialScope={forgeScope} />,
          },
          // MCP servers for every project, used by the Atelier (D115)
          {
            id: 'connectors',
            label: t('conn_title'),
            icon: <Plug />,
            content: <ConnectorsSettings />,
          },
          // dictation: the language spoken and the models (D193)
          {
            id: 'voice',
            label: t('settings_voice'),
            icon: <Microphone />,
            content: <VoiceSettings />,
          },
          {
            id: 'computer',
            label: t('settings_computer'),
            icon: <Desktop />,
            content: <SystemSettings />,
          },
          {
            id: 'about',
            label: t('settings_about'),
            icon: <Info />,
            content: (
              <>
                <div className="flex flex-col items-center gap-4 py-6">
                  <Logo className="size-16" />
                  <Wordmark className="h-9" />
                </div>
                <SettingsGroup>
                  <SettingsRow label={t('about_version')}>
                    <Versions />
                  </SettingsRow>
                  <SettingsRow label={t('about_projects_folder')} stacked>
                    <code className="block truncate font-mono text-xs text-muted-foreground" dir="ltr">
                      {session.data?.projectsDir}
                    </code>
                  </SettingsRow>
                </SettingsGroup>
                <Credits />
              </>
            ),
          },
        ]}
      />
      <LaunchUpdateCheck onOpen={openUpdates} />
    </AnimatedSidebarProvider>
  );
}

/** The libraries the interface is built with; Rare UI's licence asks for this visible link (D99). */
export function Credits() {
  const { t } = useI18n();
  const libs: [string, string][] = [
    ['Rare UI', 'https://rareui.com'],
    ['beUI', 'https://beui.dev'],
    ['ReUI', 'https://reui.io'],
    ['Beautiful UI', 'https://www.beautifului.dev'],
    ['libraries.dev', 'https://libraries.dev'],
    ['Texturina', 'https://github.com/Omnibus-Type/Texturina'],
    // the engine dictation runs on (D193)
    ['sherpa-onnx', 'https://k2-fsa.github.io/sherpa/onnx'],
    ['Phosphor Icons', 'https://phosphoricons.com'],
  ];
  return (
    <SettingsGroup title={t('about_credits')}>
      {libs.map(([name, url]) => (
        <SettingsRow key={name} label={name}>
          <a
            href={url}
            target="_blank"
            rel="noreferrer noopener"
            className="font-mono text-xs text-primary-ink hover:underline"
            dir="ltr"
          >
            {url.replace(/^https:\/\/(www\.)?/, '')}
          </a>
        </SettingsRow>
      ))}
    </SettingsGroup>
  );
}
