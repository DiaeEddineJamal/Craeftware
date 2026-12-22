/*
 * The frame around every screen (D96): beUI's animated sidebar built from the schema and permissions,
 * with the site and its fold toggle at the top, search as its first row and the user at the bottom;
 * a page header with the breadcrumb (ending in the page's h1) and the page's actions; Settings in a
 * dialog (Ctrl+,).
 */
import {
  ArrowSquareOut,
  CaretLeft,
  CaretUpDown,
  GearSix,
  Info,
  Keyboard,
  List,
  MagnifyingGlass,
  SidebarSimple,
  SignOut,
  SlidersHorizontal,
  User,
} from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { Fragment, useCallback, useState, type ReactNode } from 'react';
import { Link, Outlet, useHref, useLocation, useNavigate } from 'react-router';
import { api } from '@/api/client';
import { useSchema } from '@/api/schema';
import { useI18n } from '@/i18n/i18n';
import { UI_LOCALES } from '@/i18n/messages';
import { useTheme } from '@frescokit/ui/theme/theme';
import { Button, buttonClass } from '@frescokit/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@frescokit/ui/dropdown-menu';
import { Loader } from '@frescokit/ui/loader';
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
  AnimatedSidebarProvider,
  AnimatedSidebarRail,
  AnimatedSidebarTrigger,
  useAnimatedSidebar,
} from '@frescokit/ui/motion/animated-sidebar';
import { DARK, LIGHT, ThemeSelector } from '@frescokit/ui/rare/theme-selector';
import { Segmented } from '@frescokit/ui/segmented';
import { SettingsDialog, SettingsGroup, SettingsRow, useSettingsShortcut } from '@frescokit/ui/settings-dialog';
import { useIsMobile } from '@frescokit/ui/hooks/use-mobile';
import { Kbd } from '@frescokit/ui/small';
import { useBranding } from './branding';
import { CommandPalette, useCommandPalette } from './CommandPalette';
import { CrumbsProvider, useActionSlot, useCrumbList } from './crumbs';
import { ErrorBoundary } from './ErrorBoundary';
import { buildNav, navLabel } from './nav';
import { useSession, useSignOut } from './session';
import { roleName } from '@/app/roles';

export type Stats = {
  entries: { collection: string; n: number }[];
  submissions: { type: string; n: number; unread: number }[];
  media: { n: number; size: number };
  recentPages: { slug: string; updated_at: string; updated_by: string | null }[];
  recentSubmissions: { id: number; type: string; data: Record<string, any>; status: string; created_at: string }[];
};
export const useStats = () => useQuery({ queryKey: ['stats'], queryFn: () => api<Stats>('/api/admin/stats') });

export function Shell() {
  const i18n = useI18n();
  const { t, locale, setLocale } = i18n;
  const { mode, setMode } = useTheme();
  const brand = useBranding();
  const schema = useSchema();
  const { data: me } = useSession();
  const stats = useStats();
  const { pathname } = useLocation();
  const palette = useCommandPalette();
  const [settings, setSettings] = useState(false);
  const openSettings = useCallback(() => setSettings(true), []);
  useSettingsShortcut(openSettings);

  if (schema.isPending || !me) return <Loader fullscreen />;
  if (!schema.data) return <p className="p-6 text-destructive">{t('error_network')}</p>;
  const unread = stats.data?.submissions.reduce((n, s) => n + s.unread, 0) ?? 0;
  const nav = buildNav(schema.data, me, unread);
  const active = (to: string) => (to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(to + '/'));
  const mark = brand?.logo ? (
    <img src={brand.logo} alt="" className="size-4 rounded-[4px] object-contain" />
  ) : (
    // no logo yet: the site's initial on its brand colour, not an empty tile (D95)
    <span
      aria-hidden
      className="inline-flex size-4 items-center justify-center rounded-[4px] bg-primary text-[10px] font-medium text-primary-foreground"
    >
      {schema.data.name.slice(0, 1)}
    </span>
  );

  return (
    <CrumbsProvider>
      {/* a tablet starts with the menu folded: its room goes to the content */}
      <AnimatedSidebarProvider defaultOpen={window.innerWidth >= 1024}>
        <AnimatedSidebar collapsible="icon" ariaLabel={schema.data.name}>
          <AnimatedSidebarHeader>
            <SidebarTop name={schema.data.name} mark={mark} />
            <AnimatedSidebarMenu>
              <AnimatedSidebarMenuItem>
                <AnimatedSidebarMenuButton
                  onSelect={() => palette.setOpen(true)}
                  className="max-md:h-11"
                  icon={<MagnifyingGlass />}
                  badge={<Kbd className="h-[18px] px-1 text-[10px]">Ctrl K</Kbd>}
                >
                  {t('search')}
                </AnimatedSidebarMenuButton>
              </AnimatedSidebarMenuItem>
              {schema.data.siteUrl ? (
                <AnimatedSidebarMenuItem>
                  <AnimatedSidebarMenuButton
                    href={schema.data.siteUrl}
                    target="_blank"
                    icon={<ArrowSquareOut />}
                    className="max-md:h-11"
                  >
                    {t('view_site')}
                  </AnimatedSidebarMenuButton>
                </AnimatedSidebarMenuItem>
              ) : null}
            </AnimatedSidebarMenu>
          </AnimatedSidebarHeader>
          <AnimatedSidebarContent>
            {nav.map((g) => (
              <AnimatedSidebarGroup key={g.key}>
                {g.label ? <AnimatedSidebarGroupLabel>{t(g.label)}</AnimatedSidebarGroupLabel> : null}
                <AnimatedSidebarMenu>
                  {g.items.map((item) => {
                    const on = active(item.to);
                    const Icon = item.icon;
                    return (
                      <AnimatedSidebarMenuItem key={item.to}>
                        <NavButton
                          to={item.to}
                          isActive={on}
                          icon={<Icon weight={on ? 'fill' : 'regular'} />}
                          badge={item.badge ? <span className="tabular-nums">{item.badge}</span> : undefined}
                        >
                          {navLabel(item.label, i18n)}
                        </NavButton>
                      </AnimatedSidebarMenuItem>
                    );
                  })}
                </AnimatedSidebarMenu>
              </AnimatedSidebarGroup>
            ))}
          </AnimatedSidebarContent>
          <AnimatedSidebarFooter>
            <UserMenu onSettings={openSettings} />
          </AnimatedSidebarFooter>
          <AnimatedSidebarRail />
        </AnimatedSidebar>
        <AnimatedSidebarInset>
          <TopBar />
          <div className="flex flex-1 flex-col">
            <ErrorBoundary
              resetKey={pathname}
              fallback={(_e, reset) => (
                <div className="flex flex-col items-start gap-3 p-6">
                  <p className="text-destructive">{t('screen_failed')}</p>
                  <Button variant="outline" onClick={reset}>
                    {t('retry')}
                  </Button>
                </div>
              )}
            >
              <Outlet />
            </ErrorBoundary>
          </div>
        </AnimatedSidebarInset>
        <CommandPalette nav={nav} open={palette.open} onOpenChange={palette.setOpen} />
        <SettingsDialog
          open={settings}
          onOpenChange={setSettings}
          title={t('settings')}
          sections={[
            {
              id: 'general',
              label: t('settings_general'),
              icon: <SlidersHorizontal />,
              content: (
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
                </SettingsGroup>
              ),
            },
            {
              id: 'shortcuts',
              label: t('settings_shortcuts'),
              icon: <Keyboard />,
              content: (
                <SettingsGroup>
                  {(
                    [
                      ['Ctrl K', t('shortcut_palette')],
                      ['[', t('toggle_sidebar')],
                      ['Ctrl ,', t('settings')],
                      ['Ctrl S', t('shortcut_save')],
                    ] as const
                  ).map(([keys, what]) => (
                    <SettingsRow key={keys} label={what}>
                      <Kbd>{keys}</Kbd>
                    </SettingsRow>
                  ))}
                </SettingsGroup>
              ),
            },
            {
              id: 'about',
              label: t('settings_about'),
              icon: <Info />,
              content: <Credits />,
            },
          ]}
        />
      </AnimatedSidebarProvider>
    </CrumbsProvider>
  );
}

/** The sidebar's top row: the site and the fold toggle; folded, only the toggle. */
function SidebarTop({ name, mark }: { name: string; mark: ReactNode }) {
  const { t } = useI18n();
  const { state, isMobile } = useAnimatedSidebar();
  const folded = state === 'collapsed' && !isMobile;
  return (
    <div className="flex h-9 items-center gap-1">
      {folded ? null : (
        <Link
          to="/"
          className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {mark}
          <span className="truncate">{name}</span>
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

/**
 * The page header (D96): the breadcrumb, whose last step is the page's h1, and the page's actions.
 * On a phone it starts with the menu, or the way back when the page is inside another.
 */
function TopBar() {
  const { t } = useI18n();
  const mobile = useIsMobile();
  const crumbs = useCrumbList();
  const setSlot = useActionSlot();
  const last = crumbs.at(-1);
  const parent = crumbs.slice(0, -1).findLast((c) => c.to);
  return (
    <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center gap-2 border-b bg-background px-2 md:gap-3 md:px-6">
      {mobile ? (
        <AnimatedSidebarTrigger
          className={buttonClass('ghost', 'icon-lg', 'shrink-0')}
          aria-label={t('open_menu')}
          title={t('open_menu')}
        >
          <List className="size-5" />
        </AnimatedSidebarTrigger>
      ) : null}
      {mobile && parent ? (
        <Button variant="ghost" size="icon-lg" className="-ms-2 shrink-0" asChild>
          <Link to={parent.to!} aria-label={`${t('back')} : ${parent.label}`}>
            <CaretLeft className="rtl:-scale-x-100" />
          </Link>
        </Button>
      ) : null}
      <div className="flex min-w-0 flex-1 items-center gap-2 text-sm">
        {(mobile ? [] : crumbs.slice(0, -1)).map((c, i) => (
          <Fragment key={`${i}:${c.label}`}>
            {c.to ? (
              <Link
                to={c.to}
                className="max-w-48 shrink-0 truncate text-muted-foreground transition-colors hover:text-foreground"
              >
                {c.label}
              </Link>
            ) : (
              <span className="shrink-0 truncate text-muted-foreground">{c.label}</span>
            )}
            <span aria-hidden className="text-foreground-subtle">
              /
            </span>
          </Fragment>
        ))}
        {last ? (
          <h1 className="min-w-0 truncate font-medium" dir="auto">
            {last.label}
          </h1>
        ) : null}
      </div>
      <div ref={setSlot} className="flex shrink-0 items-center gap-1.5 md:gap-2" />
    </header>
  );
}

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
  return <AnimatedSidebarMenuButton href={href} navigate={() => navigate(to)} className="max-md:h-11" {...rest} />;
}

function UserMenu({ onSettings }: { onSettings(): void }) {
  const { t } = useI18n();
  const { data: me } = useSession();
  const signOut = useSignOut();
  const navigate = useNavigate();
  const sidebar = useAnimatedSidebar();
  if (!me) return null;
  const folded = sidebar.state === 'collapsed' && !sidebar.isMobile;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger>
        <button
          type="button"
          aria-label={folded ? me.name || me.email : undefined}
          className="flex h-10 w-full min-w-0 items-center gap-2 rounded-md px-1.5 text-start text-[13px] outline-none transition-colors duration-100 hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span
            aria-hidden
            className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium uppercase"
          >
            {(me.name || me.email).slice(0, 1)}
          </span>
          {folded ? null : (
            <>
              <span className="grid min-w-0 flex-1 leading-tight">
                <span className="truncate font-medium">{me.name || me.email}</span>
                <span className="truncate text-xs text-foreground-subtle">{roleName(me.role, me.roleLabel, t)}</span>
              </span>
              <CaretUpDown className="ms-auto size-3.5 shrink-0 text-foreground-subtle" />
            </>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="min-w-56">
        <DropdownMenuLabel className="truncate font-normal text-muted-foreground" dir="ltr">
          {me.email}
        </DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => navigate('/account')}>
          <User />
          {t('account')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onSettings}>
          <GearSix />
          {t('settings')}
          <DropdownMenuShortcut>Ctrl ,</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void signOut()}>
          <SignOut />
          {t('sign_out')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The libraries the back office is built with; Rare UI's licence asks for this visible link (D99). */
function Credits() {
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
