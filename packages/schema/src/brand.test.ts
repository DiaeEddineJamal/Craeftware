import fs from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import {
  accentsFor,
  backOfficeMenu,
  BRAND_FONTS,
  brandAssetName,
  brandLook,
  checkBrandAsset,
  checkBrandFile,
  clientFont,
  contrast,
  initialIcon,
  isPlainSvg,
  mailLogos,
  menuLabel,
  mergeBrand,
  parseBrandFile,
  parseColor,
  woff2Info,
} from './index.js';

const codes = (input: unknown, o?: { menuKeys?: string[] }) =>
  checkBrandFile(input, o).map((p) => `${p.path}: ${p.code}`);

describe('custom/brand.json', () => {
  it('accepts a whole brand, and says nothing about an empty one', () => {
    expect(codes({})).toEqual([]);
    expect(
      codes({
        name: 'Café Zellige',
        logo: '/assets/logo.svg',
        logoDark: '/assets/logo-dark.svg',
        favicon: '/assets/icon.ico',
        colors: { primary: '#0F4C4A', ink: '#111' },
        font: 'lora',
        radius: 4,
        theme: 'dark',
        signIn: {
          title: { fr: 'Bonjour', ar: 'مرحبا' },
          text: { fr: 'Une ligne\nune autre' },
          image: '/assets/salle.jpg',
        },
        menu: [
          { key: 'pages', label: { fr: 'Nos pages' } },
          { key: 'media', hidden: true },
        ],
        email: { senderName: 'Café Zellige', logo: '/assets/logo.png', footer: { fr: 'Rabat' } },
      }),
    ).toEqual([]);
  });

  it('names each wrong field, in three languages', () => {
    const problems = checkBrandFile({
      name: ' ',
      logo: 'https://cdn.example.test/logo.svg',
      logoDark: '/assets/../secret.svg',
      favicon: '/assets/logo.webp',
      colors: { primary: 'red;}' },
      font: 'Comic Sans',
      radius: 200,
      theme: 'blue',
      signIn: { title: { de: 'Hallo' }, text: 'plain', image: '//evil.test/x.png' },
      email: { senderName: 'A\r\nBcc: x@y.z', logo: '/assets/logo.svg' },
      extra: 1,
    });
    expect(problems.map((p) => `${p.path}: ${p.code}`)).toEqual([
      'name: required',
      'logo: remote_file',
      'logoDark: file',
      'favicon: file_type',
      'colors.primary: color',
      'font: font',
      'radius: radius',
      'theme: theme',
      'signIn.title.de: text_locale',
      'signIn.text: text_locale',
      'signIn.image: remote_file',
      'email.senderName: text',
      'email.logo: file_type',
      'extra: unknown',
    ]);
    for (const p of problems) for (const l of ['fr', 'en', 'ar'] as const) expect(p.message[l]).toBeTruthy();
  });

  it('keeps what is right when something is not', () => {
    const { brand } = parseBrandFile({
      name: 'Ok',
      radius: 'x',
      colors: { primary: '#fff', ink: 'no' },
      font: 'Cairo',
    });
    expect(brand).toEqual({ name: 'Ok', colors: { primary: '#fff' }, font: 'cairo' });
    expect(parseBrandFile('nope').problems[0]!.code).toBe('not_object');
    expect(parseBrandFile(JSON.parse('{"__proto__":{"name":"x"},"constructor":1}')).brand).toEqual({});
    expect(({} as any).name).toBeUndefined();
  });

  it('checks the menu against the site', () => {
    const menuKeys = backOfficeMenu({
      collections: [{ name: 'news', label: 'News' }],
      settings: [{ key: 'site', label: 'Site' }],
    }).map((m) => m.key);
    expect(menuKeys).toContain('collection:news');
    expect(
      codes(
        { menu: [{ key: 'collection:news' }, { key: 'nope' }, { key: 'media' }, { key: 'media' }, 'x'] },
        { menuKeys },
      ),
    ).toEqual(['menu.1: menu_key', 'menu.3: menu_twice', 'menu.4: menu']);
    expect(codes({ menu: [{ key: 'dashboard', hidden: true }] })).toEqual(['menu.0.hidden: menu_dashboard']);
  });

  it('lets no address out of custom/assets', () => {
    expect(brandAssetName('/assets/logo-1.svg')).toBe('logo-1.svg');
    for (const v of [
      '/assets/../brand.json',
      '/assets/a/b.svg',
      '/assets/.env',
      '/assets/a%2f..%2fb.svg',
      '/assets/a\\b.svg',
      'assets/logo.svg',
      '/assets/logo.svg\n',
      '/uploads/logo.svg',
      '/assets/x.svg?y',
    ])
      expect(brandAssetName(v), v).toBeNull();
  });
});

describe('merging', () => {
  it('the file wins field by field, and says where each value comes from', () => {
    const { brand, origins } = mergeBrand(
      { name: 'Site', logo: 'https://old.test/l.png', colors: { primary: '#111111', ink: '#222222' }, font: 'Inter' },
      { colors: { primary: '#ff0000' }, logo: null, radius: 0, signIn: { title: { fr: 'x' } } },
    );
    expect(brand).toEqual({
      name: 'Site',
      font: 'Inter',
      radius: 0,
      colors: { primary: '#ff0000', ink: '#222222' },
      signIn: { title: { fr: 'x' } },
    });
    expect(origins).toMatchObject({
      name: 'site',
      logo: 'file',
      font: 'site',
      radius: 'file',
      theme: 'default',
      'colors.primary': 'file',
      'colors.ink': 'site',
      'signIn.title': 'file',
      'email.logo': 'default',
    });
  });

  it('null for a group takes the site’s values away', () => {
    expect(mergeBrand({ name: 'S', colors: { primary: '#111111' } }, { colors: null }).brand).toEqual({ name: 'S' });
  });
});

describe('the look', () => {
  it('leaves a remote logo out and keeps a known font by its name', () => {
    const look = brandLook({ name: 'S', logo: 'https://x.test/l.png', font: 'Cairo', colors: { primary: '#facc15' } });
    expect(look.logo).toBeUndefined();
    expect(look.font).toEqual({ family: "'Cairo Variable'" });
    expect(brandLook({ name: 'S', font: 'Futura' }).font).toEqual({ family: BRAND_FONTS[0]!.family });
    expect(brandLook({ name: 'S', font: '/assets/f.woff2' }).font).toEqual({ file: '/assets/f.woff2' });
  });

  it('a yellow reads on white, a dark teal on the dark page', () => {
    for (const c of ['#facc15', '#0f4c4a', '#ffffff', '#000000']) {
      const a = accentsFor(c);
      expect(contrast(parseColor(a.light.accent)!, [255, 255, 255])).toBeGreaterThanOrEqual(3);
      expect(contrast(parseColor(a.light.ink)!, [255, 255, 255])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(parseColor(a.dark.accent)!, parseColor('#191919')!)).toBeGreaterThanOrEqual(3);
      expect(contrast(parseColor(a.dark.ink)!, parseColor('#1f1f1f')!)).toBeGreaterThanOrEqual(4.5);
      for (const x of [a.light, a.dark])
        expect(contrast(parseColor(x.accent)!, parseColor(x.foreground)!)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('the files', () => {
  const svg = (body: string) => new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg">${body}</svg>`);
  const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0]);
  const why = (r: ReturnType<typeof checkBrandAsset>) => ('problem' in r ? r.problem.code : r.extension);

  it('takes a picture for what it is, not for its name', () => {
    expect(why(checkBrandAsset('logo', 'Logo.PNG', PNG))).toBe('png');
    expect(why(checkBrandAsset('logo', 'logo.jpeg', PNG))).toBe('file_content');
    expect(why(checkBrandAsset('logo', 'logo.html', PNG))).toBe('file_type');
    expect(why(checkBrandAsset('emailLogo', 'logo.svg', svg('')))).toBe('file_type');
    expect(why(checkBrandAsset('logo', 'logo.png', new Uint8Array()))).toBe('file_empty');
    expect(why(checkBrandAsset('favicon', 'i.png', new Uint8Array(300 * 1024)))).toBe('file_too_big');
    expect(why(checkBrandAsset('favicon', 'i.ico', Uint8Array.from([0, 0, 1, 0, 1, 0, ...Array(20).fill(1)])))).toBe(
      'ico',
    );
  });

  it('takes the SVG of an older drawing program, whose first line names a format', () => {
    const illustrator =
      '<?xml version="1.0" encoding="utf-8"?>\r\n<!-- Generator: Adobe Illustrator 19.0.0 -->\r\n' +
      '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\r\n' +
      '<svg version="1.1" xmlns="http://www.w3.org/2000/svg"><path d="M0 0h1v1z"/></svg>';
    expect(why(checkBrandAsset('logo', 'l.svg', new TextEncoder().encode(illustrator)))).toBe('svg');
  });

  it('refuses an SVG that runs or loads anything', () => {
    expect(why(checkBrandAsset('logo', 'l.svg', svg('<defs><path id="a"/></defs><use href="#a"/>')))).toBe('svg');
    expect(why(checkBrandAsset('logo', 'l.svg', svg('<g fill="url(#g)" style="fill:url(#g)"/>')))).toBe('svg');
    for (const x of [
      '<script>alert(1)</script>',
      '<svg:script>alert(1)</svg:script>',
      '<g onload="alert(1)"/>',
      '<g onload\n=alert(1) />',
      '<a href="java&#115;cript:alert(1)"><path/></a>',
      '<image href="https://evil.test/x.png"/>',
      '<image xlink:href=//evil.test/x.png />',
      '<use href="other.svg#a"/>',
      '<style>@import "https://evil.test/a.css";</style>',
      '<style>g{fill:url(https://evil.test/a)}</style>',
      '<foreignObject><body/></foreignObject>',
      '<set attributeName="href" to="javascript:alert(1)"/>',
      '<animate attributeName="onclick" to="x"/>',
    ])
      expect(why(checkBrandAsset('logo', 'l.svg', svg(x))), x).toBe('svg_unsafe');
    expect(isPlainSvg('<!DOCTYPE svg [<!ENTITY x "y">]><svg/>')).toBe(false);
    for (const x of [
      '<!DOCTYPE svg PUBLIC "a" "b" [<!ENTITY x "y">]><svg/>',
      '<!DOCTYPE svg SYSTEM "a"><!DOCTYPE svg SYSTEM "b"><svg/>',
      '<!DOCTYPE html><svg/>',
      '<!DOCTYPE svg PUBLIC "a" "b"><svg onload="alert(1)"/>',
      '<!DOCTYPE svg PUBLIC "<script>" "b"><svg/>',
    ])
      expect(isPlainSvg(x), x).toBe(false);
    // UTF-16 would hide a script from a check that reads UTF-8
    const utf16 = Uint8Array.from([0xff, 0xfe, ...[...'<svg><script/></svg>'].flatMap((c) => [c.charCodeAt(0), 0])]);
    expect(why(checkBrandAsset('logo', 'l.svg', utf16))).toBe('file_content');
    expect(why(checkBrandAsset('logo', 'l.svg', new TextEncoder().encode('<html><svg></svg></html>')))).toBe(
      'file_content',
    );
  });

  it('reads a font file and whether its weights vary', () => {
    const require = createRequire(new URL('../../admin/package.json', import.meta.url));
    const font = (f: string) => new Uint8Array(fs.readFileSync(require.resolve(f)));
    const cairo = font('@fontsource-variable/cairo/files/cairo-latin-wght-normal.woff2');
    expect(woff2Info(cairo)).toEqual({ variable: true });
    expect(woff2Info(font('@fontsource/tajawal/files/tajawal-latin-400-normal.woff2'))).toEqual({ variable: false });
    expect(why(checkBrandAsset('font', 'f.woff2', cairo))).toBe('woff2');
    expect(why(checkBrandAsset('font', 'f.woff2', cairo.subarray(0, 2000)))).toBe('file_content');
  });
});

describe('what the back office and the platform’s preview draw alike', () => {
  it('names an entry in the languages the client named it, and keeps the others', () => {
    const menu = [{ key: 'collection:news', label: { fr: 'Journal' } }];
    expect(menuLabel(menu, 'collection:news', { fr: 'Actualités', en: 'News' })).toEqual({ fr: 'Journal', en: 'News' });
    expect(menuLabel(menu, 'collection:news', 'News')).toEqual({ fr: 'Journal', en: 'News', ar: 'News' });
    expect(menuLabel(menu, 'collection:jobs', 'Jobs')).toBe('Jobs');
    expect(menuLabel(undefined, 'collection:jobs', 'Jobs')).toBe('Jobs');
  });

  it('writes the client’s font over the usual one, with weights only when the file has them', () => {
    const f = clientFont('/assets/f.woff2', true);
    expect(f.family).toBe("'Client Font', 'Geist Variable', 'IBM Plex Sans Arabic'");
    expect(f.fontFace).toContain('url("/assets/f.woff2") format("woff2");font-weight:100 900;');
    expect(clientFont('/assets/f.woff2', false).fontFace).not.toContain('font-weight');
  });

  it('gives a tab icon from the name and the colour, with nothing of the name left as code', () => {
    const icon = decodeURIComponent(initialIcon(brandLook({ name: '<b>', colors: { primary: '#0f766e' } })));
    expect(icon).toContain('fill="#0f766e"');
    expect(icon).toContain('>&lt;</text>');
  });

  it('an e-mail’s logo: its own, else a logo mail apps can show', () => {
    const logo = '/assets/l.png';
    expect(mailLogos({ name: 'A', logo, email: { logo: '/assets/m.jpg' } }).map((m) => m.address)).toEqual([
      '/assets/m.jpg',
      logo,
    ]);
    expect(mailLogos({ name: 'A', logo: '/assets/l.svg' })).toEqual([]);
  });
});
