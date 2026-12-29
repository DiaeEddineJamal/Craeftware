/*
 * The frame of every page before sign-in (signing in, a forgotten password, an invitation): the client's
 * logo, the language, the form, and the panel in the client's colour or picture.
 */
import type { CSSProperties, ReactNode } from 'react';
import { contrast, parseColor } from '@craeftware/schema';
import { cn } from '@craeftware/ui/lib/utils';
import { Segmented } from '@craeftware/ui/segmented';
import { BrandMark, useBranding } from '@/app/branding';
import type { Look } from '@/app/look';
import { useI18n } from '@/i18n/i18n';
import { UI_LOCALES } from '@/i18n/messages';

/** The fields here are a step taller than the back office's, and identical to each other. */
export const TALL = 'h-10 rounded-lg';

export function AuthPage({ children }: { children: ReactNode }) {
  const { t, locale, setLocale } = useI18n();
  const brand = useBranding();
  const name = brand?.name ?? t('app_name');
  return (
    <main className="grid min-h-svh grid-cols-[minmax(0,1fr)] bg-background lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section className="flex min-h-svh flex-col px-6 py-5 sm:px-10">
        <header className="flex items-center justify-between gap-4">
          <BrandMark name={name} size="lg" />
          <Segmented
            className="shrink-0 flex-nowrap"
            label={t('language')}
            value={locale}
            onChange={(v) => setLocale(v)}
            options={UI_LOCALES.map((l) => ({ value: l.code, label: l.label, lang: l.code }))}
          />
        </header>

        <div className="flex flex-1 items-center justify-center py-12">
          <div className="w-full max-w-[22.5rem]">{children}</div>
        </div>

        <footer className="text-xs text-foreground-subtle">
          {t('copyright', { year: new Date().getFullYear(), name })}
        </footer>
      </section>

      <BrandPanel name={name} look={brand} />
    </main>
  );
}

// fine film grain, drawn once as an svg: it gives the flat brand colour a printed, material feel
const GRAIN = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 .55 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`;

/** A bar standing in for text in the preview: the shape of the back office, never invented data. */
const Bar = ({ className }: { className?: string }) => (
  <span className={`block h-1.5 rounded-full bg-foreground/12 ${className ?? ''}`} />
);

/**
 * The sign-in page's one bright surface (D102): the client's colour with depth (a tonal shade of that
 * one colour, a soft light, grain and a faint grid), and a glimpse of the back office floating in it,
 * drawn in the shell's own shapes and tokens so it follows the theme.
 */
function BrandPanel({ name, look }: { name: string; look?: Look }) {
  const { t, locale } = useI18n();
  // the client's own words, in the reader's language only: another language's would be out of place
  const title = look?.signIn.title?.[locale] ?? name;
  const text = look?.signIn.text?.[locale] ?? t('sign_in_panel');
  if (look?.signIn.image)
    return (
      // the client's picture, in the same frame; the words sit on a veil dark enough for any photo
      <aside
        aria-hidden
        className="relative m-3 hidden overflow-hidden rounded-2xl bg-primary bg-cover bg-center text-white lg:block"
        style={{ backgroundImage: `url("${look.signIn.image}")` }}
      >
        <div className="absolute inset-x-0 bottom-0 h-3/4 bg-[linear-gradient(to_top,rgb(0_0_0/0.82),rgb(0_0_0/0.55)_45%,transparent)]" />
        <div className="absolute inset-x-0 bottom-0 flex flex-col gap-3 p-12">
          <p className="max-w-md text-4xl font-medium leading-tight tracking-tight text-balance">{title}</p>
          <p className="max-w-sm whitespace-pre-line text-pretty opacity-90">{text}</p>
        </div>
      </aside>
    );
  // the client's own colour: the buttons' is corrected to read on the page, a large surface needs no correction
  const colour = look?.primary ?? 'var(--primary)';
  const own = parseColor(look?.primary ?? '');
  const bright = !!own && contrast(own, [255, 255, 255]) < 3;
  const nav = [t('nav_dashboard'), t('nav_pages'), t('nav_media'), t('nav_submissions')];
  return (
    <aside
      aria-hidden
      className={cn(
        'relative m-3 hidden overflow-hidden rounded-2xl bg-(--panel) lg:block',
        bright ? 'text-black' : 'text-white',
      )}
      style={
        {
          '--panel': colour,
          '--deep': bright ? colour : 'color-mix(in oklab, var(--panel) 62%, black)',
        } as CSSProperties
      }
    >
      {/* depth: the same colour, lighter at the top and deeper at the bottom; a bright one stays bright */}
      <div className="absolute inset-0 bg-[linear-gradient(180deg,color-mix(in_oklab,var(--panel)_86%,white)_0%,var(--panel)_45%,var(--deep)_100%)]" />
      <div className="absolute -end-1/4 -top-1/3 size-[80%] rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,white_28%,transparent),transparent)]" />
      <div
        className="absolute inset-0 opacity-[0.09] [mask-image:linear-gradient(180deg,black,transparent_75%)]"
        style={{
          backgroundImage:
            'linear-gradient(to right, currentColor 1px, transparent 1px), linear-gradient(to bottom, currentColor 1px, transparent 1px)',
          backgroundSize: '56px 56px',
        }}
      />
      <div className="absolute inset-0 opacity-[0.22] mix-blend-overlay" style={{ backgroundImage: GRAIN }} />

      {/* the back office, glimpsed: a window running off the panel's edge */}
      <div className="absolute start-14 top-16 w-[760px] [perspective:1600px]">
        <div className="origin-top-left rotate-x-[8deg] -rotate-y-[10deg] overflow-hidden rounded-xl bg-background text-foreground shadow-[0_1px_0_0_color-mix(in_oklab,white_25%,transparent)_inset,0_30px_80px_-20px_rgb(0_0_0/0.55),0_0_0_1px_rgb(0_0_0/0.25)] rtl:origin-top-right rtl:rotate-y-[10deg]">
          <div className="flex h-8 items-center gap-1.5 border-b px-3">
            {[0, 1, 2].map((i) => (
              <span key={i} className="size-2.5 rounded-full bg-foreground/15" />
            ))}
          </div>
          <div className="flex h-[400px]">
            <div className="flex w-44 shrink-0 flex-col gap-1 border-e bg-background-subtle p-3 text-xs">
              <span className="mb-3 flex items-center gap-2 font-medium">
                <BrandMark name={name} size="sm" />
                <span className="truncate">{name}</span>
              </span>
              {nav.map((label, i) => (
                <span
                  key={label}
                  className={`truncate rounded-md px-2 py-1.5 ${i === 0 ? 'bg-accent text-foreground' : 'text-muted-foreground'}`}
                >
                  {label}
                </span>
              ))}
            </div>
            <div className="flex flex-1 flex-col gap-4 p-5">
              <Bar className="w-28" />
              <div className="grid grid-cols-4 divide-x overflow-hidden rounded-lg border rtl:divide-x-reverse">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="flex flex-col gap-2.5 p-3">
                    <Bar className="w-14" />
                    <span className={`block h-3.5 rounded bg-foreground/25 ${['w-6', 'w-8', 'w-5', 'w-9'][i]}`} />
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-4">
                {[0, 1].map((col) => (
                  <div key={col} className="divide-y overflow-hidden rounded-lg border">
                    {[0, 1, 2, 3].map((row) => (
                      <div key={row} className="flex items-center gap-2.5 px-3 py-2.5">
                        <span
                          className={`size-1.5 rounded-full ${col === 0 && row === 0 ? 'bg-primary' : 'bg-transparent'}`}
                        />
                        <span className="flex flex-1 flex-col gap-1.5">
                          <Bar className={['w-24', 'w-20', 'w-28', 'w-16'][row]} />
                          <Bar className="w-12 opacity-60" />
                        </span>
                        <Bar className="w-8 opacity-60" />
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* the window sinks into the deep colour, so the words below always sit on calm space */}
      <div className="absolute inset-x-0 bottom-0 h-[55%] bg-[linear-gradient(to_top,var(--deep)_40%,transparent)]" />
      {/* the words sit on the deep part of the colour */}
      <div className="absolute inset-x-0 bottom-0 flex flex-col gap-3 p-12">
        <span className="text-sm opacity-75">{t('app_name')}</span>
        <p className="max-w-md text-4xl font-medium leading-tight tracking-tight text-balance">{title}</p>
        <p className="max-w-sm text-pretty whitespace-pre-line opacity-80">{text}</p>
      </div>
    </aside>
  );
}
