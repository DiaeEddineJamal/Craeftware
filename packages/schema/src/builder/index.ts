/*
 * The page-builder core (lifted from Legacy's custom-pages.ts).
 *
 * The mechanics are generic: sections, layouts, zones on existing pages, placements, routes,
 * the form block. What Legacy hard-coded from its design (block library, colours, hero styles,
 * text styles, templates, reserved routes) is now site config with neutral defaults: a site
 * passes `builder` to defineSite, and gets a Builder bound to it.
 */
import { f, type Field, type Label, type VideoValue } from '../fields.js';
import { createTranslate } from '../messages.js';
import { plainText } from '../text.js';
import { clone, slugify, uid } from '../util.js';
import {
  buttonList,
  ALIGN_OPTIONS,
  HEIGHT_OPTIONS,
  OVERLAY_HELP,
  OVERLAY_OPTIONS,
  PARTS,
  SECTION_BLOCKS,
} from './blocks.js';
import {
  ALL_BLOCKS,
  DEFAULT_BLOCKS,
  DEFAULT_CATEGORIES,
  DEFAULT_HERO_STYLES,
  DEFAULT_LAYOUTS,
  DEFAULT_SECTION_BACKGROUNDS,
  DEFAULT_SECTION_SPACING,
  DEFAULT_TEXT_STYLE,
  ENGINE_RESERVED_SEGMENTS,
} from './defaults.js';
import { DEFAULT_TEMPLATES } from './templates.js';
import type {
  BlockDef,
  ColorOption,
  CPBlock,
  CPDoc,
  CPHero,
  CPPlacement,
  CPSection,
  CPSeo,
  LayoutDef,
  Option,
  TextStyle,
  TextStyleConfig,
} from './types.js';

export * from './types.js';
export * from './forms.js';
export * from './defaults.js';
export { SECTION_BLOCKS, SECTION_CATEGORIES } from './blocks.js';
export { DEFAULT_TEMPLATES } from './templates.js';

export type TemplateDef = {
  key: string;
  label: Option['label'];
  description?: Option['label'];
  /** `locale`: the language of the page being made, for its sample text. */
  build: (title: string, builder: Builder, locale?: string) => CPDoc;
};

export type BuilderConfig = {
  /**
   * What the site's front end draws among the ready-made parts. `basic` (default): the simple blocks
   * and a header with an image, as sites made before the others draw them. `full`: every block of
   * BLOCKS.md, the pages made of them, and the header's video, alignment, height and veil. Set it once
   * the site draws them all: what it doesn't draw, visitors silently don't see.
   */
  library?: 'basic' | 'full';
  /**
   * Replaces the block library. Spread DEFAULT_BLOCKS (or ALL_BLOCKS) to keep the ready-made ones; a
   * block of yours with the type of one of them takes its place.
   */
  blocks?: BlockDef[];
  categories?: Option[];
  layouts?: LayoutDef[];
  sectionBackgrounds?: ColorOption[];
  sectionSpacing?: Option[];
  heroStyles?: Option[];
  textStyle?: Partial<TextStyleConfig>;
  templates?: TemplateDef[];
  /** First URL segments a custom page cannot use, on top of the engine's and the site's own routes. */
  reservedSegments?: string[];
  /**
   * Where the site shows an unsaved custom page from the back office: `<previewRoute>?t=<token>`
   * (docs/preview-protocol.md). Default `/preview`. Its first segment is reserved.
   */
  previewRoute?: string;
};

export type Builder = ReturnType<typeof createBuilder>;

const MAX_ROUTE_DEPTH = 4;
const MAX_ROUTE_LENGTH = 120;
const ZONE_RE = /^after:[A-Za-z0-9_-]{1,40}$/;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

const t = createTranslate({
  route_required: {
    fr: 'Choisissez une adresse pour la page.',
    en: 'Choose an address for the page.',
    ar: 'يرجى اختيار عنوان للصفحة.',
  },
  route_too_deep: {
    fr: 'L’adresse peut avoir {max} niveaux au maximum.',
    en: 'The address can have at most {max} levels.',
    ar: 'يمكن أن يحتوي العنوان على {max} مستويات كحد أقصى.',
  },
  route_too_long: {
    fr: 'L’adresse est trop longue ({max} caractères au maximum).',
    en: 'The address is too long ({max} characters at most).',
    ar: 'العنوان طويل جدا ({max} حرفا كحد أقصى).',
  },
  route_reserved: {
    fr: 'L’adresse /{segment} est déjà utilisée par le site. Choisissez-en une autre.',
    en: 'The address /{segment} is already used by the site. Choose another one.',
    ar: 'العنوان /{segment} مستخدم بالفعل في الموقع. يرجى اختيار عنوان آخر.',
  },
});

/** A setting of the page header nobody chose: the site's own design. */
const AS_DESIGNED: Option = { value: '', label: { en: 'As designed', fr: 'Selon le site', ar: 'حسب تصميم الموقع' } };

const HERO_VIDEO_LABEL: Label = { en: 'Hero video', fr: 'Vidéo de l’en-tête', ar: 'فيديو الرأس' };
/** The header's fields only a site with the full library draws. */
const FULL_HERO: ReadonlySet<string> = new Set(['video', 'align', 'height', 'overlay']);

/** Every hero (page header) field of a custom page; `builder.heroFields` are those the site offers. */
export const HERO_FIELDS: Field[] = [
  f.text('eyebrow', { en: 'Eyebrow', fr: 'Surtitre', ar: 'العنوان التمهيدي' }, { half: true, part: PARTS.content }),
  f.bool('crumbs', { en: 'Breadcrumb', fr: 'Fil d’Ariane', ar: 'مسار التنقل' }, { half: true, part: PARTS.content }),
  f.textarea('title', { en: 'Page title', fr: 'Titre de la page', ar: 'عنوان الصفحة' }, { part: PARTS.content }),
  f.textarea('lead', { en: 'Introduction', fr: 'Introduction', ar: 'مقدمة' }, { part: PARTS.content }),
  buttonList(PARTS.content),
  f.image('image', { en: 'Hero image', fr: 'Image de l’en-tête', ar: 'صورة الرأس' }, { part: PARTS.media }),
  f.video('video', HERO_VIDEO_LABEL, {
    part: PARTS.media,
    help: {
      en: 'Shown in place of the image, which stays as its still picture.',
      fr: 'Affichée à la place de l’image, qui reste son image fixe.',
      ar: 'يظهر مكان الصورة، التي تبقى صورته الثابتة.',
    },
  }),
  f.select('align', { en: 'Alignment', fr: 'Alignement', ar: 'المحاذاة' }, [AS_DESIGNED, ...ALIGN_OPTIONS], {
    half: true,
    part: PARTS.look,
  }),
  f.select('height', { en: 'Height', fr: 'Hauteur', ar: 'الارتفاع' }, [AS_DESIGNED, ...HEIGHT_OPTIONS], {
    half: true,
    part: PARTS.look,
  }),
  f.select('overlay', { en: 'Dark veil', fr: 'Voile sombre', ar: 'طبقة داكنة' }, [AS_DESIGNED, ...OVERLAY_OPTIONS], {
    part: PARTS.look,
    help: OVERLAY_HELP,
  }),
];

export const SEO_FIELDS: Field[] = [
  f.text('title', {
    en: 'Title in search results and the tab',
    fr: 'Titre dans Google et l’onglet',
    ar: 'العنوان في Google وعلامة التبويب',
  }),
  f.textarea('description', {
    en: 'Description in search results',
    fr: 'Description dans Google',
    ar: 'الوصف في Google',
  }),
  f.image('image', {
    en: 'Sharing image (social networks)',
    fr: 'Image de partage (réseaux sociaux)',
    ar: 'صورة المشاركة (الشبكات الاجتماعية)',
  }),
  f.bool('noindex', {
    en: 'Hide this page from search engines',
    fr: 'Ne pas afficher cette page dans Google',
    ar: 'عدم إظهار هذه الصفحة في Google',
  }),
];

export const EMPTY_SEO: CPSeo = { title: '', description: '', image: { src: '', alt: '' }, noindex: false };

export function createBuilder(config: BuilderConfig = {}, opts: { reservedSegments?: string[] } = {}) {
  const full = config.library === 'full';
  const blocks = libraryOf(config.blocks ?? (full ? ALL_BLOCKS : DEFAULT_BLOCKS));
  // a site with categories of its own keeps them; the default blocks it uses bring theirs
  const own = config.categories ?? DEFAULT_CATEGORIES;
  const categories = [
    ...own,
    ...DEFAULT_CATEGORIES.filter(
      (c) =>
        !own.some((x) => x.value === c.value) && blocks.some((x) => x.category === c.value && ALL_BLOCKS.includes(x)),
    ),
  ];
  const layouts = config.layouts ?? DEFAULT_LAYOUTS;
  const sectionBackgrounds = config.sectionBackgrounds ?? DEFAULT_SECTION_BACKGROUNDS;
  const sectionSpacing = config.sectionSpacing ?? DEFAULT_SECTION_SPACING;
  const heroStyles = config.heroStyles ?? DEFAULT_HERO_STYLES;
  const textStyle: TextStyleConfig = { ...DEFAULT_TEXT_STYLE, ...config.textStyle };
  const previewRoute = '/' + (config.previewRoute ?? '/preview').replace(/^\/+|\/+$/g, '');
  const reservedSegments = Array.from(
    new Set([
      ...ENGINE_RESERVED_SEGMENTS,
      previewRoute.split('/')[1]!,
      ...(config.reservedSegments ?? []),
      ...(opts.reservedSegments ?? []),
    ]),
  );

  // ---- checks: a broken builder config fails at start-up, like the rest of the site definition
  const problems: string[] = [];
  if (config.library && config.library !== 'basic' && !full) problems.push(`library: 'basic' or 'full'`);
  const seenBlocks = new Set<string>();
  for (const b of blocks) {
    if (seenBlocks.has(b.type)) problems.push(`block "${b.type}" is defined twice`);
    seenBlocks.add(b.type);
    if (!categories.some((c) => c.value === b.category))
      problems.push(`block "${b.type}": unknown category "${b.category}"`);
  }
  if (!layouts.length) problems.push('at least one layout is required');
  for (const l of layouts)
    if (!l.cols.length || l.cols.reduce((a, c) => a + c, 0) !== 12)
      problems.push(`layout "${l.key}": columns must add up to 12`);
  if (!sectionBackgrounds.length) problems.push('at least one section background is required');
  if (!sectionSpacing.length) problems.push('at least one section spacing is required');
  if (!heroStyles.length) problems.push('at least one hero style is required');
  if (problems.length) throw new Error(problems.join('; '));

  const values = (list: readonly Option[]) => list.map((o) => o.value);
  const pick = <T extends string>(v: any, allowed: readonly T[], def: T): T => (allowed.includes(v) ? v : def);
  const str = (v: any, max = 20000) =>
    typeof v === 'string' ? v.slice(0, max) : v == null ? '' : String(v).slice(0, max);
  const imgVal = (v: any) => ({
    src: str(v?.src, 500),
    alt: str(v?.alt, 300),
    ...(v?.position ? { position: str(v.position, 20) } : {}),
  });
  const videoVal = (v: any): VideoValue => ({
    src: str(v.src, 500),
    ...(v.poster ? { poster: str(v.poster, 500) } : {}),
    ...(v.alt ? { alt: str(v.alt, 300) } : {}),
    ...(v.playback === 'auto' || v.playback === 'click' ? { playback: v.playback } : {}),
    ...(typeof v.loop === 'boolean' ? { loop: v.loop } : {}),
  });
  /** A value the editor chose among the known ones, else nothing. */
  const chosen = (key: string, v: any, options: readonly Option[]) =>
    options.some((o) => o.value === v) ? { [key]: v } : {};

  const defaultBg = sectionBackgrounds[0]!.value;
  const defaultSpace = sectionSpacing.find((s) => s.value === 'md')?.value ?? sectionSpacing[0]!.value;
  const defaultHero = heroStyles[0]!.value;

  const getLayout = (key: string): LayoutDef => layouts.find((l) => l.key === key) ?? layouts[0]!;
  const offered = (type: string) => blocks.find((b) => b.type === type);
  /** A ready-made block the site doesn't offer is still known: kept, checked, and warned about. */
  const getBlockDef = (type: string) => offered(type) ?? SECTION_BLOCKS.find((b) => b.type === type);
  /** What a page holds that the site is not known to draw: the names of the parts, each once. */
  function undrawn(sections: readonly CPSection[], hero?: CPHero): Label[] {
    const types = new Set(
      sections
        .filter((s) => !s.hidden)
        .flatMap((s) => s.columns.flat())
        .filter((x) => !x.hidden && !offered(x.type))
        .map((x) => x.type),
    );
    return [
      ...(!full && hero && hero.style !== 'none' && hero.video?.src ? [HERO_VIDEO_LABEL] : []),
      ...[...types].map((type) => getBlockDef(type)?.label ?? type),
    ];
  }

  function newSection(layout = layouts[0]!.key, cols: CPBlock[][] = []): CPSection {
    const n = getLayout(layout).cols.length;
    return {
      id: uid('s'),
      layout: getLayout(layout).key,
      bg: defaultBg,
      space: defaultSpace,
      width: 'wide',
      valign: 'top',
      columns: Array.from({ length: n }, (_, i) => cols[i] ?? []),
    };
  }

  /** Change a section's layout; blocks of columns that no longer exist move to the last column. */
  function withLayout(s: CPSection, layout: string): CPSection {
    const key = getLayout(layout).key;
    const n = getLayout(key).cols.length;
    const cols = s.columns.slice(0, n).map((c) => c.slice());
    while (cols.length < n) cols.push([]);
    s.columns.slice(n).forEach((extra) => cols[n - 1]!.push(...extra));
    return { ...s, layout: key, columns: cols };
  }

  function newBlock(type: string, data: Record<string, any> = {}): CPBlock {
    return { id: uid('b'), type, data: { ...clone(getBlockDef(type)?.defaults ?? {}), ...data } };
  }

  /** Sections of a page (or added to an existing page), keeping only known values. */
  function cleanSections(list: any): CPSection[] {
    return (Array.isArray(list) ? list : []).slice(0, 80).map((x: any) => {
      const layout = getLayout(x?.layout).key;
      const n = getLayout(layout).cols.length;
      const cols: CPBlock[][] = Array.from({ length: n }, (_, i) =>
        Array.isArray(x?.columns?.[i]) ? x.columns[i] : [],
      );
      (Array.isArray(x?.columns) ? x.columns.slice(n) : []).forEach(
        (extra: any) => Array.isArray(extra) && cols[n - 1]!.push(...extra),
      );
      return {
        id: str(x?.id, 40) || uid('s'),
        layout,
        bg: pick(x?.bg, values(sectionBackgrounds), defaultBg),
        space: pick(x?.space, values(sectionSpacing), defaultSpace),
        width: pick(x?.width, ['wide', 'narrow'] as const, 'wide'),
        valign: pick(x?.valign, ['top', 'center'] as const, 'top'),
        ...(x?.anchor ? { anchor: slugify(str(x.anchor, 60)) } : {}),
        ...(x?.hidden ? { hidden: true } : {}),
        ...(zonePlace(x?.place) ? { place: x.place as string } : {}),
        columns: cols.map((c) =>
          c
            .filter((b: any) => b && getBlockDef(b.type))
            .slice(0, 60)
            .map((b: any) => ({
              id: str(b.id, 40) || uid('b'),
              type: b.type,
              data: b.data && typeof b.data === 'object' && !Array.isArray(b.data) ? b.data : {},
              ...(b.hidden ? { hidden: true } : {}),
            })),
        ),
      };
    });
  }

  function cleanDoc(doc: any): CPDoc {
    const h = doc?.hero ?? {};
    const hero: CPHero = {
      style: pick(h.style, values(heroStyles), defaultHero),
      eyebrow: str(h.eyebrow, 200),
      title: str(h.title, 400),
      lead: str(h.lead, 1200),
      image: imgVal(h.image),
      ...(h.video?.src || h.video?.poster ? { video: videoVal(h.video) } : {}),
      crumbs: h.crumbs !== false,
      buttons: (Array.isArray(h.buttons) ? h.buttons : [])
        .slice(0, 3)
        .map((b: any) => ({ label: str(b?.label, 120), href: str(b?.href, 500) })),
      ...chosen('align', h.align, ALIGN_OPTIONS),
      ...chosen('height', h.height, HEIGHT_OPTIONS),
      ...chosen('overlay', h.overlay, OVERLAY_OPTIONS),
    };
    const s = doc?.seo ?? {};
    const seo: CPSeo = {
      title: str(s.title, 200),
      description: str(s.description, 400),
      image: imgVal(s.image),
      noindex: !!s.noindex,
    };
    return { hero, sections: cleanSections(doc?.sections), seo };
  }

  function emptyDoc(title = ''): CPDoc {
    return {
      hero: {
        style: defaultHero,
        eyebrow: '',
        title,
        lead: '',
        image: { src: '', alt: '' },
        crumbs: true,
        buttons: [],
      },
      sections: [],
      seo: { ...EMPTY_SEO, image: { src: '', alt: '' } },
    };
  }

  /** Plain text of a page, for the site search. */
  function docText(doc: CPDoc): string {
    const out: string[] = [doc.hero?.title, doc.hero?.lead].filter(Boolean) as string[];
    for (const s of doc.sections ?? []) {
      if (s.hidden) continue;
      for (const c of s.columns)
        for (const b of c) {
          const def = getBlockDef(b.type);
          if (def && !b.hidden) out.push(plainText(def.fields, b.data));
        }
    }
    return out.join(' ').replace(/\s+/g, ' ').trim();
  }

  /**
   * CSS of a block's text style: `style` goes on the element, `cls` adds hooks so inner elements
   * follow it. `vars`: use the site's colour variables (off in the back office, which has its own).
   */
  function textStyleCss(st: any, { vars = true } = {}): { style: Record<string, string>; cls: string } {
    const s: TextStyle = st && typeof st === 'object' ? st : {};
    const style: Record<string, string> = {};
    const cls: string[] = [];
    const font = textStyle.fonts.find((x) => x.value === s.font && x.css);
    if (font) {
      style.fontFamily = font.css;
      cls.push('ts-f');
    }
    if (textStyle.weights.some((x) => x.value && x.value === s.weight)) {
      style.fontWeight = s.weight as string;
      cls.push('ts-w');
    }
    const c = textStyle.colors.find((x) => x.value && x.value === s.color);
    if (c) {
      style.color = vars ? `var(--${c.value}, ${c.hex})` : c.hex;
      cls.push('ts-c');
    } else if (s.color === 'custom' && HEX_COLOR.test(s.custom ?? '')) {
      style.color = s.custom as string;
      cls.push('ts-c');
    }
    if (textStyle.aligns.some((x) => x.value && x.value === s.align)) style.textAlign = s.align as string;
    if (s.italic) style.fontStyle = 'italic';
    if (s.upper) {
      style.textTransform = 'uppercase';
      style.letterSpacing = '.02em';
    }
    return { style, cls: cls.join(' ') };
  }

  /** '/Notre Programme//2027 ' → '/notre-programme/2027' ('' when empty). Arabic segments are kept. */
  function normalizeRoute(input: string): string {
    const segs = String(input ?? '')
      .split('/')
      .map((s) => slugify(s, 60))
      .filter(Boolean);
    return segs.length ? '/' + segs.join('/') : '';
  }

  /** Why a route cannot be used, in `locale` (null when it can). */
  function routeProblem(route: string, locale = 'en'): string | null {
    if (!route || route === '/') return t('route_required', locale);
    const segs = route.split('/').filter(Boolean);
    if (segs.length > MAX_ROUTE_DEPTH) return t('route_too_deep', locale, { max: MAX_ROUTE_DEPTH });
    if (route.length > MAX_ROUTE_LENGTH) return t('route_too_long', locale, { max: MAX_ROUTE_LENGTH });
    if (reservedSegments.includes(segs[0]!)) return t('route_reserved', locale, { segment: segs[0]! });
    return null;
  }

  const builder = {
    blocks,
    categories,
    layouts,
    sectionBackgrounds,
    sectionSpacing,
    heroStyles,
    textStyle,
    reservedSegments,
    previewRoute,
    heroFields: full ? HERO_FIELDS : HERO_FIELDS.filter((x) => !FULL_HERO.has(x.name)),
    seoFields: SEO_FIELDS,
    getLayout,
    getBlockDef,
    undrawn,
    newSection,
    withLayout,
    newBlock,
    cleanSections,
    cleanDoc,
    cleanPlacements,
    emptyDoc,
    docText,
    textStyleCss,
    normalizeRoute,
    routeProblem,
    findVisibleBlock,
    sectionZone,
    zonePlace,
    templates: [] as TemplateDef[],
  };
  // a ready-made page is offered only where all its blocks exist
  const fits = (tpl: TemplateDef) => {
    const doc = tpl.build('', builder);
    return (
      heroStyles.some((h) => h.value === doc.hero.style) &&
      doc.sections.every((s) => s.columns.every((c) => c.every((x) => offered(x.type))))
    );
  };
  builder.templates = config.templates ?? DEFAULT_TEMPLATES.filter(fits);
  const seenTemplates = new Set<string>();
  for (const tpl of builder.templates) {
    if (seenTemplates.has(tpl.key)) throw new Error(`template "${tpl.key}" is defined twice`);
    seenTemplates.add(tpl.key);
  }
  return builder;
}

/** Default blocks a site replaced with one of its own of the same type are left out. */
function libraryOf(list: BlockDef[]): BlockDef[] {
  const defaults = new Set<BlockDef>(ALL_BLOCKS);
  const own = new Set(list.filter((x) => !defaults.has(x)).map((x) => x.type));
  return list.filter((x) => !defaults.has(x) || !own.has(x.type));
}

export function cleanPlacements(list: any): CPPlacement[] {
  const str = (v: any, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
  return (Array.isArray(list) ? list : []).slice(0, 20).flatMap((p: any): CPPlacement[] => {
    const id = str(p?.id, 40) || uid('p');
    const position = p?.position === 'start' ? 'start' : 'end';
    if (p?.kind === 'header')
      return [
        {
          id,
          kind: 'header',
          group: str(p.group, 300),
          groupLabel: str(p.groupLabel, 120),
          label: str(p.label, 120),
          small: str(p.small, 200),
          position,
        },
      ];
    if (p?.kind === 'footer')
      return [{ id, kind: 'footer', column: str(p.column, 120), label: str(p.label, 120), position }];
    if (p?.kind === 'page') {
      const route = str(p.route, 300).split('?')[0]!;
      return route ? [{ id, kind: 'page', route, label: str(p.label, 120), text: str(p.text, 300) }] : [];
    }
    return [];
  });
}

/** A block shown on the site (neither it nor its section is hidden), by id. */
export function findVisibleBlock(sections: CPSection[], id: string): CPBlock | null {
  for (const s of sections) {
    if (s.hidden) continue;
    for (const c of s.columns) for (const b of c) if (b.id === id && !b.hidden) return b;
  }
  return null;
}

/** Where a section added to an existing page goes: 'top', 'after:<key>' or 'bottom'. */
export const sectionZone = (s: Pick<CPSection, 'place'>): string =>
  s.place === 'top' || (typeof s.place === 'string' && ZONE_RE.test(s.place)) ? s.place : 'bottom';

/** The `place` that puts a section in a spot ('bottom' is the default, so no value). */
export const zonePlace = (zone: unknown): string | undefined =>
  zone === 'top' || (typeof zone === 'string' && ZONE_RE.test(zone)) ? zone : undefined;
