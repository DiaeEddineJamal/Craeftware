import { describe, expect, it } from 'vitest';
import { defineSite, f } from './index.js';
import { checkModuleSpec, ModuleError, withModules, type ModuleSpec } from './modules.js';

const site = defineSite({
  name: 'Acme',
  locales: [
    { code: 'fr', label: 'Français', dir: 'ltr' },
    { code: 'ar', label: 'العربية', dir: 'rtl' },
  ],
  privacy: {
    controller: { name: 'Acme', address: 'Casablanca', email: 'privacy@acme.test' },
    rightsContact: 'privacy@acme.test',
    hosting: { country: 'MA' },
    builderForms: { purpose: 'Answer', legalBasis: 'consent', retention: { days: 365 }, consentText: 'I agree.' },
  },
  collections: [
    {
      name: 'models',
      label: 'Modèles',
      singular: 'Modèle',
      titleField: 'name',
      fields: [f.text('name', 'Nom')],
      defaults: [],
    },
  ],
});

const testDrives: ModuleSpec = {
  spec: 1,
  name: 'test-drives',
  version: '1.0.0',
  label: { fr: 'Essais', ar: 'تجارب القيادة' },
  singular: { fr: 'Essai', ar: 'تجربة' },
  fields: [
    f.text('customer', { fr: 'Client', ar: 'العميل' }),
    f.ref('model', { fr: 'Modèle', ar: 'الطراز' }, 'models'),
    f.date('day', { fr: 'Date', ar: 'التاريخ' }),
    f.select('status', 'Statut', ['asked', 'confirmed', 'done']),
    f.list('notes', 'Notes', [f.text('text', 'Texte')]),
  ],
  screen: { titleField: 'customer' },
  access: { editors: false },
};

describe('module specs', () => {
  it('become collections of the site, checked with it (references included)', () => {
    const s = withModules(site, [testDrives]);
    const c = s.collection('test-drives')!;
    expect(c).toMatchObject({ titleField: 'customer', editors: false, module: { version: '1.0.0' } });
    expect(s.collections.map((x) => x.name)).toEqual(['models', 'test-drives']);
    expect(site.collections).toHaveLength(1); // the site given is unchanged
    expect(() =>
      withModules(site, [{ ...testDrives, fields: [f.text('customer', 'Client'), f.ref('model', 'M', 'nowhere')] }]),
    ).toThrow(/nowhere/);
  });

  it('say what is wrong with them', () => {
    expect(
      checkModuleSpec({
        ...testDrives,
        name: 'Test Drives',
        version: '1',
        fields: [f.list('a', 'A', [f.list('b', 'B', [])]), f.image('photo', 'Photo')],
        screen: { titleField: 'photo', imageField: 'a' },
        route: 'essais',
        access: {} as never,
      }),
    ).toEqual([
      'module "Test Drives": the name is lowercase letters, digits and dashes',
      'module "Test Drives": version like 1.0.0',
      'module "Test Drives": field "a" nests a list: one level only',
      'module "Test Drives": the title is one of its text fields',
      'module "Test Drives": the image is one of its image fields',
      'module "Test Drives": the route starts with /',
      'module "Test Drives": say whether editors see it',
    ]);
  });

  it('refuse a name the site already uses', () => {
    expect(() => withModules(site, [{ ...testDrives, name: 'models' }])).toThrow(ModuleError);
    expect(withModules(site, [])).toBe(site);
  });
});
