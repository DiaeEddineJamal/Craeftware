/*
 * Everything around the screens, apart from the screens themselves: the platform's Brand tab draws a few of
 * them with it (apps/platform/preview) and doesn't load the editors.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { Direction } from 'radix-ui';
import { SoundProvider } from '@craeftware/ui/lib/sound';
import { I18nProvider, useI18n } from '@/i18n/i18n';
import { KitLocale } from '@craeftware/ui/kit';
import { ThemeProvider } from '@craeftware/ui/theme/theme';
import { Toaster } from '@craeftware/ui/toast';
import { TooltipProvider } from '@craeftware/ui/tooltip';
import { pageLook, type Look } from './look';

export const newQueryClient = () =>
  new QueryClient({
    defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 30_000 } },
  });

/**
 * Everything around the screens: data, language, theme, direction, tooltips, toasts. `look`: the identity,
 * from the page by default; the platform's preview of the back office gives the one being edited.
 */
export function Providers({
  client,
  look = pageLook(),
  children,
}: {
  client: QueryClient;
  look?: Look;
  children: React.ReactNode;
}) {
  return (
    <QueryClientProvider client={client}>
      <I18nProvider menu={look?.menu}>
        <ThemeProvider storageKey="fk-admin-theme" accent={look?.primary} defaultMode={look?.theme}>
          <RadixDirection>
            {/* BRIEF §4.3: the first tooltip waits, the next ones open at once; no sounds in a back office */}
            <MotionConfig reducedMotion="user">
              <SoundProvider enabled={false}>
                <Kit>
                  <TooltipProvider delay={500} skipDelay={400}>
                    {children}
                    <Toaster />
                  </TooltipProvider>
                </Kit>
              </SoundProvider>
            </MotionConfig>
          </RadixDirection>
        </ThemeProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}

/** beUI's and our loader's built-in texts, in the interface language and direction. */
function Kit({ children }: { children: React.ReactNode }) {
  const { locale, dir } = useI18n();
  return (
    <KitLocale locale={locale} dir={dir}>
      {children}
    </KitLocale>
  );
}

/** Radix components (tabs, menus, sliders) follow the interface direction, for layout and arrow keys. */
function RadixDirection({ children }: { children: React.ReactNode }) {
  const { dir } = useI18n();
  return <Direction.Provider dir={dir}>{children}</Direction.Provider>;
}
