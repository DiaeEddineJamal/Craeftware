import { describe, expect, it } from 'vitest';
import { atLeast, problems, toSpec, type Spec } from './ModulesTab';

const spec = (o: Partial<Spec> = {}): Spec => ({
  name: 'test-drives',
  label: { fr: 'Essais', ar: '' },
  singular: { fr: 'Essai', ar: '' },
  fields: [
    { type: 'text', name: 'customer', label: { fr: 'Client', ar: '' } },
    { type: 'reference', name: 'model', label: { fr: 'Modèle', ar: '' }, collection: 'models', multiple: true },
    { type: 'select', name: 'status', label: { fr: 'Statut', ar: '' }, options: [{ value: 'asked', label: 'asked' }] },
    {
      type: 'list',
      name: 'notes',
      label: { fr: 'Notes', ar: '' },
      fields: [{ type: 'text', name: 'text', label: { fr: 'Texte', ar: '' } }],
    },
  ],
  screen: { titleField: 'customer', imageField: undefined },
  access: { editors: false },
  ...o,
});

describe('the module builder', () => {
  it('finds nothing to fix in a good module', () => {
    expect(problems(spec(), true, ['news'])).toEqual([]);
  });

  it('says what to fix, in the interface’s words', () => {
    expect(
      problems(
        spec({
          name: 'news',
          label: { fr: ' ' },
          fields: [
            { type: 'text', name: '1bad', label: { fr: 'x' } },
            { type: 'reference', name: 'ref', label: { fr: 'R' } },
          ],
          screen: { titleField: 'ref' },
        }),
        true,
        ['news'],
      ),
    ).toEqual(['module_key_help', 'module_label', 'module_fields', 'module_title_field']);
  });

  it('sends the spec without empty labels, with what each field type needs', () => {
    const out = toSpec(spec());
    expect(out.label).toEqual({ fr: 'Essais' });
    expect(out.fields).toEqual([
      { type: 'text', name: 'customer', label: { fr: 'Client' } },
      { type: 'reference', name: 'model', label: { fr: 'Modèle' }, collection: 'models', multiple: true },
      { type: 'select', name: 'status', label: { fr: 'Statut' }, options: [{ value: 'asked', label: 'asked' }] },
      {
        type: 'list',
        name: 'notes',
        label: { fr: 'Notes' },
        fields: [{ type: 'text', name: 'text', label: { fr: 'Texte' } }],
      },
    ]);
    expect(out.screen).toEqual({ titleField: 'customer' });
    expect('route' in out).toBe(false);
  });
});

describe('modules and the project’s Craeftware', () => {
  it('need a 0.2.0 core or newer', () => {
    expect(atLeast('0.1.0', '0.2.0')).toBe(false);
    expect(atLeast('0.2.0', '0.2.0')).toBe(true);
    expect(atLeast('0.10.0', '0.2.0')).toBe(true);
    expect(atLeast(null, '0.2.0')).toBe(false);
  });
});
