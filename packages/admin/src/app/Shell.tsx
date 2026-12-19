/*
 * The frame around every screen: beUI's animated sidebar built from the schema and permissions
 * (folds to an icon rail, a focus-managed sheet on small screens), a header with the breadcrumbs,
 * search (Ctrl+K) and "view the site".
 */
import {
  ArrowSquareOut,
  CaretUpDown,
  Desktop,
  MagnifyingGlass,
  Moon,
  SidebarSimple,
  SignOut,
  Sun,
  User,
} from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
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
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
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
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@frescokit/ui/motion/breadcrumb';
import { Kbd, Separator } from '@frescokit/ui/small';
import { useBranding } from './branding';
import { CommandPalette, useCommandPalette } from './CommandPalette';
import { CrumbsProvider, useCrumbList } from './crumbs';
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
      <AnimatedSidebarProvider>
        <AnimatedSidebar collapsible="icon">
          <AnimatedSidebarHeader>
            <AnimatedSidebarMenu>
              <AnimatedSidebarMenuItem>
                <NavButton
                  to="/"
                  className="font-medium text-foreground"
                  icon={
                    brand?.logo ? (
                      <img src={brand.logo} alt="" className="size-6 rounded-md object-contain" />
                    ) : (
                      // no logo yet: the site's initial on its brand colour, not an empty tile (D95)
                      <span
                        aria-hidden
                        className="inline-flex size-6 items-center justify-center rounded-md bg-primary text-xs font-medium text-primary-foreground"
                      >
                        {schema.data.name.slice(0, 1)}
                      </span>
                    )
                  }
                >
                  {schema.data.name}
                </NavButton>
              </AnimatedSidebarMenuItem>
            </AnimatedSidebarMenu>
          </AnimatedSidebarHeader>
          <AnimatedSidebarContent>
            {nav.map((g) => (
              <AnimatedSidebarGroup key={g.key}>
                {g.label ? (
                  <AnimatedSidebarGroupLabel className="h-6 text-xs tracking-normal normal-case">
                    {t(g.label)}
                  </AnimatedSidebarGroupLabel>
                ) : null}
                <AnimatedSidebarMenu>
                  {g.items.map((item) => {
                    const on = active(item.to);
                    const Icon = item.icon;
                    return (
                      <AnimatedSidebarMenuItem key={item.to}>
                        <NavButton
                          to={item.to}
                          isActive={on}
                          icon={<Icon className="size-4" weight={on ? 'fill' : 'regular'} />}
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
          <AnimatedSidebarFooter className="p-2">
            <UserMenu />
          </AnimatedSidebarFooter>
          <AnimatedSidebarRail />
        </AnimatedSidebar>
        <AnimatedSidebarInset>
          <header className="sticky top-0 z-10 flex h-12 shrink-0 items-center gap-2 border-b bg-background/90 px-3 backdrop-blur">
            <AnimatedSidebarTrigger className={buttonClass('ghost', 'icon-sm')}>
              <SidebarSimple className="size-4" />
            </AnimatedSidebarTrigger>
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
        </AnimatedSidebarInset>
        <CommandPalette nav={nav} open={palette.open} onOpenChange={palette.setOpen} />
      </AnimatedSidebarProvider>
    </CrumbsProvider>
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
  return <AnimatedSidebarMenuButton href={href} navigate={() => navigate(to)} {...rest} />;
}

function Crumbs() {
  const crumbs = useCrumbList();
  if (!crumbs.length) return null;
  return (
    <Breadcrumb className="min-w-0">
      <BreadcrumbList className="flex-nowrap gap-x-0" maxItems={Infinity}>
        {crumbs.map((c, i) => (
          <BreadcrumbItem key={`${i}:${c.label}`} className="min-w-0">
            {i > 0 ? <BreadcrumbSeparator /> : null}
            {c.to && i < crumbs.length - 1 ? (
              <BreadcrumbLink className="min-h-7 rounded-md px-2" render={(props) => <Link {...props} to={c.to!} />}>
                {c.label}
              </BreadcrumbLink>
            ) : (
              <BreadcrumbPage className="min-h-7 truncate rounded-md px-2">{c.label}</BreadcrumbPage>
            )}
          </BreadcrumbItem>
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
          className="flex w-full min-w-0 items-center gap-2 rounded-md p-1.5 text-start text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span
            aria-hidden
            className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted font-medium uppercase"
          >
            {(me.name || me.email).slice(0, 1)}
          </span>
          {folded ? null : (
            <>
              <span className="grid min-w-0 flex-1 leading-tight">
                <span className="truncate font-medium">{me.name || me.email}</span>
                <span className="truncate text-xs text-muted-foreground">{roleName(me.role, me.roleLabel, t)}</span>
              </span>
              <CaretUpDown className="ms-auto size-4 shrink-0 text-muted-foreground" />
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
  );
}
