import { describe, expect, it } from 'vitest';
import { f } from './fields.js';
import { plainText } from './text.js';

describe('plainText', () => {
  it('keeps readable text and skips text fields that hold an address', () => {
    const fields = [f.text('title', 'Title'), f.text('href', 'Link'), f.rich('body', 'Body'), f.text('mail', 'Mail')];
    const data = { title: 'Études', href: '/etudes', body: '<p>#1 des artisans</p>', mail: 'mailto:a@b.ma' };
    expect(plainText(fields, data)).toBe('Études #1 des artisans');
  });
});
