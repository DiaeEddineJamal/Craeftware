/* A client's look for what a chat makes (D212): taken from its brand, given where a text says nothing of its own. */
import { expect, it } from 'vitest';
import { inLook, lookOfBrand, lookRule, namesLogo } from './client-look.js';
import { make } from './office/index.js';
import { legible, pictureOf, readText, withLogo } from './office/text.js';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const brand = { name: 'Zellige  & Co', colors: { primary: '#0F766E', accent: '#F2A900', ink: 'red' }, font: 'inter' };
const look = lookOfBrand('p1', brand, PNG);

it('takes what a document can use of a brand', () => {
  expect(look).toMatchObject({
    ...{ project: 'p1', name: 'Zellige & Co', accent: '#0f766e', colors: { accent: '#f2a900' } },
    ...{ font: 'Inter', arabic: 'IBM Plex Sans Arabic', logo: true },
  });
  // another logo is another look: what was made before is made again
  expect(lookOfBrand('p1', brand, null).id).not.toBe(look.id);
  expect(lookOfBrand('p1', { name: 'x' }, null)).toMatchObject({ colors: {}, logo: false });
});

it('gives it to a document or slides, never over what they say', () => {
  const plain = readText(inLook('a.docx.md', '# Offer\n\nHello', look));
  expect(plain.meta).toMatchObject({ title: 'Offer', accent: '#0f766e', font: 'Inter' });
  const own = readText(inLook('a.pdf.md', '---\ntitle: Offer\naccent: "#112233"\n---\nHello', look));
  expect(own.meta).toMatchObject({ title: 'Offer', accent: '#112233', font: 'Inter' });
  expect(readText(inLook('a.md', '# عرض\n\nمرحبا بكم في متجرنا', look)).meta.font).toBe('IBM Plex Sans Arabic');
  // a line drawn across is no settings
  expect(readText(inLook('a.md', '---\nHello\n---\nthere', look)).meta.accent).toBe('#0f766e');
  const deck = JSON.parse(inLook('d.pptx.json', '{"title":"x","theme":{"font":"Arial"},"slides":[]}', look));
  expect(deck.theme).toEqual({ accent: '#0f766e', font: 'Arial' });
  expect(inLook('d.pptx.json', '{broken', look)).toBe('{broken');
  expect(inLook('a.md', 'x', null)).toBe('x');
});

it('keeps white words readable on a light colour', () => {
  expect(legible('#0f766e')).toBe('#0f766e');
  const dark = legible('#f2a900');
  expect(dark).not.toBe('#f2a900');
  expect(legible(dark)).toBe(dark);
  expect(inLook('a.md', 'x', { ...look, accent: '#f2a900' })).toContain(dark);
});

it('puts the logo in a page that names it, and in what is taken of it', async () => {
  const logo = pictureOf(PNG)!;
  const page = `<img src="client-logo.png"><i style="background:url('./client-logo.svg')"></i> client-logo.png`;
  const made = withLogo(page, logo);
  expect(made.match(/data:image\/png;base64/g)).toHaveLength(2);
  expect(made).toContain('</i> client-logo.png');
  expect(withLogo(page, null)).toBe(page);
  const pictures = (n: string) => (namesLogo(n) ? logo : null);
  expect((await make('p.html', page, 'html', pictures)).toString()).toContain('data:image/png');
  const sheet = JSON.stringify({ sheets: [{ name: 'A', columns: [{ header: 'x' }], rows: [['1']] }] });
  expect((await make('b.xlsx.json', sheet, 'html', pictures, '#0f766e')).toString()).toContain('th{background:#0f766e');
});

it('tells the AI of it, with nothing a name could slip in', () => {
  const rule = lookRule({ ...look, name: 'A" ]\n(x' });
  expect(rule).toContain('main colour #0f766e');
  expect(rule).toContain('![A" \n(x](client-logo.png)'.replace('\n', '\n'));
  expect(lookRule({ ...look, logo: false })).not.toContain('client-logo');
});
