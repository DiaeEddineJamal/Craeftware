/*
 * The frame around every screen (D96): beUI's animated sidebar with the logo and its collapse toggle
 * at the top (Linear), search as its first row, the clients and their projects, and Settings at the
 * bottom. Each screen draws its own PageHeader; there is no empty top bar.
 */
import {
  ArrowsClockwise,
  ChatCircle,
  Code,
  Desktop,
  ChartLine,
  GearSix,
  Info,
  Keyboard,
  MagnifyingGlass,
  PaintBrushBroad,
  Palette,
  Graph,
  Cube,
  ArrowCircleUp,
  Pulse,
  Browsers,
  Plug,
  Moon,
  Plus,
  SidebarSimple,
  SlidersHorizontal,
  SquaresFour,
  Sun,
  Translate,
} from '@phosphor-icons/react';
import { useCallback, useEffect, useRef, useState, type ReactNode, type CSSProperties } from 'react';
import { Link, Outlet, useHref, useLocation, useNavigate } from 'react-router';
import { Button, buttonClass } from '@frescokit/ui/button';
import {
  AnimatedSidebar,
  AnimatedSidebarContent,
  AnimatedSidebarFooter,
  AnimatedSidebarGroup,
  AnimatedSidebarGroupLabel,
  AnimatedSidebarHeader,
  AnimatedSidebarInset,
  AnimatedSidebarMenu,
  AnimatedSidebarMenuButton,
  AnimatedSidebarMenuItem,
  AnimatedSidebarMenuSub,
  AnimatedSidebarMenuSubButton,
  AnimatedSidebarMenuSubItem,
  AnimatedSidebarProvider,
  AnimatedSidebarRail,
  AnimatedSidebarTrigger,
  useAnimatedSidebar,
} from '@frescokit/ui/motion/animated-sidebar';
import { CommandPalette, type CommandItem } from '@frescokit/ui/motion/command-palette';
import { ResizeHandle, useStoredWidth } from '@frescokit/ui/resize-handle';
import { DARK, LIGHT, ThemeSelector } from '@frescokit/ui/rare/theme-selector';
import { Segmented } from '@frescokit/ui/segmented';
import { SettingsDialog, SettingsGroup, SettingsRow, useSettingsShortcut } from '@frescokit/ui/settings-dialog';
import { Kbd } from '@frescokit/ui/small';
import { useTheme } from '@frescokit/ui/theme/theme';
import { api, errorKey, projectHome, useProjects, useSession } from '@/api';
import { toast } from '@frescokit/ui/toast';
import { useI18n } from '@/i18n/i18n';
import { UI_LOCALES } from '@/i18n/messages';
import { Logo } from './Logo';
import { LaunchUpdateCheck, SystemSettings, UpdatesSettings } from './SettingsExtras';
import { hitPath, useMessageSearch } from './workspace/Search';
import { ConnectorsSettings } from './workspace/Connectors';
import { ForgeSettings } from './workspace/ForgeSettings';
import { Monogram } from './Monogram';
import { OPEN_SETTINGS } from './settings-link';
import { UsageWindow } from './UsageWindow';

/** A sidebar entry: a real link (new tab works) that routes inside the app on a plain click. */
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

/** The sidebar's top row: the product and the toggle; folded, only the toggle. */
function SidebarTop() {
  const { t } = useI18n();
  const { state } = useAnimatedSidebar();
  const folded = state === 'collapsed';
  return (
    <div className="flex h-9 items-center gap-1">
      {folded ? null : (
        <Link
          to="/"
          className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Logo className="size-4 shrink-0" />
          <span className="truncate">{t('app_name')}</span>
        </Link>
      )}
      <AnimatedSidebarTrigger
        className={buttonClass('ghost', 'icon-sm', folded ? 'mx-auto text-muted-foreground' : 'text-muted-foreground')}
        title={`${t('toggle_sidebar')} ([)`}
      >
        <SidebarSimple className="size-4 rtl:-scale-x-100" />
      </AnimatedSidebarTrigger>
    </div>
  );
}

/** The sidebar's edge: drag to resize, click to fold (D115); folded, the plain rail unfolds it. */
/** Entering the Atelier folds the sidebar to its rail, for room (D116); it can be unfolded again. */
function FoldInAtelier() {
  const { pathname } = useLocation();
  const { setOpen } = useAnimatedSidebar();
  const inAtelier = pathname.startsWith('/atelier');
  const was = useRef(inAtelier);
  useEffect(() => {
    if (inAtelier && !was.current) setOpen(false);
    was.current = inAtelier;
  }, [inAtelier, setOpen]);
  // arriving straight in the Atelier folds it too
  useEffect(() => {
    if (inAtelier) setOpen(false);
    // on first render only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

function SidebarEdge({ width }: { width: ReturnType<typeof useStoredWidth> }) {
  const { t } = useI18n();
  const { state, toggleSidebar } = useAnimatedSidebar();
  if (state === 'collapsed') return <AnimatedSidebarRail />;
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

export function Shell() {
  const { t, locale, setLocale } = useI18n();
  const { mode, setMode } = useTheme();
  const { pathname, search } = useLocation();
  const projectSection = new URLSearchParams(search).get('tab');
  const navigate = useNavigate();
  const session = useSession();
  const projects = useProjects();
  const [palette, setPalette] = useState(false);
  // Ctrl+K looks in the conversations' messages too (D155)
  const [typed, setTyped] = useState('');
  const { words, hits } = useMessageSearch(palette ? typed : '');
  const sidebar = useStoredWidth('fk-platform-sidebar-width', 240, 200, 360);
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

  const go = t('palette_go');
  const actions = t('palette_actions');
  const items: CommandItem[] = [
    { id: 'go:clients', label: t('nav_clients'), group: go, icon: SquaresFour, onSelect: () => navigate('/') },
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
    <AnimatedSidebarProvider style={{ '--sidebar-width': `${sidebar.width}px` } as CSSProperties}>
      <AnimatedSidebar collapsible="icon" ariaLabel={t('app_name')}>
        <AnimatedSidebarHeader>
          <SidebarTop />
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
          {/* the AI harness has its own place (D115), under its own heading like Projects (D116) */}
          <AnimatedSidebarGroup>
            <AnimatedSidebarGroupLabel>{t('nav_create')}</AnimatedSidebarGroupLabel>
            <AnimatedSidebarMenu>
              <AnimatedSidebarMenuItem>
                <NavButton
                  to="/atelier"
                  isActive={pathname.startsWith('/atelier')}
                  icon={<PaintBrushBroad weight={pathname.startsWith('/atelier') ? 'fill' : 'regular'} />}
                >
                  {t('ai_page_title')}
                </NavButton>
              </AnimatedSidebarMenuItem>
            </AnimatedSidebarMenu>
          </AnimatedSidebarGroup>
          <AnimatedSidebarGroup>
            <div className="flex items-center">
              <AnimatedSidebarGroupLabel className="flex-1">{t('nav_clients')}</AnimatedSidebarGroupLabel>
            </div>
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
                      <NavButton to={to} isActive={pathname.startsWith(to)} icon={<Monogram name={p.name} />}>
                        {p.name}
                      </NavButton>
                    </AnimatedSidebarMenuItem>
                  );
                return (
                  <AnimatedSidebarMenuItem key={p.id}>
                    <NavButton to={to} isActive={pathname === to && !projectSection} icon={<Monogram name={p.name} />}>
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
        <AnimatedSidebarFooter>
          <AnimatedSidebarMenu>
            {/* cost, tokens and limits of Claude Code and Codex on this computer (D116) */}
            <AnimatedSidebarMenuItem>
              <AnimatedSidebarMenuButton onSelect={() => setUsage(true)} icon={<ChartLine />}>
                {t('usage_title')}
              </AnimatedSidebarMenuButton>
            </AnimatedSidebarMenuItem>
            <AnimatedSidebarMenuItem>
              <AnimatedSidebarMenuButton
                onSelect={openSettings}
                icon={<GearSix />}
                badge={<span dir="ltr">{session.data?.frescokit}</span>}
              >
                {t('settings')}
              </AnimatedSidebarMenuButton>
            </AnimatedSidebarMenuItem>
          </AnimatedSidebarMenu>
        </AnimatedSidebarFooter>
        <SidebarEdge width={sidebar} />
        <UsageWindow open={usage} onOpenChange={setUsage} />
        <FoldInAtelier />
      </AnimatedSidebar>
      <AnimatedSidebarInset>
        <div className="flex min-h-svh flex-1 flex-col">
          <Outlet />
        </div>
      </AnimatedSidebarInset>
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
            icon: <PaintBrushBroad />,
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
                <SettingsGroup>
                  <SettingsRow label={t('about_version')}>
                    <span className="font-mono text-xs text-muted-foreground" dir="ltr">
                      FrescoKit {session.data?.frescokit}
                    </span>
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
