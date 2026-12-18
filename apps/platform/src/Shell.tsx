/*
 * The frame around every screen: beUI's animated sidebar (an icon rail when folded, a sheet on
 * small screens), a header with search (Ctrl+K), and the theme and language menu.
 */
import {
  Cube,
  Desktop,
  MagnifyingGlass,
  Moon,
  Plus,
  SidebarSimple,
  SquaresFour,
  Sun,
  Translate,
} from '@phosphor-icons/react';
import { Outlet, useHref, useLocation, useNavigate } from 'react-router';
import { useState, type ReactNode } from 'react';
import { buttonClass, Button } from '@frescokit/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@frescokit/ui/dropdown-menu';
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
  AnimatedSidebarProvider,
  AnimatedSidebarRail,
  AnimatedSidebarTrigger,
} from '@frescokit/ui/motion/animated-sidebar';
import { CommandPalette, type CommandItem } from '@frescokit/ui/motion/command-palette';
import { Kbd, Separator } from '@frescokit/ui/small';
import { useTheme } from '@frescokit/ui/theme/theme';
import { useProjects, useSession } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { UI_LOCALES } from '@/i18n/messages';

/** A sidebar entry: a real link (new tab works) that routes inside the app on a plain click. */
function NavButton({
  to,
  ...rest
}: {
  to: string;
  icon?: ReactNode;
  isActive?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const href = useHref(to);
  const navigate = useNavigate();
  return <AnimatedSidebarMenuButton href={href} navigate={() => navigate(to)} {...rest} />;
}

export function Shell() {
  const { t, locale, setLocale } = useI18n();
  const { mode, setMode } = useTheme();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const session = useSession();
  const projects = useProjects();
  const [palette, setPalette] = useState(false);

  const go = t('palette_go');
  const actions = t('palette_actions');
  const items: CommandItem[] = [
    { id: 'go:clients', label: t('nav_clients'), group: go, icon: SquaresFour, onSelect: () => navigate('/') },
    ...(projects.data ?? [])
      .filter((p) => p.found)
      .map((p) => ({
        id: `project:${p.id}`,
        label: p.name,
        group: go,
        keywords: [p.path],
        icon: Cube,
        onSelect: () => navigate(`/projects/${p.id}`),
      })),
    { id: 'new-client', label: t('nav_new_client'), group: actions, icon: Plus, onSelect: () => navigate('/new') },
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
  ];

  return (
    <AnimatedSidebarProvider>
      <AnimatedSidebar collapsible="icon">
        <AnimatedSidebarHeader>
          <AnimatedSidebarMenu>
            <AnimatedSidebarMenuItem>
              <NavButton
                to="/"
                className="font-semibold text-foreground"
                icon={<span aria-hidden className="size-6 rounded-md bg-primary" />}
              >
                {t('app_name')}
              </NavButton>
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
                  icon={<SquaresFour className="size-4" weight={pathname === '/' ? 'fill' : 'regular'} />}
                >
                  {t('nav_clients')}
                </NavButton>
              </AnimatedSidebarMenuItem>
              <AnimatedSidebarMenuItem>
                <NavButton
                  to="/new"
                  isActive={pathname === '/new'}
                  icon={<Plus className="size-4" weight={pathname === '/new' ? 'bold' : 'regular'} />}
                >
                  {t('nav_new_client')}
                </NavButton>
              </AnimatedSidebarMenuItem>
            </AnimatedSidebarMenu>
          </AnimatedSidebarGroup>
          {projects.data?.some((p) => p.found) ? (
            <AnimatedSidebarGroup>
              <AnimatedSidebarMenu>
                {projects.data
                  .filter((p) => p.found)
                  .map((p) => {
                    const to = `/projects/${p.id}`;
                    const on = pathname.startsWith(to);
                    return (
                      <AnimatedSidebarMenuItem key={p.id}>
                        <NavButton
                          to={to}
                          isActive={on}
                          icon={<Cube className="size-4" weight={on ? 'fill' : 'regular'} />}
                        >
                          {p.name}
                        </NavButton>
                      </AnimatedSidebarMenuItem>
                    );
                  })}
              </AnimatedSidebarMenu>
            </AnimatedSidebarGroup>
          ) : null}
        </AnimatedSidebarContent>
        <AnimatedSidebarFooter className="p-2">
          <p className="truncate px-1.5 text-xs text-muted-foreground" dir="ltr">
            FrescoKit {session.data?.frescokit}
          </p>
        </AnimatedSidebarFooter>
        <AnimatedSidebarRail />
      </AnimatedSidebar>
      <AnimatedSidebarInset>
        <header className="sticky top-0 z-10 flex h-12 shrink-0 items-center gap-2 border-b bg-background/90 px-3 backdrop-blur">
          <AnimatedSidebarTrigger className={buttonClass('ghost', 'icon-sm')}>
            <SidebarSimple className="size-4" />
          </AnimatedSidebarTrigger>
          <Separator orientation="vertical" className="h-4" />
          <div className="ms-auto flex items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              className="gap-2 text-muted-foreground"
              onClick={() => setPalette(true)}
            >
              <MagnifyingGlass />
              <span className="hidden sm:inline">{t('search')}</span>
              <Kbd className="hidden sm:inline-flex">Ctrl K</Kbd>
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger>
                <button
                  type="button"
                  aria-label={`${t('theme')}, ${t('language')}`}
                  className={buttonClass('ghost', 'icon-sm')}
                >
                  <Translate className="size-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-52">
                <DropdownMenuLabel>{t('theme')}</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={mode} onValueChange={(v) => setMode(v as typeof mode)}>
                  <DropdownMenuRadioItem value="light">
                    <Sun />
                    {t('theme_light')}
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="dark">
                    <Moon />
                    {t('theme_dark')}
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="system">
                    <Desktop />
                    {t('theme_system')}
                  </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>{t('language')}</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={locale} onValueChange={(v) => setLocale(v as typeof locale)}>
                  {UI_LOCALES.map((l) => (
                    <DropdownMenuRadioItem key={l.code} value={l.code} lang={l.code}>
                      {l.label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <div className="flex flex-1 flex-col">
          <Outlet />
        </div>
      </AnimatedSidebarInset>
      <CommandPalette
        items={items}
        open={palette}
        onOpenChange={setPalette}
        placeholder={t('palette_placeholder')}
        emptyMessage={t('palette_none')}
        labels={{ dialog: t('palette_title') }}
      />
    </AnimatedSidebarProvider>
  );
}
