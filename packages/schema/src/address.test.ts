import { describe, expect, it } from 'vitest';
import { addressProblems, cleanAddresses, isSafeAddress } from './address.js';
import { f } from './fields.js';

describe('isSafeAddress', () => {
  it('accepts web, mail and phone addresses, paths and anchors', () => {
    for (const a of [
      '',
      'https://example.test/a?b=c:d#e',
      'HTTP://EXAMPLE.TEST',
      ' https://example.test ',
      'mailto:a@example.test?subject=Bonjour: un titre',
      'tel:+212 5 22 00 00 00',
      '/contact',
      '/a:b',
      '/recherche?q=a:b&copy=1',
      '#haut',
      '?page=2',
      'contact',
      'www.example.test/page',
      '/الأخبار',
      '/uploads/a (1).png',
    ])
      expect(isSafeAddress(a), a).toBe(true);
  });

  it('refuses every other scheme, however it is written, and addresses that leave the site in disguise', () => {
    for (const a of [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      '  javascript:alert(1)',
      '\u0001javascript:alert(1)',
      'java\tscript:alert(1)',
      'java\r\nscript:alert(1)',
      'javascript\u0000:alert(1)',
      '\u00a0javascript:alert(1)',
      '\u200bjavascript:alert(1)',
      '\ufeffjavascript:alert(1)',
      'java&#115;cript:alert(1)',
      'java&#x73cript:alert(1)',
      'javascript&colon;alert(1)',
      'java&Tab;script:alert(1)',
      'java&NewLine;script&#58alert(1)',
      '&#0000106avascript:alert(1)',
      'vbscript:msgbox(1)',
      'data:text/html,<script>alert(1)</script>',
      'data:image/svg+xml;base64,AAAA',
      'blob:https://example.test/1',
      'file:///etc/passwd',
      'ftp://example.test',
      'view-source:https://example.test',
      '//evil.test/a',
      '\\\\evil.test',
      '/\\evil.test',
      '/\t/evil.test',
      ' //evil.test',
      '&#47;/evil.test',
      '&sol;&sol;evil.test',
    ])
      expect(isSafeAddress(a), JSON.stringify(a)).toBe(false);
  });
});

describe('addresses in a document', () => {
  const BAD = 'javascript:alert(1)';
  const fields = [
    f.text('title', { fr: 'Titre', en: 'Title' }),
    f.url('site', 'Site', { localized: true }),
    f.image('photo', 'Photo'),
    f.video('clip', 'Clip'),
    f.link('cta', 'Bouton'),
    f.rich('body', 'Body'),
    f.list('items', 'Éléments', [f.text('href', 'Lien', { localized: false }), f.text('label', 'Libellé')]),
    f.group('box', 'Box', [f.url('more', 'More')]),
    f.text('ctaLink', 'CTA', { localized: false }),
    f.text('facebook', 'Facebook', { localized: false }),
  ];
  const doc = {
    title: { fr: 'Note : javascript: les bases', en: 'JavaScript: the basics' },
    site: { fr: 'https://ok.test', en: BAD },
    photo: { src: BAD, alt: 'x' },
    clip: { src: 'https://ok.test/v.mp4', poster: BAD },
    cta: { label: { fr: 'Aller' }, href: BAD },
    body: '<p>ok</p>',
    items: [
      { href: '/ok', label: 'a:b' },
      { href: BAD, label: 'x' },
    ],
    box: { more: BAD, unknown: { href: BAD } },
    ctaLink: BAD,
    facebook: BAD,
  };

  it('finds every one, whatever the kind of field', () => {
    expect(addressProblems(fields, doc).map((p) => p.path)).toEqual([
      'site.en',
      'photo.src',
      'clip.poster',
      'cta.href',
      'items.1.href',
      'box.more',
      'box.unknown.href',
      'ctaLink',
      'facebook',
    ]);
    expect(addressProblems(fields, { photo: BAD, clip: BAD, cta: BAD }).map((p) => p.path)).toEqual([
      'photo',
      'clip',
      'cta',
    ]);
  });

  it('finds one wrapped in a list, which a page would write as text', () => {
    for (const v of [[BAD], [[BAD]], { fr: [BAD] }]) {
      for (const data of [{ cta: { href: v } }, { photo: v }, { photo: { src: v } }, { site: v }, { ctaLink: v }]) {
        expect(addressProblems(fields, data).length, JSON.stringify(data)).toBe(1);
        expect(JSON.stringify(cleanAddresses(fields, data))).not.toContain('javascript');
      }
    }
    expect(addressProblems(fields, { cta: { href: { x: { y: { href: [BAD] } } } } })).toHaveLength(1);
  });

  it('empties them and touches nothing else', () => {
    const out = cleanAddresses(fields, doc);
    expect(addressProblems(fields, out)).toEqual([]);
    expect(out).toMatchObject({
      title: doc.title,
      site: { fr: 'https://ok.test', en: '' },
      photo: { src: '', alt: 'x' },
      clip: { src: 'https://ok.test/v.mp4', poster: '' },
      cta: { label: { fr: 'Aller' }, href: '' },
      items: [doc.items[0], { href: '', label: 'x' }],
    });
    const poster = { poster: { src: '/a.png', alt: 'Note: the front' }, link: { label: 'a:b', href: '/a' } };
    expect(cleanAddresses(fields, poster)).toEqual(poster);
    const good = { title: 'x', photo: { src: '/uploads/a.png' }, n: null, d: 3 };
    expect(cleanAddresses(fields, good)).toEqual(good);
  });
});
