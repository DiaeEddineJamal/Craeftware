/** What an attached file holds, read before it is sent (D201). */
import { strToU8, zipSync } from 'fflate';
import { expect, it } from 'vitest';
import { entriesOf, openDocumentOf, richTextOf, shownAs, tableOf, textOf, workbookOf } from './read-files';

const book = (sheet: string) =>
  zipSync({
    'xl/workbook.xml': strToU8(
      '<workbook><sheets><sheet name="A &amp; B" sheetId="1" r:id="rId7"/><sheet name="No" sheetId="2" state="hidden" r:id="rId8"/></sheets></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<Relationships><Relationship Id="rId7" Target="worksheets/first.xml"/><Relationship Id="rId8" Target="/xl/worksheets/second.xml"/></Relationships>',
    ),
    'xl/sharedStrings.xml': strToU8('<sst><si><t>Item</t></si><si><r><t>Fl</t></r><r><t>our</t></r></si></sst>'),
    'xl/styles.xml': strToU8(
      '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="#,##0.00\\ &quot;MAD&quot;"/></numFmts><fonts><font><sz val="11"/></font><font><b/></font></fonts><cellStyleXfs><xf numFmtId="9"/></cellStyleXfs><cellXfs><xf numFmtId="0" fontId="0"/><xf numFmtId="164" fontId="1"/><xf numFmtId="14" fontId="0"/></cellXfs></styleSheet>',
    ),
    'xl/worksheets/first.xml': strToU8(`<worksheet><sheetData>${sheet}</sheetData></worksheet>`),
    'xl/worksheets/second.xml': strToU8('<worksheet><sheetData/></worksheet>'),
  });

it('a workbook: what its cells show, at their places, with their formulas', () => {
  const [s, ...others] = workbookOf(
    book(
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>Price</t></is></c></row><row r="3"><c r="A3" t="s"><v>1</v></c><c r="B3" s="2"><v>46465</v></c><c r="C3" s="1"><f>1000+234.5</f><v>1234.5</v></c></row>',
    ),
    'en',
  );
  expect(others).toEqual([]);
  expect(s).toMatchObject({ name: 'A & B', head: ['Item', '', 'Price'] });
  // the empty second row keeps its place
  expect(s!.rows[0]!.map((c) => c.text)).toEqual(['', '', '']);
  expect(s!.rows[1]!.map((c) => c.text)).toEqual(['Flour', '03/19/2027', '1,234.50 MAD']);
  expect(s!.rows[1]![2]).toMatchObject({ number: true, bold: true, formula: '1000+234.5' });
});

it('counts the rows it does not show', () => {
  const rows = Array.from({ length: 1501 }, (_, i) => `<row><c><v>${i}</v></c></row>`).join('');
  const [s] = workbookOf(book(rows), 'en');
  expect(s!.rows).toHaveLength(1000);
  expect(s!.more).toBe(500);
});

it('numbers as their format writes them', () => {
  expect(shownAs(0.256, '0.0%', 'en')).toBe('25.6%');
  expect(shownAs(-5, '#,##0;(#,##0)', 'en')).toBe('(5)');
  expect(shownAs(12.5, '[$€-40C]#,##0.00', 'en')).toBe('€12.50');
  expect(shownAs(7, '000', 'en')).toBe('007');
  expect(shownAs(1.5, '[h]:mm', 'en')).toBe('36:00');
  expect(shownAs(0.1 + 0.2, 'General', 'en')).toBe('0.3');
});

it('texts in every writing, and bytes that are none', () => {
  expect(textOf(strToU8('é مرحبا'))).toBe('é مرحبا');
  expect(textOf(new Uint8Array([0x63, 0x61, 0x66, 0xe9]))).toBe('café');
  expect(textOf(new Uint8Array([0xff, 0xfe, 0x41, 0]))).toBe('A');
  expect(textOf(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0]))).toBeNull();
});

it('tables, archives, RTF and LibreOffice files', () => {
  expect(tableOf('Name;Price\nBread;3,5\n', false)[0]).toMatchObject({
    head: ['Name', 'Price'],
    rows: [[{ text: 'Bread' }, { text: '3,5', number: true }]],
  });
  expect(entriesOf(zipSync({ 'a/b.txt': strToU8('hello'), c: strToU8('x') }))).toEqual([
    { name: 'a/b.txt', size: 5 },
    { name: 'c', size: 1 },
  ]);
  expect(
    richTextOf(
      "{\\rtf1\\ansi\\headery708\\footery708{\\fonttbl{\\f0 Arial;}}{\\*\\generator x;}\\f0 Caf\\'e9 {\\b bold}\\par \\u1605?\\u1585? \\{x\\}}",
    ),
  ).toBe('Café bold\nمر {x}');
  const odt = zipSync({
    'content.xml': strToU8(
      '<office:document-content><office:body><office:text><text:h>Title</text:h><text:p>One<text:tab/>two &amp; three</text:p></office:text></office:body></office:document-content>',
    ),
  });
  expect(openDocumentOf(odt)).toBe('Title\nOne\ttwo & three');
});
