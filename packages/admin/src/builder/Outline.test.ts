import { describe, expect, it } from 'vitest';
import { f } from '@craeftware/schema';
import type { AdminSchema } from '@/api/schema';
import { blockDef } from './defs';
import { blockContent } from './Outline';

it('a ready-made block the site no longer offers keeps its name and fields', () => {
  const schema = { builder: { blocks: [] } } as unknown as AdminSchema;
  expect(blockDef(schema, 'testimonials')?.fields.length).toBeGreaterThan(0);
  expect(blockDef(schema, 'unknown')).toBeUndefined();
});

describe('a block’s row', () => {
  it('says what the block shows, never a setting', () => {
    expect(
      blockContent({ align: 'start', title: 'Bonjour' }, [f.select('align', 'A', ['start']), f.text('title', 'T')]),
    ).toEqual({ text: 'Bonjour', image: undefined });
    // a one-word lower-case text is content too
    expect(blockContent({ body: '<p>oui</p>' }, [f.rich('body', 'B')]).text).toBe('oui');
    expect(blockContent({ href: '/x', caption: '' }, [f.text('href', 'L'), f.text('caption', 'C')]).text).toBe('');
  });

  it('names pictures and films by their file, and lists by their items', () => {
    const image = [f.image('image', 'I'), f.text('caption', 'C')];
    expect(blockContent({ image: { src: '/uploads/facade-9b237754.png', alt: '' } }, image)).toEqual({
      text: 'facade.png',
      image: '/uploads/facade-9b237754.png',
    });
    expect(blockContent({ image: { src: '/uploads/a.png', alt: 'La façade' } }, image).text).toBe('La façade');
    expect(blockContent({ video: { src: 'https://youtu.be/abc' } }, [f.video('video', 'V')]).text).toBe(
      'https://youtu.be/abc',
    );
    const buttons = [f.list('items', 'B', [f.text('label', 'L'), f.text('href', 'H')])];
    expect(
      blockContent(
        {
          items: [
            { label: 'Essayer', href: '/a' },
            { label: 'Écrire', href: '/b' },
          ],
        },
        buttons,
      ).text,
    ).toBe('Essayer · Écrire');
  });
});
