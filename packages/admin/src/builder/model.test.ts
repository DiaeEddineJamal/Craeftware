import { describe, expect, it } from 'vitest';
import type { AdminSchema } from '@/api/schema';
import {
  duplicateBlock,
  duplicateSection,
  locate,
  moveBlock,
  moveSection,
  newBlock,
  newSection,
  stepBlock,
  stepSection,
  withLayout,
  type Sections,
} from './model';

const schema = {
  builder: {
    layouts: [
      { key: '1', label: 'Une', cols: [12] },
      { key: '2', label: 'Deux', cols: [6, 6] },
    ],
    sectionBackgrounds: [{ value: 'white', label: 'Blanc' }],
    sectionSpacing: [{ value: 'md', label: 'Moyen' }],
    blocks: [{ type: 'text', label: 'Texte', fields: [], defaults: { body: '<p>Texte</p>' } }],
  },
} as unknown as AdminSchema;

const b = (id: string) => ({ id, type: 'text', data: {} });
const doc = (): Sections => [
  {
    id: 's1',
    layout: '2',
    bg: 'white',
    space: 'md',
    width: 'wide',
    valign: 'top',
    columns: [[b('a'), b('b')], [b('c')]],
  },
  { id: 's2', layout: '1', bg: 'white', space: 'md', width: 'wide', valign: 'top', columns: [[b('d')]] },
];
const ids = (s: Sections) => s.map((x) => x.columns.map((c) => c.map((y) => y.id).join(',')).join('|')).join(' / ');

describe('page-builder documents', () => {
  it('creates sections and blocks from the site’s builder config', () => {
    const s = newSection(schema, '2', 'top');
    expect(s).toMatchObject({ layout: '2', bg: 'white', space: 'md', place: 'top', columns: [[], []] });
    expect(newBlock(schema, 'text').data).toEqual({ body: '<p>Texte</p>' });
  });

  it('moves blocks within a column, across columns and across sections', () => {
    expect(ids(moveBlock(doc(), 'a', { sid: 's1', col: 0, index: 2 }))).toBe('b,a|c / d');
    expect(ids(moveBlock(doc(), 'a', { sid: 's1', col: 1, index: 1 }))).toBe('b|c,a / d');
    expect(ids(moveBlock(doc(), 'c', { sid: 's2', col: 0, index: 0 }))).toBe('a,b| / c,d');
    expect(ids(stepBlock(doc(), 'b', 1))).toBe('a|c / b,d');
    expect(ids(stepBlock(doc(), 'd', -1))).toBe('a,b,d|c / ');
    expect(locate(doc(), 'c')).toMatchObject({ si: 0, ci: 1, bi: 0 });
  });

  it('duplicates with new ids, and keeps blocks when a layout loses columns', () => {
    const [d, copy] = duplicateBlock(doc(), 'a');
    expect(ids(d)).toBe(`a,${copy},b|c / d`);
    const [d2, sid] = duplicateSection(doc(), 's1');
    expect(d2[1]!.id).toBe(sid);
    expect(d2[1]!.columns[0]![0]!.id).not.toBe('a');
    expect(withLayout(schema, doc()[0]!, '1').columns).toEqual([[b('a'), b('b'), b('c')]]);
  });

  it('moves sections, within their zone for blocks added to a page', () => {
    expect(moveSection(doc(), 's2', 0).map((s) => s.id)).toEqual(['s2', 's1']);
    expect(stepSection(doc(), 's1', 1).map((s) => s.id)).toEqual(['s2', 's1']);
    const zoned = moveSection(doc(), 's2', 0, 'top');
    expect(zoned.find((s) => s.id === 's2')!.place).toBe('top');
  });
});
