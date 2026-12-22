/*
 * The client's identity in the back office and its e-mails (PLAN-sinopis-back-office, answer 3).
 *
 * It comes from two places, merged field by field:
 *   - `brand` in the site definition (custom/site), TypeScript the client may have edited;
 *   - `custom/brand.json`, plain data that a tool (Sinopis's Brand screen) rewrites safely. It wins.
 *
 * Only our team sets it, in the project's files; it reaches the client at the next deployment. The
 * engine has no route that writes it: the client's own back office cannot change it.
 *
 * Everything here is pure (no files): the engine, the CLI and the platform's screen share it.
 */
import { accentsFor, parseColor, type ThemeAccent } from './colors.js';
import type { Label } from './fields.js';
import { createTranslate, ENGINE_LOCALES, type Catalogue } from './messages.js';

export type UiLocale = (typeof ENGINE_LOCALES)[number];
/** A text per language of the back office (fr, en, ar), whatever the site's own languages are. */
export type UiText = Partial<Record<UiLocale, string>>;

export type BrandTheme = 'light' | 'dark' | 'system';

/**
 * One entry of the back office's menu, named by its key (`backOfficeMenu` lists them). The list's order
 * is the order inside each group; entries it leaves out follow, in their usual order.
 *
 * `hidden` tidies the menu and NOTHING MORE. It is never a permission: the screen keeps working at its
 * address, and in the search, for whoever has the right to it. To take a right away, use a role.
 */
export type BrandMenuEntry = { key: string; label?: UiText; hidden?: boolean };

/** The client's brand, from the designer: the back office and the e-mails take on this look. */
export type Brand = {
  name: string;
  /** A file of the project, `/assets/logo.svg` (custom/assets). */
  logo?: string;
  /** The logo for the dark theme. Default: `logo`. */
  logoDark?: string;
  favicon?: string;
  /** CSS colours by token name: `primary`, `accent`, `ink`… Only `primary` changes the back office. */
  colors?: Record<string, string>;
  /** A font of BRAND_FONTS by its key, or a WOFF2 file of the project (`/assets/brand.woff2`). */
  font?: string;
  /** Corner radius in pixels, 0 to 20. Default 10. */
  radius?: number;
  /** The theme of someone who has not chosen one. Default: the system's. */
  theme?: BrandTheme;
  /** The sign-in page's panel: a title and a text per language, a picture. */
  signIn?: { title?: UiText; text?: UiText; image?: string };
  menu?: BrandMenuEntry[];
  /** E-mails: who they come from, a PNG or JPEG logo (mail apps don't show SVG), a last line. */
  email?: { senderName?: string; logo?: string; footer?: UiText };
};

/** custom/brand.json: any part of a Brand. `null` means "none", over what the site definition says. */
export type BrandFile = {
  [K in keyof Brand]?: Brand[K] | null;
} & {
  colors?: Record<string, string | null> | null;
  signIn?: { [K in keyof NonNullable<Brand['signIn']>]?: NonNullable<Brand['signIn']>[K] | null } | null;
  email?: { [K in keyof NonNullable<Brand['email']>]?: NonNullable<Brand['email']>[K] | null } | null;
};

// ---- fonts

export type BrandFont = {
  key: string;
  name: string;
  /** The CSS families, Latin first, then the one that has the Arabic letters. */
  family: string;
  /** The font its Arabic letters come from, when it has none of its own. */
  arabic?: string;
  kind: 'sans' | 'serif';
  licence: 'OFL-1.1';
  /** The npm packages the files come from. They are built into the back office, never loaded from elsewhere. */
  packages: readonly string[];
};

const PLEX = "'IBM Plex Sans Arabic'";
/** The fonts the back office carries: each covers Latin and Arabic, under the SIL Open Font License. */
export const BRAND_FONTS: readonly BrandFont[] = [
  {
    key: 'geist',
    name: 'Geist',
    family: `'Geist Variable', ${PLEX}`,
    arabic: 'IBM Plex Sans Arabic',
    kind: 'sans',
    licence: 'OFL-1.1',
    packages: ['@fontsource-variable/geist', '@fontsource/ibm-plex-sans-arabic'],
  },
  {
    key: 'inter',
    name: 'Inter',
    family: `'Inter Variable', ${PLEX}`,
    arabic: 'IBM Plex Sans Arabic',
    kind: 'sans',
    licence: 'OFL-1.1',
    packages: ['@fontsource-variable/inter', '@fontsource/ibm-plex-sans-arabic'],
  },
  {
    key: 'ibm-plex-sans-arabic',
    name: 'IBM Plex Sans Arabic',
    family: PLEX,
    kind: 'sans',
    licence: 'OFL-1.1',
    packages: ['@fontsource/ibm-plex-sans-arabic'],
  },
  {
    key: 'cairo',
    name: 'Cairo',
    family: "'Cairo Variable'",
    kind: 'sans',
    licence: 'OFL-1.1',
    packages: ['@fontsource-variable/cairo'],
  },
  {
    key: 'readex-pro',
    name: 'Readex Pro',
    family: "'Readex Pro Variable'",
    kind: 'sans',
    licence: 'OFL-1.1',
    packages: ['@fontsource-variable/readex-pro'],
  },
  {
    key: 'rubik',
    name: 'Rubik',
    family: "'Rubik Variable'",
    kind: 'sans',
    licence: 'OFL-1.1',
    packages: ['@fontsource-variable/rubik'],
  },
  {
    key: 'tajawal',
    name: 'Tajawal',
    family: "'Tajawal'",
    kind: 'sans',
    licence: 'OFL-1.1',
    packages: ['@fontsource/tajawal'],
  },
  {
    key: 'lora',
    name: 'Lora',
    family: "'Lora Variable', 'Noto Naskh Arabic Variable'",
    arabic: 'Noto Naskh Arabic',
    kind: 'serif',
    licence: 'OFL-1.1',
    packages: ['@fontsource-variable/lora', '@fontsource-variable/noto-naskh-arabic'],
  },
];

/** A font by its key or its name, whatever the case (`Cairo`, `cairo`). */
export const brandFont = (value: string | undefined): BrandFont | undefined => {
  const v = value?.trim().toLowerCase();
  return v ? BRAND_FONTS.find((x) => x.key === v || x.name.toLowerCase() === v) : undefined;
};

// ---- files

export type BrandAssetKind = 'logo' | 'logoDark' | 'favicon' | 'font' | 'signInImage' | 'emailLogo';

/** What each file may be, and its largest size. */
export const BRAND_ASSETS: Record<BrandAssetKind, { extensions: readonly string[]; maxBytes: number }> = {
  logo: { extensions: ['svg', 'png', 'jpg', 'jpeg', 'webp'], maxBytes: 1024 * 1024 },
  logoDark: { extensions: ['svg', 'png', 'jpg', 'jpeg', 'webp'], maxBytes: 1024 * 1024 },
  favicon: { extensions: ['svg', 'png', 'ico'], maxBytes: 256 * 1024 },
  font: { extensions: ['woff2'], maxBytes: 2 * 1024 * 1024 },
  signInImage: { extensions: ['jpg', 'jpeg', 'png', 'webp'], maxBytes: 4 * 1024 * 1024 },
  emailLogo: { extensions: ['png', 'jpg', 'jpeg'], maxBytes: 256 * 1024 },
};

/** Where each file is named in the brand. */
export const BRAND_ASSET_PATHS: Record<BrandAssetKind, string> = {
  logo: 'logo',
  logoDark: 'logoDark',
  favicon: 'favicon',
  font: 'font',
  signInImage: 'signIn.image',
  emailLogo: 'email.logo',
};

// one plain file name directly in custom/assets: no folder, no "..", no dotfile, nothing encoded
const ASSET = /^\/assets\/([A-Za-z0-9][A-Za-z0-9._-]{0,99})$/;

/** The file name of `/assets/<name>`, or null when it is anything else. */
export const brandAssetName = (address: unknown): string | null =>
  typeof address === 'string' ? (ASSET.exec(address)?.[1] ?? null) : null;

const extension = (name: string) => name.slice(name.lastIndexOf('.') + 1).toLowerCase();

// ---- the menu

export type MenuGroup = 'home' | 'content' | 'appearance' | 'management' | 'admin';
export type MenuItem = { key: string; group: MenuGroup; label: Label };

/** The back office's own entries, by key, in their usual order. The back office's texts say the same. */
export const MENU_LABELS = {
  dashboard: { fr: 'Tableau de bord', en: 'Dashboard', ar: 'لوحة القيادة' },
  pages: { fr: 'Pages', en: 'Pages', ar: 'الصفحات' },
  media: { fr: 'Médiathèque', en: 'Media library', ar: 'مكتبة الوسائط' },
  submissions: { fr: 'Demandes reçues', en: 'Submissions', ar: 'الطلبات الواردة' },
  privacy: { fr: 'Données personnelles', en: 'Personal data', ar: 'المعطيات الشخصية' },
  bin: { fr: 'Corbeille', en: 'Bin', ar: 'سلة المحذوفات' },
  team: { fr: 'Équipe et rôles', en: 'Team and roles', ar: 'الفريق والأدوار' },
  activity: { fr: 'Journal d’activité', en: 'Activity log', ar: 'سجل النشاط' },
} as const satisfies Record<string, Record<UiLocale, string>>;

/** Every entry the back office of this site may show, in its usual order (before anyone's rights). */
export function backOfficeMenu(site: {
  collections: readonly { name: string; label: Label }[];
  settings: readonly { key: string; label: Label }[];
}): MenuItem[] {
  const own = (key: keyof typeof MENU_LABELS, group: MenuGroup): MenuItem => ({ key, group, label: MENU_LABELS[key] });
  return [
    own('dashboard', 'home'),
    own('pages', 'content'),
    ...site.collections.map((c): MenuItem => ({ key: `collection:${c.name}`, group: 'content', label: c.label })),
    ...site.settings.map((s): MenuItem => ({ key: `settings:${s.key}`, group: 'appearance', label: s.label })),
    own('media', 'management'),
    own('submissions', 'management'),
    own('privacy', 'management'),
    own('bin', 'management'),
    own('team', 'admin'),
    own('activity', 'admin'),
  ];
}

/** An entry's name with the client's own over it, wherever the screen is named (the menu, its page, a dialog). */
export function menuLabel(menu: readonly BrandMenuEntry[] | undefined, key: string, label: Label): Label {
  const names = menu?.find((m) => m.key === key)?.label;
  if (!names) return label;
  return {
    ...(typeof label === 'string' ? Object.fromEntries(ENGINE_LOCALES.map((l) => [l, label])) : label),
    ...names,
  };
}

// ---- checks

const CATALOGUE = {
  not_object: {
    fr: 'Ce n’est pas un objet JSON.',
    en: 'This is not a JSON object.',
    ar: 'هذا ليس كائن JSON.',
  },
  not_json: {
    fr: 'Le fichier custom/brand.json n’est pas du JSON valide.',
    en: 'The file custom/brand.json is not valid JSON.',
    ar: 'الملف custom/brand.json ليس بصيغة JSON صالحة.',
  },
  unknown: {
    fr: 'Ce réglage n’existe pas.',
    en: 'There is no such setting.',
    ar: 'هذا الإعداد غير موجود.',
  },
  required: { fr: 'Donnez un nom.', en: 'Give a name.', ar: 'يرجى إدخال اسم.' },
  text: {
    fr: 'Un texte de {max} caractères au maximum, sans caractère spécial de contrôle.',
    en: 'A text of {max} characters at most, without control characters.',
    ar: 'نص لا يتجاوز {max} حرفا، دون رموز تحكم.',
  },
  text_locale: {
    fr: 'Un texte par langue du back-office : fr, en, ar.',
    en: 'One text per language of the back office: fr, en, ar.',
    ar: 'نص لكل لغة من لغات لوحة الإدارة: fr وen وar.',
  },
  color: {
    fr: 'Une couleur comme #2563eb.',
    en: 'A colour like #2563eb.',
    ar: 'لون مثل ‎#2563eb.',
  },
  font: {
    fr: 'Choisissez une police de la liste, ou un fichier WOFF2 du projet.',
    en: 'Choose a font from the list, or a WOFF2 file of the project.',
    ar: 'اختر خطا من القائمة، أو ملف WOFF2 من المشروع.',
  },
  radius: {
    fr: 'Un nombre de pixels de 0 à 20.',
    en: 'A number of pixels from 0 to 20.',
    ar: 'عدد بكسلات من 0 إلى 20.',
  },
  theme: {
    fr: 'Clair, sombre ou celui du système : light, dark, system.',
    en: 'Light, dark or the system’s: light, dark, system.',
    ar: 'فاتح أو داكن أو حسب النظام: light أو dark أو system.',
  },
  remote_file: {
    fr: 'Une adresse web ne peut pas s’afficher ici : ajoutez l’image comme fichier du projet.',
    en: 'A web address cannot be shown here: add the picture as a file of the project.',
    ar: 'لا يمكن عرض عنوان ويب هنا: أضف الصورة كملف في المشروع.',
  },
  file: {
    fr: 'Un fichier du projet, comme /assets/logo.svg.',
    en: 'A file of the project, like /assets/logo.svg.',
    ar: 'ملف من المشروع، مثل ‎/assets/logo.svg.',
  },
  file_type: {
    fr: 'Ce type de fichier ne convient pas ici. Acceptés : {types}.',
    en: 'This kind of file does not suit here. Accepted: {types}.',
    ar: 'نوع الملف غير مناسب هنا. المقبول: {types}.',
  },
  file_missing: {
    fr: 'Le fichier n’est pas dans custom/assets.',
    en: 'The file is not in custom/assets.',
    ar: 'الملف غير موجود في custom/assets.',
  },
  file_outside: {
    fr: 'Ce fichier mène hors du dossier custom/ du projet.',
    en: 'This file leads outside the project’s custom/ folder.',
    ar: 'هذا الملف يؤدي إلى خارج مجلد custom/ في المشروع.',
  },
  file_empty: { fr: 'Le fichier est vide.', en: 'The file is empty.', ar: 'الملف فارغ.' },
  file_too_big: {
    fr: 'Le fichier est trop lourd ({max} Ko au maximum).',
    en: 'The file is too large ({max} KB at most).',
    ar: 'الملف كبير جدا ({max} كيلوبايت كحد أقصى).',
  },
  file_content: {
    fr: 'Le contenu ne correspond pas à un fichier {types} valide.',
    en: 'The content is not that of a valid {types} file.',
    ar: 'المحتوى لا يطابق ملف {types} صالحا.',
  },
  svg_unsafe: {
    fr: 'Ce SVG contient du code ou charge des éléments extérieurs. Exportez-le à nouveau en image simple.',
    en: 'This SVG holds code or loads things from elsewhere. Export it again as a plain picture.',
    ar: 'يحتوي ملف SVG هذا على شيفرة أو يحمّل عناصر خارجية. أعد تصديره كصورة بسيطة.',
  },
  menu: {
    fr: 'Une liste d’entrées : key, label, hidden.',
    en: 'A list of entries: key, label, hidden.',
    ar: 'قائمة من العناصر: key وlabel وhidden.',
  },
  menu_key: {
    fr: 'Le back-office n’a pas d’entrée « {key} ».',
    en: 'The back office has no “{key}” entry.',
    ar: 'لا يوجد عنصر «{key}» في لوحة الإدارة.',
  },
  menu_twice: {
    fr: 'L’entrée « {key} » est là deux fois.',
    en: 'The “{key}” entry is there twice.',
    ar: 'العنصر «{key}» مكرر.',
  },
  menu_dashboard: {
    fr: 'Le tableau de bord reste visible : c’est la page d’accueil.',
    en: 'The dashboard stays visible: it is the first page.',
    ar: 'تبقى لوحة التحكم ظاهرة: إنها الصفحة الأولى.',
  },
  changed_since: {
    fr: 'L’identité a été modifiée entre-temps. Rechargez-la avant d’enregistrer.',
    en: 'The identity was changed in the meantime. Reload it before saving.',
    ar: 'تم تعديل الهوية في هذه الأثناء. أعد تحميلها قبل الحفظ.',
  },
} satisfies Catalogue;
export type BrandProblemCode = keyof typeof CATALOGUE;
const t = createTranslate(CATALOGUE);

/** What is wrong with one field: `path` names it (`colors.primary`, `menu.2.label.ar`; '' is the file). */
export type BrandProblem = { path: string; code: BrandProblemCode; message: Record<UiLocale, string> };

export const brandProblem = (
  path: string,
  code: BrandProblemCode,
  params?: Record<string, string | number>,
): BrandProblem => ({
  path,
  code,
  message: Object.fromEntries(ENGINE_LOCALES.map((l) => [l, t(code, l, params)])) as Record<UiLocale, string>,
});

/** The longest text of each kind, for a form to stop at. */
export const BRAND_TEXT_MAX = { name: 80, title: 90, text: 300, menu: 40, footer: 300 };
// eslint-disable-next-line no-control-regex
const BAD_CHARS = /[\u0000-\u0008\u000b-\u001f\u007f\u2028-\u202e\u2066-\u2069]/;
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Reads a brand from data nobody has checked: the parts that are right, and a problem for each that is
 * not. The engine shows the right ones and logs the others, so a mistake never takes the site down;
 * a tool that writes the file refuses when there is any problem.
 */
export function parseBrandFile(
  input: unknown,
  o: { /** The keys of `backOfficeMenu`, to refuse the others. */ menuKeys?: readonly string[] } = {},
): { brand: BrandFile; problems: BrandProblem[] } {
  const problems: BrandProblem[] = [];
  const bad = (path: string, code: BrandProblemCode, params?: Record<string, string | number>) => {
    problems.push(brandProblem(path, code, params));
    return undefined;
  };
  type Read = (v: unknown, path: string) => unknown;

  const line =
    (max: number, required = false): Read =>
    (v, path) => {
      if (typeof v !== 'string' || v.trim().length > max || BAD_CHARS.test(v) || /[\t\n\r]/.test(v.trim()))
        return bad(path, 'text', { max });
      return v.trim() || (required ? bad(path, 'required') : null);
    };
  const text =
    (max: number, lines = false): Read =>
    (v, path) => {
      if (!isObject(v)) return bad(path, 'text_locale');
      const out: UiText = {};
      for (const [l, s] of Object.entries(v)) {
        if (!(ENGINE_LOCALES as readonly string[]).includes(l)) bad(`${path}.${l}`, 'text_locale');
        else if (s === null || s === '') continue;
        else if (
          typeof s !== 'string' ||
          s.length > max ||
          BAD_CHARS.test(s.replace(/\r\n/g, '\n')) ||
          (!lines && /[\t\n\r]/.test(s))
        )
          bad(`${path}.${l}`, 'text', { max });
        else if (s.trim()) out[l as UiLocale] = s.trim();
      }
      return out;
    };
  const file =
    (kind: BrandAssetKind): Read =>
    (v, path) => {
      if (typeof v === 'string' && /^\s*([a-z][a-z0-9+.-]*:|\/\/)/i.test(v)) return bad(path, 'remote_file');
      const name = brandAssetName(v);
      if (!name) return bad(path, 'file');
      const { extensions } = BRAND_ASSETS[kind];
      return extensions.includes(extension(name)) ? v : bad(path, 'file_type', { types: extensions.join(', ') });
    };
  /** An object's known fields, each read by its own reader; `null` is kept, it means "none". */
  const object =
    (fields: Record<string, Read>): Read =>
    (v, path) => {
      if (!isObject(v)) return bad(path, 'not_object');
      const out: Record<string, unknown> = {};
      for (const [k, value] of Object.entries(v)) {
        const at = path ? `${path}.${k}` : k;
        const read = Object.hasOwn(fields, k) ? fields[k] : undefined;
        if (!read) bad(at, 'unknown');
        else if (value === null) out[k] = null;
        else {
          const got = read(value, at);
          if (got !== undefined) out[k] = got;
        }
      }
      return out;
    };

  const brand = object({
    name: line(BRAND_TEXT_MAX.name, true),
    logo: file('logo'),
    logoDark: file('logoDark'),
    favicon: file('favicon'),
    colors: (v, path) => {
      if (!isObject(v)) return bad(path, 'not_object');
      const out: Record<string, string | null> = {};
      for (const [k, c] of Object.entries(v)) {
        if (!/^[a-z][a-zA-Z0-9-]{0,30}$/.test(k)) bad(`${path}.${k}`, 'unknown');
        else if (c === null) out[k] = null;
        else if (typeof c !== 'string' || !/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c)) bad(`${path}.${k}`, 'color');
        else out[k] = c.toLowerCase();
      }
      return out;
    },
    font: (v, path) => {
      const known = typeof v === 'string' ? brandFont(v) : undefined;
      if (known) return known.key;
      if (typeof v !== 'string' || !/[/:]/.test(v)) return bad(path, 'font');
      return file('font')(v, path);
    },
    radius: (v, path) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 20 ? v : bad(path, 'radius')),
    theme: (v, path) => (v === 'light' || v === 'dark' || v === 'system' ? v : bad(path, 'theme')),
    signIn: object({
      title: text(BRAND_TEXT_MAX.title),
      text: text(BRAND_TEXT_MAX.text, true),
      image: file('signInImage'),
    }),
    menu: (v, path) => {
      if (!Array.isArray(v) || v.length > 200) return bad(path, 'menu');
      const seen = new Set<string>();
      const out: BrandMenuEntry[] = [];
      v.forEach((e, i) => {
        const at = `${path}.${i}`;
        if (!isObject(e) || typeof e.key !== 'string' || !/^[\w:-]{1,80}$/.test(e.key)) return bad(at, 'menu');
        const { key, label, hidden, ...rest } = e as Record<string, unknown> & { key: string };
        for (const k of Object.keys(rest)) bad(`${at}.${k}`, 'unknown');
        if (o.menuKeys && !o.menuKeys.includes(key)) return bad(at, 'menu_key', { key });
        if (seen.has(key)) return bad(at, 'menu_twice', { key });
        seen.add(key);
        if (hidden !== undefined && hidden !== null && typeof hidden !== 'boolean') bad(`${at}.hidden`, 'menu');
        if (hidden === true && key === 'dashboard') bad(`${at}.hidden`, 'menu_dashboard');
        const names =
          label == null ? undefined : (text(BRAND_TEXT_MAX.menu)(label, `${at}.label`) as UiText | undefined);
        out.push({
          key,
          ...(names && Object.keys(names).length ? { label: names } : {}),
          ...(hidden === true && key !== 'dashboard' ? { hidden: true } : {}),
        });
      });
      return out;
    },
    email: object({
      senderName: (v, path) =>
        typeof v === 'string' && /[<>"]/.test(v)
          ? bad(path, 'text', { max: BRAND_TEXT_MAX.name })
          : line(BRAND_TEXT_MAX.name)(v, path),
      logo: file('emailLogo'),
      footer: text(BRAND_TEXT_MAX.footer, true),
    }),
  })(input, '');
  return { brand: (brand as BrandFile | undefined) ?? {}, problems };
}

/** The problems of a brand file, none when it can be written. */
export const checkBrandFile = (input: unknown, o?: { menuKeys?: readonly string[] }): BrandProblem[] =>
  parseBrandFile(input, o).problems;

// ---- merging

export type BrandOrigin = 'file' | 'site' | 'default';

/** The fields a tool shows, in order; colours other than the primary are added when there are some. */
export const BRAND_FIELDS = [
  'name',
  'logo',
  'logoDark',
  'favicon',
  'colors.primary',
  'font',
  'radius',
  'theme',
  'signIn.title',
  'signIn.text',
  'signIn.image',
  'menu',
  'email.senderName',
  'email.logo',
  'email.footer',
] as const;

const GROUPS = ['colors', 'signIn', 'email'] as const;

/** The site definition's brand with the file's over it, field by field, and where each value comes from. */
export function mergeBrand(site: Brand, file: BrandFile): { brand: Brand; origins: Record<string, BrandOrigin> } {
  const origins: Record<string, BrandOrigin> = Object.fromEntries(BRAND_FIELDS.map((k) => [k, 'default' as const]));
  const over = (base: Record<string, unknown>, top: Record<string, unknown>, prefix: string) => {
    const out: Record<string, unknown> = {};
    for (const k of new Set([...Object.keys(base), ...Object.keys(top)])) {
      const fromFile = top[k] !== undefined;
      const value = fromFile ? top[k] : base[k];
      if (value !== undefined && value !== null) out[k] = value;
      if (value !== undefined) origins[prefix + k] = fromFile ? 'file' : 'site';
    }
    return out;
  };
  const top = { ...file } as Record<string, unknown>;
  const base = { ...site } as Record<string, unknown>;
  const groups: Record<string, unknown> = {};
  for (const g of GROUPS) {
    // the whole group set to null: none of the site definition's values
    const cleared = top[g] === null;
    const merged = over(
      isObject(base[g]) ? base[g] : {},
      cleared
        ? Object.fromEntries(Object.keys((base[g] as object | undefined) ?? {}).map((k) => [k, null]))
        : isObject(top[g])
          ? top[g]
          : {},
      `${g}.`,
    );
    if (Object.keys(merged).length) groups[g] = merged;
    delete base[g];
    delete top[g];
  }
  const brand = { ...over(base, top, ''), ...groups } as Brand;
  // a brand always has a name
  if (!brand.name) {
    brand.name = site.name;
    origins.name = 'site';
  }
  return { brand, origins };
}

// ---- what the back office draws

/** A brand ready to draw: every colour readable, only files of the project, a font that exists. */
export type BrandLook = {
  name: string;
  logo?: string;
  logoDark?: string;
  favicon?: string;
  /** The colour as it was chosen; `accents` are what is drawn. */
  primary?: string;
  accents: { light: ThemeAccent; dark: ThemeAccent };
  /** A CSS font-family list, or a file of the project (its @font-face is the server's to write). */
  font: { family: string } | { file: string };
  radius: number;
  theme: BrandTheme;
  signIn: { title?: UiText; text?: UiText; image?: string };
  menu: BrandMenuEntry[];
};

export const DEFAULT_RADIUS = 10;

/**
 * What the back office shows for a brand. A logo on another website is left out: the back office loads
 * nothing from elsewhere (its content security policy), and a broken picture is worse than the
 * site's initial on its colour, which takes its place.
 */
export function brandLook(brand: Brand): BrandLook {
  // an older site definition may name a file served elsewhere on this address (/uploads/logo.png)
  const local = (v: string | undefined) => (v && /^\/(?!\/)[\w./~%-]+$/.test(v) ? v : undefined);
  const primary = parseColor(brand.colors?.primary ?? '') ? brand.colors!.primary : undefined;
  const file = brand.font && /\.woff2$/i.test(brand.font) ? local(brand.font) : undefined;
  const logo = local(brand.logo);
  const logoDark = local(brand.logoDark);
  const favicon = local(brand.favicon);
  const image = local(brand.signIn?.image);
  return {
    name: brand.name,
    ...(logo ? { logo } : {}),
    ...(logoDark ? { logoDark } : {}),
    ...(favicon ? { favicon } : {}),
    ...(primary ? { primary } : {}),
    accents: accentsFor(primary),
    font: file ? { file } : { family: (brandFont(brand.font) ?? BRAND_FONTS[0]!).family },
    radius: brand.radius ?? DEFAULT_RADIUS,
    theme: brand.theme ?? 'system',
    signIn: {
      ...(brand.signIn?.title ? { title: brand.signIn.title } : {}),
      ...(brand.signIn?.text ? { text: brand.signIn.text } : {}),
      ...(image ? { image } : {}),
    },
    menu: brand.menu ?? [],
  };
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** The tab's icon of a client who gave none, as a data address: the initial on their colour, as in the menu. */
export function initialIcon({ name, accents }: Pick<BrandLook, 'name' | 'accents'>): string {
  const { accent, foreground } = accents.light;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${accent}"/>` +
    `<text x="16" y="22" font-family="sans-serif" font-size="18" font-weight="600" text-anchor="middle" fill="${foreground}">${esc([...name.trim()][0] ?? '')}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const CLIENT_FONT = "'Client Font'";
/** A client's own font at an address: its family, before the usual one for the letters it lacks, and its CSS rule. */
export function clientFont(address: string, variable: boolean): { family: string; fontFace: string } {
  const weight = variable ? 'font-weight:100 900;' : '';
  return {
    family: `${CLIENT_FONT}, ${BRAND_FONTS[0]!.family}`,
    fontFace: `@font-face{font-family:${CLIENT_FONT};src:url("${address}") format("woff2");${weight}font-display:block}`,
  };
}

/**
 * The files an e-mail's logo may come from, first choice first: the brand's e-mail logo, else its logo when
 * it is a PNG or JPEG (mail apps show neither SVG nor WebP). None: the name is written.
 */
export const mailLogos = (brand: Brand): { kind: BrandAssetKind; address: string }[] => [
  ...(brand.email?.logo ? [{ kind: 'emailLogo' as const, address: brand.email.logo }] : []),
  ...(brand.logo && /\.(png|jpe?g)$/i.test(brand.logo) ? [{ kind: 'logo' as const, address: brand.logo }] : []),
];
