/*
 * The frame around every screen: a sidebar built from the schema and permissions, a header with the
 * breadcrumbs, search (Ctrl+K) and "view the site". Collapses to icons; a sheet on small screens.
 */
import { ArrowSquareOut, CaretUpDown, Desktop, MagnifyingGlass, Moon, SignOut, Sun, User } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { Fragment } from 'react';
import { Link, Outlet, useLocation } from 'react-router';
import { api } from '@/api/client';
import { useSchema } from '@/api/schema';
import { useI18n } from '@/i18n/i18n';
import { UI_LOCALES } from '@/i18n/messages';
import { useTheme } from '@/theme/theme';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/ui/base/breadcrumb';
import { Button } from '@/ui/base/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/ui/base/dropdown-menu';
import { Kbd } from '@/ui/base/kbd';
import { Separator } from '@/ui/base/separator';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
} from '@/ui/base/sidebar';
import { Loader } from '@/ui/loader';
import { useBranding } from './branding';
import { CommandPalette, useCommandPalette } from './CommandPalette';
import { CrumbsProvider, useCrumbList } from './crumbs';
import { ErrorBoundary } from './ErrorBoundary';
import { buildNav, navLabel } from './nav';
import { useSession, useSignOut } from './session';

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
  const { t } = i18n;
  const brand = useBranding();
  const schema = useSchema();
  const { data: me } = useSession();
  const stats = useStats();
  const { pathname } = useLocation();
  const palette = useCommandPalette();

  if (schema.isPending || !me) return <Loader fullscreen />;
  if (!schema.data) return <p className="p-6 text-destructive">{t('error_network')}</p>;
  const unread = stats.data?.submissions.reduce((n, s) => n + s.unread, 0) ?? 0;
  const nav = buildNav(schema.data, me, unread);
  const active = (to: string) => (to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(to + '/'));

  return (
    <CrumbsProvider>
      <SidebarProvider>
        <Sidebar collapsible="icon">
          <SidebarHeader>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton size="lg" asChild>
                  <Link to="/">
                    {brand?.logo ? (
                      <img src={brand.logo} alt="" className="size-8 rounded-md object-contain" />
                    ) : (
                      <span aria-hidden className="size-8 shrink-0 rounded-md bg-primary" />
                    )}
                    <span className="truncate font-semibold">{schema.data.name}</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarHeader>
          <SidebarContent>
            {nav.map((g) => (
              <SidebarGroup key={g.key}>
                {g.label ? <SidebarGroupLabel>{t(g.label)}</SidebarGroupLabel> : null}
                <SidebarMenu>
                  {g.items.map((item) => {
                    const label = navLabel(item.label, i18n);
                    const Icon = item.icon;
                    return (
                      <SidebarMenuItem key={item.to}>
                        <SidebarMenuButton asChild isActive={active(item.to)} tooltip={label}>
                          <Link to={item.to}>
                            <Icon weight={active(item.to) ? 'fill' : 'regular'} />
                            <span>{label}</span>
                          </Link>
                        </SidebarMenuButton>
                        {item.badge ? <SidebarMenuBadge>{item.badge}</SidebarMenuBadge> : null}
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroup>
            ))}
          </SidebarContent>
          <SidebarFooter>
            <UserMenu />
          </SidebarFooter>
          <SidebarRail />
        </Sidebar>
        <SidebarInset>
          <header className="sticky top-0 z-10 flex h-12 shrink-0 items-center gap-2 border-b bg-background/90 px-3 backdrop-blur">
            <SidebarTrigger aria-label={t('toggle_sidebar')} />
            <Separator orientation="vertical" className="h-4" />
            <Crumbs />
            <div className="ms-auto flex items-center gap-1">
              <Button
                variant="outline"
                size="sm"
                className="gap-2 text-muted-foreground"
                onClick={() => palette.setOpen(true)}
              >
                <MagnifyingGlass />
                <span className="hidden sm:inline">{t('search')}</span>
                <Kbd className="hidden sm:inline-flex">Ctrl K</Kbd>
              </Button>
              {schema.data.siteUrl ? (
                <Button variant="ghost" size="sm" asChild>
                  <a href={schema.data.siteUrl} target="_blank" rel="noreferrer">
                    <ArrowSquareOut />
                    <span className="hidden md:inline">{t('view_site')}</span>
                  </a>
                </Button>
              ) : null}
            </div>
          </header>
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
        </SidebarInset>
        <CommandPalette nav={nav} open={palette.open} onOpenChange={palette.setOpen} />
      </SidebarProvider>
    </CrumbsProvider>
  );
}

function Crumbs() {
  const crumbs = useCrumbList();
  if (!crumbs.length) return null;
  return (
    <Breadcrumb className="min-w-0">
      <BreadcrumbList className="flex-nowrap">
        {crumbs.map((c, i) => (
          <Fragment key={i}>
            {i > 0 ? <BreadcrumbSeparator /> : null}
            <BreadcrumbItem className="min-w-0">
              {c.to && i < crumbs.length - 1 ? (
                <BreadcrumbLink asChild>
                  <Link to={c.to}>{c.label}</Link>
                </BreadcrumbLink>
              ) : (
                <BreadcrumbPage className="truncate">{c.label}</BreadcrumbPage>
              )}
            </BreadcrumbItem>
          </Fragment>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  );
}

function UserMenu() {
  const { t, locale, setLocale } = useI18n();
  const { mode, setMode } = useTheme();
  const { data: me } = useSession();
  const signOut = useSignOut();
  if (!me) return null;
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg">
              <span
                aria-hidden
                className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted font-medium uppercase"
              >
                {(me.name || me.email).slice(0, 1)}
              </span>
              <span className="grid min-w-0 flex-1 text-start leading-tight">
                <span className="truncate font-medium">{me.name || me.email}</span>
                <span className="truncate text-xs text-muted-foreground">{me.roleLabel}</span>
              </span>
              <CaretUpDown className="ms-auto" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-(--radix-dropdown-menu-trigger-width) min-w-56">
            <DropdownMenuLabel className="truncate font-normal text-muted-foreground" dir="ltr">
              {me.email}
            </DropdownMenuLabel>
            <DropdownMenuItem asChild>
              <Link to="/account">
                <User />
                {t('account')}
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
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
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => void signOut()}>
              <SignOut />
              {t('sign_out')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
