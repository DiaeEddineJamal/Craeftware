import { describe, expect, it } from 'vitest';
import { f } from '../fields.js';
import { checkForm, createBuilder, DEFAULT_BLOCKS, formFields, sectionZone, zonePlace } from './index.js';

describe('createBuilder', () => {
  it('uses the neutral defaults', () => {
    const b = createBuilder();
    expect(b.blocks.map((x) => x.type)).toEqual(['heading', 'text', 'buttons', 'image', 'video', 'form', 'divider']);
    expect(b.templates.map((x) => x.key)).toEqual(['blank', 'article']);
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
  const b = createBuilder();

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
  const b = createBuilder({ reservedSegments: ['news'] });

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
  const b = createBuilder();
  walk([b.blocks, b.categories, b.layouts, b.sectionBackgrounds, b.sectionSpacing, b.heroStyles, b.textStyle]);
  walk([b.templates.map(({ label, description }) => ({ label, description })), b.heroFields, b.seoFields]);
  expect(missing).toEqual([]);
});
