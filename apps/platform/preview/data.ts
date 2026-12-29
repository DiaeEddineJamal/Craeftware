/*
 * What the back office asks its API, answered from the project being edited: its real pages, collections and
 * settings, and nothing made up. Nothing leaves this page, whose policy allows no connection at all.
 */
import type { QueryClient } from '@tanstack/react-query';
import { labelText, menuLabel } from '@craeftware/schema';
import type { AdminSchema } from '@/api/schema';
import type { Admin } from '@/app/session';
import type { PreviewState } from './protocol';

const LOCALES = [
  { code: 'fr', label: 'Français', dir: 'ltr' as const },
  { code: 'en', label: 'English', dir: 'ltr' as const },
  { code: 'ar', label: 'العربية', dir: 'rtl' as const },
];

const siteOf = (s: PreviewState) =>
  s.site ?? {
    locales: LOCALES,
    defaultLocale: 'fr',
    // every site has one
    pages: [{ slug: 'home', label: s.words.home, route: '/', blocks: true, sections: 1 }],
    collections: [],
    settings: [],
  };

/** By query key: what each screen reads, as the API would answer it. */
export function answers(s: PreviewState): [readonly unknown[], unknown][] {
  const site = siteOf(s);
  const { menu } = s.look;
  const me: Admin | null =
    s.view === 'sign-in'
      ? null
      : { id: 1, email: '', name: s.words.someone, role: 'superadmin', roleLabel: '', permissions: [] };
  const schema = {
    name: s.look.name,
    siteUrl: null,
    locales: site.locales,
    defaultLocale: site.defaultLocale,
    localizeByDefault: true,
    pages: [],
    collections: site.collections.map((c) => ({ ...c, label: menuLabel(menu, `collection:${c.name}`, c.label) })),
    settings: site.settings.map((x) => ({ ...x, label: menuLabel(menu, `settings:${x.key}`, x.label) })),
    forms: [],
    brand: { name: s.look.name },
    permissions: [],
    builder: { blocks: [], categories: [], layouts: [], templates: [], heroFields: [], seoFields: [] },
  } as unknown as AdminSchema;
  return [
    [['brand'], s.look],
    [['me'], me],
    [['schema'], schema],
    [['stats'], { entries: [], submissions: [], media: { n: 0, size: 0 }, recentSubmissions: [] }],
    [
      ['pages'],
      site.pages.map((p) => ({
        ...p,
        label: labelText(p.label, s.locale, site.defaultLocale),
        // as in a project nobody has written in yet
        state: 'published',
        updatedAt: null,
        updatedBy: null,
        publishedAt: null,
      })),
    ],
    [['custom-pages'], []],
    [
      ['translations', 'page', undefined],
      // a site's own texts come in all its languages
      site.pages.map((p) => ({
        ref: p.slug,
        title: '',
        version: 0,
        languages: Object.fromEntries(
          site.locales.filter((l) => l.code !== site.defaultLocale).map((l) => [l.code, { missing: 0, outdated: 0 }]),
        ),
      })),
    ],
    [['translations', 'custom-page', undefined], []],
  ];
}

export function answer(client: QueryClient, s: PreviewState) {
  for (const [key, value] of answers(s)) client.setQueryData(key, value);
}
