import { describe, expect, it } from 'vitest';
import { f, labelText } from '../fields.js';
import { addressProblems, cleanAddresses } from '../address.js';
import { ALL_BLOCKS, checkForm, createBuilder, DEFAULT_BLOCKS, formFields, sectionZone, zonePlace } from './index.js';

describe('createBuilder', () => {
  it('offers an upgraded site what it already draws, and nothing more', () => {
    // a definition written before the new blocks says nothing about them
    for (const b of [createBuilder(), createBuilder({ blocks: [...DEFAULT_BLOCKS] })]) {
      expect(b.blocks.map((x) => x.type)).toEqual(['heading', 'text', 'buttons', 'image', 'video', 'form', 'divider']);
      expect(b.templates.map((x) => x.key)).toEqual(['blank', 'article']);
      expect(b.heroFields.map((x) => x.name)).toEqual(['eyebrow', 'crumbs', 'title', 'lead', 'buttons', 'image']);
    }
    expect(() => createBuilder({ library: 'all' as 'full' })).toThrow(/library/);
  });

  it('keeps what a page holds and the site is not known to draw, and names it', () => {
    const full = createBuilder({ library: 'full' });
    const doc = full.templates.find((x) => x.key === 'home')!.build('Accueil', full, 'fr');
    doc.hero.style = 'image';
    doc.hero.video = { src: '/uploads/a.mp4' };
    const b = createBuilder();
    const kept = b.cleanDoc(doc);
    const types = (d: typeof doc) => d.sections.flatMap((s) => s.columns.flat().map((x) => x.type));
    expect(types(kept)).toEqual(types(doc));
    const names = b.undrawn(kept.sections, kept.hero).map((x) => labelText(x, 'fr'));
    expect(names[0]).toBe('Vidéo de l’en-tête');
    expect(names.length).toBeGreaterThan(2);
    expect(new Set(names).size).toBe(names.length);
    expect(full.undrawn(kept.sections, kept.hero)).toEqual([]);
    // hidden, nobody misses it
    expect(b.undrawn(kept.sections.map((s) => ({ ...s, hidden: true })))).toEqual([]);
    // a block nobody ever defined is still dropped
    expect(b.cleanSections([{ columns: [[{ id: 'x', type: 'nope', data: {} }]] }])[0]!.columns[0]).toEqual([]);
  });

  it('has every ready-made block with the full library', () => {
    const b = createBuilder({ library: 'full' });
    expect(b.blocks.map((x) => x.type)).toEqual([
      ...['heading', 'text', 'buttons', 'image', 'video', 'form', 'divider'],
      ...['hero', 'banner', 'gallery', 'cards', 'faq', 'testimonials', 'figures', 'logos', 'map'],
    ]);
    expect(b.templates.map((x) => x.key)).toEqual([
      ...['blank', 'article', 'home', 'about', 'services', 'landing', 'contact', 'faq'],
    ]);
  });

  it('keeps the definitions of sites made before the new blocks', () => {
    const own = { type: 'faq', label: 'Own FAQ', category: 'text', fields: [f.text('q', 'Q')], defaults: { q: '' } };
    // a site that added a block with a name the defaults now use
    const added = createBuilder({ blocks: [...ALL_BLOCKS, own] });
    expect(added.blocks.filter((x) => x.type === 'faq')).toEqual([own]);
    // its own two blocks of one name stay a mistake
    expect(() => createBuilder({ blocks: [own, { ...own }] })).toThrow(/defined twice/);
    // a site with its own categories
    const named = createBuilder({ library: 'full', categories: [{ value: 'text', label: 'Words' }] });
    expect(named.categories[0]).toEqual({ value: 'text', label: 'Words' });
    expect(named.categories.map((c) => c.value)).toContain('gallery');
    // a site with its own header styles, only the pages whose header it has
    const plain = createBuilder({ library: 'full', heroStyles: [{ value: 'plain', label: 'Plain' }] });
    expect(plain.templates.map((x) => x.key)).not.toContain('home');
  });

  it('takes the block library and colours from the site', () => {
    const b = createBuilder({
      blocks: [
        ...DEFAULT_BLOCKS,
        {
          type: 'stats',
          label: 'Stats',
          category: 'text',
          fields: [f.text('value', 'Value')],
          defaults: { value: '' },
        },
      ],
      sectionBackgrounds: [{ value: 'navy', label: 'Navy', swatch: '#314371' }],
      heroStyles: [{ value: 'deep', label: 'Deep' }],
    });
    expect(b.getBlockDef('stats')).toBeTruthy();
    expect(b.newSection().bg).toBe('navy');
    expect(b.cleanDoc({}).hero.style).toBe('deep');
  });

  it('reserves the address where the site previews unsaved pages', () => {
    expect(createBuilder().previewRoute).toBe('/preview');
    const b = createBuilder({ previewRoute: 'apercu/' });
    expect(b.previewRoute).toBe('/apercu');
    expect(b.reservedSegments).toContain('apercu');
  });

  it('rejects a broken config', () => {
    expect(() => createBuilder({ layouts: [{ key: 'x', label: 'X', cols: [5, 5] }] })).toThrow(/add up to 12/);
    expect(() =>
      createBuilder({ blocks: [{ type: 'a', label: 'A', category: 'nope', fields: [], defaults: {} }] }),
    ).toThrow(/unknown category/);
  });
});

describe('sections and documents', () => {
  const b = createBuilder({ library: 'full' });

  it('moves blocks of removed columns to the last column', () => {
    const s = b.newSection('1-1-1', [[b.newBlock('text')], [b.newBlock('image')], [b.newBlock('divider')]]);
    const out = b.withLayout(s, '1-1');
    expect(out.columns.map((c) => c.map((x) => x.type))).toEqual([['text'], ['image', 'divider']]);
  });

  it('cleans documents: unknown values fall back, unknown blocks are dropped', () => {
    const doc = b.cleanDoc({
      hero: { style: 'weird', title: 'T', buttons: [{ label: 'a', href: '/a' }, {}, {}, {}] },
      sections: [
        {
          layout: '9-9',
          bg: 'purple',
          place: 'after:intro',
          columns: [[{ type: 'text', data: { body: 'x' } }, { type: 'nope' }], [{ type: 'image' }]],
        },
      ],
    });
    expect(doc.hero.style).toBe('plain');
    expect(doc.hero.buttons).toHaveLength(3);
    expect(doc.sections[0]).toMatchObject({ layout: '1', bg: 'default', space: 'md', place: 'after:intro' });
    expect(doc.sections[0]!.columns[0]!.map((x) => x.type)).toEqual(['text', 'image']);
  });

  it('extracts the text of a page from its blocks, skipping hidden ones', () => {
    const doc = b.cleanDoc({
      hero: { title: 'Hello', lead: 'World' },
      sections: [
        {
          columns: [
            [
              { type: 'text', data: { body: '<p>Body <b>text</b></p>' } },
              { type: 'image', data: { image: { src: '/x.jpg' }, caption: 'Caption' } },
              { type: 'text', hidden: true, data: { body: 'secret' } },
            ],
          ],
        },
        { hidden: true, columns: [[{ type: 'text', data: { body: 'hidden section' } }]] },
      ],
    });
    expect(b.docText(doc)).toBe('Hello World Body text Caption');
  });

  it('places sections on existing pages', () => {
    expect(sectionZone({ place: 'top' })).toBe('top');
    expect(sectionZone({ place: 'after:intro' })).toBe('after:intro');
    expect(sectionZone({ place: 'after:<script>' })).toBe('bottom');
    expect(zonePlace('bottom')).toBeUndefined();
  });

  it('keeps a video, and how the header looks, only when an editor chose them', () => {
    const before = b.cleanDoc({ hero: { style: 'image', title: 'T', image: { src: '/a.jpg' } } });
    expect(Object.keys(before.hero)).toEqual(['style', 'eyebrow', 'title', 'lead', 'image', 'crumbs', 'buttons']);
    const { hero } = b.cleanDoc({
      hero: {
        style: 'image',
        video: { src: '/uploads/a.mp4', alt: 'L’atelier', playback: 'auto', loop: true, onload: 'x' },
        align: 'center',
        height: '9000px',
        overlay: '',
      },
    });
    expect(hero.video).toEqual({ src: '/uploads/a.mp4', alt: 'L’atelier', playback: 'auto', loop: true });
    expect(hero).toMatchObject({ align: 'center' });
    expect(hero).not.toHaveProperty('height');
    expect(hero).not.toHaveProperty('overlay');
  });

  it('gives every block a value for each of its fields', () => {
    for (const d of ALL_BLOCKS)
      expect(
        d.fields.map((x) => x.name).filter((n) => !(n in d.defaults)),
        d.type,
      ).toEqual([]);
  });

  it('finds the text and the addresses inside the items of its blocks', () => {
    const block = (type: string, data: Record<string, any>) => b.newBlock(type, data);
    const doc = {
      ...b.emptyDoc('Accueil'),
      sections: [
        b.newSection('1', [
          [
            block('faq', { items: [{ question: 'Où ?', answer: '<p>À <b>Fès</b></p>' }] }),
            block('figures', { items: [{ value: '12', label: 'écoles', note: '' }] }),
            block('cards', { items: [{ title: 'Carte', text: '', link: { label: 'Voir', href: '/voir' } }] }),
          ],
        ]),
      ],
    };
    expect(b.docText(doc)).toBe('Accueil Où ? À Fès 12 écoles Carte Voir');
    const bad = 'javascript:alert(1)';
    const cases: [string, Record<string, any>, string][] = [
      ['hero', { buttons: [{ label: 'x', href: bad }] }, 'buttons.0.href'],
      ['hero', { video: { src: '/a.mp4', poster: bad } }, 'video.poster'],
      ['banner', { buttons: [{ label: 'x', href: bad }] }, 'buttons.0.href'],
      ['gallery', { items: [{ image: { src: '/a.png' } }, { image: { src: bad } }] }, 'items.1.image.src'],
      ['cards', { items: [{ link: { label: 'x', href: bad } }] }, 'items.0.link.href'],
      ['testimonials', { items: [{ photo: { src: bad } }] }, 'items.0.photo.src'],
      ['logos', { items: [{ href: bad }] }, 'items.0.href'],
      ['map', { directions: bad }, 'directions'],
      ['map', { embed: bad }, 'embed'],
    ];
    for (const [type, data, path] of cases) {
      const { fields } = b.getBlockDef(type)!;
      expect(
        addressProblems(fields, data).map((x) => x.path),
        type,
      ).toEqual([path]);
      expect(JSON.stringify(cleanAddresses(fields, data))).not.toContain('javascript');
    }
  });

  it('writes the sample text of its pages in the language of the page', () => {
    const doc = (key: string, locale?: string) => b.templates.find((x) => x.key === key)!.build('Titre', b, locale);
    for (const { key } of b.templates.filter((x) => x.key !== 'blank' && x.key !== 'article')) {
      const [en, fr, ar] = ['en', 'fr', 'ar-MA'].map((l) => b.docText(doc(key, l)).replace(/Titre/g, ''));
      expect(ar, key).toMatch(/[\u0600-\u06ff]/);
      // no French or English left in the Arabic page (E-mail has its Arabic name)
      expect(ar, key).not.toMatch(/[A-Za-z]{3,}/);
      expect(new Set([en, fr, ar]).size, key).toBe(3);
      // nothing is lost when the page is stored, and its buttons lead somewhere
      const page = doc(key, 'fr');
      expect(b.cleanDoc(page).sections).toEqual(page.sections);
      const anchors = page.sections.map((s) => s.anchor);
      const links = JSON.stringify(page).match(/"href":"#[^"]+"/g) ?? [];
      for (const l of links) expect(anchors, key).toContain(l.slice(9, -1));
    }
    expect(b.docText(doc('faq'))).toContain('How do I ask for a quote?');
  });

  it('builds templates', () => {
    const doc = b.templates[1]!.build('About', b);
    expect(doc.hero.title).toBe('About');
    expect(doc.sections[0]!.width).toBe('narrow');
  });

  it('applies text styles with logical alignment', () => {
    expect(b.textStyleCss({ align: 'end', color: 'primary', weight: '700' })).toEqual({
      style: { textAlign: 'end', color: 'var(--primary, #1F4FD1)', fontWeight: '700' },
      cls: 'ts-w ts-c',
    });
    expect(b.textStyleCss({ color: 'custom', custom: 'red' }).style).toEqual({});
  });
});

describe('routes', () => {
  const b = createBuilder({ library: 'full', reservedSegments: ['news'] });

  it('normalizes routes, keeping Arabic segments', () => {
    expect(b.normalizeRoute('/Notre Programme//2027 ')).toBe('/notre-programme/2027');
    expect(b.normalizeRoute('عن الشركة')).toBe('/عن-الشركة');
    expect(b.normalizeRoute('///')).toBe('');
  });

  it('explains why a route cannot be used, in the editor language', () => {
    expect(b.routeProblem('/ok/route')).toBeNull();
    expect(b.routeProblem('')).toBe('Choose an address for the page.');
    expect(b.routeProblem('/a/b/c/d/e', 'fr')).toBe('L’adresse peut avoir 4 niveaux au maximum.');
    expect(b.routeProblem('/api/x')).toMatch(/\/api is already used/);
    expect(b.routeProblem('/news', 'ar')).toContain('/news');
  });
});

describe('form block', () => {
  const fields = formFields({
    fields: [
      { label: 'Prénom', type: 'text', required: true },
      { label: 'E-mail', type: 'email', required: true },
      { label: 'الهاتف', type: 'tel' },
      { label: 'Ville', type: 'select', options: '' },
      { label: 'Sujet', type: 'radio', options: 'A\nB\nA' },
      { label: 'Page', type: 'checkbox', required: true, key: 'terms' },
    ],
  });

  it('derives stable answer keys', () => {
    expect(fields.map((x) => x.key)).toEqual(['prenom', 'email', 'field_3', 'sujet', 'terms']);
    expect(fields.find((x) => x.key === 'sujet')!.options).toEqual(['A', 'B']);
  });

  it('checks answers and reports errors in the visitor language', () => {
    const ok = checkForm(fields, { prenom: ' Luzi ', email: 'l@x.ma', field_3: '+212 600', sujet: 'B', terms: true });
    expect(ok.errors).toEqual({});
    expect(ok.values.prenom).toBe('Luzi');

    const bad = checkForm(fields, { email: 'nope', field_3: 'abc', sujet: 'C' }, 'ar');
    expect(bad.errors).toEqual({
      prenom: 'هذا الحقل إلزامي.',
      email: 'عنوان البريد الإلكتروني غير صالح.',
      field_3: 'رقم الهاتف غير صالح.',
      sujet: 'يرجى اختيار إجابة من القائمة.',
      terms: 'يرجى تحديد هذا المربع للمتابعة.',
    });
    expect(checkForm(fields, {}, 'fr').errors.prenom).toBe('Ce champ est obligatoire.');
  });
});

it('names its own blocks, layouts, templates and fields in the three languages', () => {
  const missing: string[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    if (typeof o.en === 'string' && !(o.fr && o.ar)) missing.push(o.en);
    Object.values(o).forEach(walk);
  };
  const b = createBuilder({ library: 'full' });
  walk([b.blocks, b.categories, b.layouts, b.sectionBackgrounds, b.sectionSpacing, b.heroStyles, b.textStyle]);
  walk([b.templates.map(({ label, description }) => ({ label, description })), b.heroFields, b.seoFields]);
  expect(missing).toEqual([]);
});
