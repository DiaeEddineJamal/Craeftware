import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApi } from './helpers.js';

let env: Awaited<ReturnType<typeof startApi>>;
let owner: string;
beforeAll(async () => {
  env = await startApi({ options: { submissions: { perIp: 12, global: 100, windowMs: 60_000 } } });
  owner = await env.login();
});
afterAll(() => env.close());

const formBlock = {
  id: 'f1',
  type: 'form',
  data: {
    name: 'Inscription',
    consent: true,
    fields: [
      { label: 'Nom', type: 'text', required: true },
      { label: 'E-mail', type: 'email', required: true },
    ],
  },
};
const sectionWith = (block: unknown) => ({ layout: 'one', columns: [[block]] });

describe('custom pages, one route per language', () => {
  let fr: any;

  it('creates a page from a template, in the default language', async () => {
    const r = await env.req('POST', '/api/admin/custom-pages', {
      token: owner,
      body: { title: 'Notre équipe', template: 'article' },
    });
    expect(r.status).toBe(200);
    fr = r.body;
    expect(fr).toMatchObject({ locale: 'fr', route: '/notre-equipe', published: false });
    expect(fr.doc.hero.title).toBe('Notre équipe');
  });

  it('adds an Arabic translation with an Arabic route, starting from a copy', async () => {
    const r = await env.req('POST', '/api/admin/custom-pages', {
      token: owner,
      body: { title: 'فريقنا', locale: 'ar', translationOf: fr.id },
    });
    expect(r.body).toMatchObject({ locale: 'ar', route: '/فريقنا', translationGroup: fr.translationGroup });
    expect(r.body.doc.sections.length).toBe(fr.doc.sections.length);
    const again = await env.req('POST', '/api/admin/custom-pages', {
      token: owner,
      body: { title: 'x', locale: 'ar', translationOf: fr.id },
      headers: { 'accept-language': 'en' },
    });
    expect(again.body.error).toBe('This page already exists in this language.');
    await env.req('PUT', `/api/admin/custom-pages/${r.body.id}`, { token: owner, body: { published: true } });
    await env.req('PUT', `/api/admin/custom-pages/${fr.id}`, { token: owner, body: { published: true } });

    const pub = await env.req('GET', `/api/public/custom-pages/resolve?path=${encodeURIComponent('/فريقنا/')}`);
    expect(pub.status).toBe(200);
    expect(pub.body).toMatchObject({ locale: 'ar', dir: 'rtl', title: 'فريقنا' });
    expect(pub.body.translations).toEqual([{ locale: 'fr', route: '/notre-equipe', title: 'Notre équipe' }]);
  });

  it('refuses taken and reserved routes, in the editor language', async () => {
    const taken = await env.req('POST', '/api/admin/custom-pages', {
      token: owner,
      body: { title: 'Autre', route: '/notre-equipe' },
      headers: { 'accept-language': 'ar' },
    });
    expect(taken.status).toBe(400);
    expect(taken.body).toMatchObject({
      field: 'route',
      error: 'العنوان /notre-equipe مستخدم بالفعل في الصفحة «Notre équipe».',
    });
    const reserved = await env.req('GET', '/api/admin/custom-pages/check-route?route=/news/x', { token: owner });
    expect(reserved.body.problem).toMatch(/\/news/);
    const api = await env.req('GET', '/api/admin/custom-pages/check-route?route=/api', { token: owner });
    expect(api.body.problem).toBeTruthy();
  });

  it('merges menu links of published pages of the same language into the header', async () => {
    const placements = [
      { kind: 'header', label: 'Équipe', position: 'end' },
      { kind: 'footer', column: 'Infos', label: '', position: 'start' },
    ];
    expect(
      (await env.req('PUT', `/api/admin/custom-pages/${fr.id}`, { token: owner, body: { placements } })).status,
    ).toBe(200);
    expect((await env.req('POST', `/api/admin/custom-pages/${fr.id}/publish`, { token: owner })).status).toBe(200);
    const b = await env.req('GET', '/api/public/bootstrap?locale=fr');
    expect(b.body.settings.header.nav.map((x: any) => x.label)).toEqual(['Actualités', 'Équipe']);
    expect(b.body.settings.footer.columns[0].links).toEqual([{ label: 'Notre équipe', href: '/notre-equipe' }]);
    const ar = await env.req('GET', '/api/public/bootstrap?locale=ar');
    expect(ar.body.settings.header.nav.map((x: any) => x.href)).not.toContain('/notre-equipe');
  });

  it('offers link targets: site pages that have an address, then new pages', async () => {
    const r = await env.req('GET', '/api/admin/custom-pages/targets?locale=fr', {
      token: owner,
      headers: { 'accept-language': 'fr' },
    });
    const routes = r.body.pages.map((p: any) => p.route);
    expect(routes).toContain('/about');
    expect(routes).not.toContain('/search'); // a page without blocks is a layout or a flow
    expect(r.body.pages.find((p: any) => p.id === fr.id).group).toBe('Nouvelles pages');
  });

  it('needs the header permission to change menu links', async () => {
    const editor = await env.userWithRole('editor', owner);
    const r = await env.req('PUT', `/api/admin/custom-pages/${fr.id}`, {
      token: editor.token,
      body: { placements: [] },
      headers: { 'accept-language': 'fr' },
    });
    expect(r.status).toBe(403);
    expect(r.body.error).toBe('Pour modifier ces liens, il faut aussi la permission « En-tête & menu ».');
    // other changes stay possible
    expect(
      (await env.req('PUT', `/api/admin/custom-pages/${fr.id}`, { token: editor.token, body: { title: 'Équipe' } }))
        .status,
    ).toBe(200);
  });

  it('duplicates with a fresh route and translation group, unpublished', async () => {
    const r = await env.req('POST', `/api/admin/custom-pages/${fr.id}/duplicate`, { token: owner });
    expect(r.body).toMatchObject({ route: '/notre-equipe-copie', published: false, placements: [] });
    expect(r.body.translationGroup).not.toBe(fr.translationGroup);
  });

  it('previews an unsaved page', async () => {
    const p = await env.req('POST', '/api/admin/preview', {
      token: owner,
      body: {
        kind: 'custom-page',
        title: 'Essai',
        locale: 'ar',
        doc: { hero: { title: '<b>x</b><script>1</script>' } },
      },
    });
    const r = await env.req('GET', `/api/public/custom-pages/preview/${p.body.token}`);
    expect(r.body).toMatchObject({ title: 'Essai', dir: 'rtl', doc: { hero: { title: '<b>x</b>' } } });
    expect((await env.req('GET', '/api/public/custom-pages/preview/nope')).status).toBe(404);
  });
});

describe('forms', () => {
  it('accepts declared submission types only, with e-mail checks and a honeypot', async () => {
    expect((await env.req('POST', '/api/public/submissions/nope', { body: {} })).status).toBe(400);
    expect((await env.req('POST', '/api/public/submissions/contact', { body: { email: 'bad' } })).status).toBe(400);
    const ok = await env.req('POST', '/api/public/submissions/contact', {
      body: { email: 'A@Example.test', message: 'Salam', consent: true },
    });
    expect(ok.body).toMatchObject({ ok: true, ref: expect.stringMatching(/^CON-[0-9A-F]{6}$/) });
    const bot = await env.req('POST', '/api/public/submissions/contact', {
      body: { email: 'b@example.test', website: 'x' },
    });
    expect(bot.body).toEqual({ ok: true });
    const bad = await env.req('POST', '/api/public/submissions/contact', { body: { _sneaky: 1 } });
    expect(bad.status).toBe(400);
  });

  it("names the sender in the activity log with the form's sender fields", async () => {
    await env.req('POST', '/api/public/submissions/membership', {
      body: { prenom: 'Salma', nom: 'Idrissi', email: 'salma@example.test' },
    });
    const list = await env.req('GET', '/api/admin/submissions?type=membership', { token: owner });
    await env.req('PATCH', `/api/admin/submissions/${list.body[0].id}`, { token: owner, body: { status: 'read' } });
    const logs = await env.req('GET', '/api/admin/logs?section=submissions', { token: owner });
    expect(logs.body.items[0].target_label).toBe('Salma Idrissi');
  });

  it('records a newsletter e-mail once', async () => {
    await env.req('POST', '/api/public/submissions/newsletter', { body: { email: 'n@example.test', consent: true } });
    await env.req('POST', '/api/public/submissions/newsletter', { body: { email: 'N@example.test ', consent: true } });
    const list = await env.req('GET', '/api/admin/submissions?type=newsletter', { token: owner });
    expect(list.body).toHaveLength(1);
  });

  it('receives a builder form placed in an Arabic page block, with its fields only', async () => {
    const put = await env.req('PUT', '/api/admin/page-blocks/about?locale=ar', {
      token: owner,
      body: { sections: [sectionWith(formBlock)] },
    });
    expect(put.body).toMatchObject({ slug: 'about', locale: 'ar' });
    await env.req('POST', '/api/admin/pages/about/publish', { token: owner });
    // the French version of the page has no blocks
    expect((await env.req('GET', '/api/public/pages/about?locale=fr')).body.data._blocks).toBeUndefined();
    expect((await env.req('GET', '/api/public/pages/about?locale=ar')).body.data._blocks).toHaveLength(1);

    const where = { page: 'page:about:ar' };
    const missing = await env.req('POST', '/api/public/forms/f1', {
      body: { ...where, values: {} },
      headers: { 'accept-language': 'ar' },
    });
    expect(missing.status).toBe(400);
    expect(missing.body.error).toBe('يرجى التحقق من الحقول المشار إليها.');
    expect(Object.keys(missing.body.fields).sort()).toEqual(['_consent', 'email', 'nom']);

    const ok = await env.req('POST', '/api/public/forms/f1', {
      body: { ...where, values: { nom: 'سارة', email: 'sara@example.test', extra: 'dropped' }, consent: true },
    });
    expect(ok.body.ref).toMatch(/^FRM-/);
    const subs = await env.req('GET', '/api/admin/submissions?type=form', { token: owner });
    expect(subs.body[0].data).toMatchObject({
      form: 'Inscription',
      page: '/about',
      locale: 'ar',
      nom: 'سارة',
    });
    expect(subs.body[0].data.extra).toBeUndefined();
    expect(subs.body[0]).toMatchObject({
      locale: 'ar',
      subject: 'sara@example.test',
      consent: { locale: 'ar', version: expect.any(String), text: expect.any(String) },
    });
    expect(subs.body[0].retain_until).toBeTruthy();

    expect((await env.req('POST', '/api/public/forms/zz', { body: where })).status).toBe(404);
    expect(
      (await env.req('PUT', '/api/admin/page-blocks/search', { token: owner, body: { sections: [] } })).status,
    ).toBe(404);
  });

  it('exports CSV without letting a spreadsheet run formulas', async () => {
    await env.req('POST', '/api/public/submissions/contact', {
      body: { email: 'c@example.test', message: '=HYPERLINK("http://x")', consent: true },
    });
    const r = await env.req('GET', '/api/admin/submissions.csv?type=contact', {
      token: owner,
      headers: { 'accept-language': 'en' },
    });
    expect(r.headers.get('content-type')).toMatch(/text\/csv/);
    expect(r.body.startsWith('"date";"status"')).toBe(true);
    expect(r.body).toContain(`"'=HYPERLINK(""http://x"")"`);
  });

  it('limits submissions per IP', async () => {
    // the earlier tests in this file used part of the budget of 12
    let last = 0;
    for (let i = 0; i < 13 && last !== 429; i++)
      last = (await env.req('POST', '/api/public/submissions/contact', { body: { email: `r${i}@example.test` } }))
        .status;
    expect(last).toBe(429);
  });
});

describe('ready-made pages and their blocks', () => {
  const create = async (template: string, locale: string, title: string) => {
    const r = await env.req('POST', '/api/admin/custom-pages', { token: owner, body: { title, template, locale } });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body;
  };

  it('offers them with the blocks they are made of', async () => {
    const { builder } = (await env.req('GET', '/api/admin/schema', { token: owner })).body;
    const faq = builder.templates.find((x: any) => x.key === 'faq');
    expect(faq).toMatchObject({ header: true, outline: [[['faq']], [['heading'], ['form']]] });
    expect(builder.templates.find((x: any) => x.key === 'home').header).toBe(false);
  });

  it('makes a page in its own language, and publishes it with every item', async () => {
    const page = await create('home', 'ar', 'بداية');
    expect(JSON.stringify(page.doc)).toContain('خدماتنا');
    const items = [
      { question: 'أين؟', answer: '<p onclick="x()">فاس</p><script>1</script>' },
      { question: 'متى؟', answer: 'غدا' },
    ];
    const doc = {
      ...page.doc,
      hero: {
        ...page.doc.hero,
        style: 'image',
        video: { src: '/uploads/a.mp4', poster: '/uploads/a.jpg', loop: true },
      },
      sections: [sectionWith({ id: 'q1', type: 'faq', data: { items, firstOpen: true } })],
    };
    const saved = await env.req('PUT', `/api/admin/custom-pages/${page.id}`, { token: owner, body: { doc } });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    await env.req('POST', `/api/admin/custom-pages/${page.id}/publish`, { token: owner, body: {} });
    const pub = await env.req('GET', `/api/public/custom-pages/resolve?path=${encodeURIComponent(page.route)}`);
    expect(pub.body.doc.hero.video).toEqual({ src: '/uploads/a.mp4', poster: '/uploads/a.jpg', loop: true });
    expect(pub.body.doc.sections[0].columns[0][0].data).toEqual({
      items: [{ question: 'أين؟', answer: '<p>فاس</p>' }, items[1]],
      firstOpen: true,
    });
    // the history says what changed
    const versions = await env.req('GET', `/api/admin/revisions/custom-page/${page.id}`, { token: owner });
    expect(versions.body[0].changes).toEqual(expect.arrayContaining(['hero.video', 'sections']));
  });

  it('refuses an unsafe address inside an item, and names it', async () => {
    const page = await create('blank', 'fr', 'Adresses');
    const save = (block: unknown) =>
      env.req('PUT', `/api/admin/custom-pages/${page.id}`, {
        token: owner,
        headers: { 'accept-language': 'fr' },
        body: { doc: { ...page.doc, sections: [sectionWith(block)] } },
      });
    const bad = 'javascript:alert(1)';
    const cards = await save({ id: 'c', type: 'cards', data: { items: [{ link: { label: 'x', href: bad } }] } });
    expect(cards.status).toBe(400);
    expect(cards.body.error).toContain('Cartes › Cartes › Lien');
    const map = await save({ id: 'm', type: 'map', data: { embed: bad } });
    expect(map.body.error).toContain('Carte et adresse › Carte à afficher');
    expect(
      (await save({ id: 'm', type: 'map', data: { embed: 'https://www.google.com/maps/embed?pb=1' } })).status,
    ).toBe(200);
  });
});

describe('media', () => {
  const png = Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6300010000050001',
    'hex',
  );
  const upload = (name: string, type: string, data: Buffer | string) => {
    const form = new FormData();
    form.append('files', new Blob([typeof data === 'string' ? data : new Uint8Array(data)], { type }), name);
    return env.req('POST', '/api/admin/media', { token: owner, form });
  };

  it('stores an image and serves it with safe headers', async () => {
    const r = await upload('Café logo.png', 'image/png', png);
    expect(r.status).toBe(200);
    expect(r.body[0]).toMatchObject({
      original_name: 'Café logo.png',
      mime: 'image/png',
      url: expect.stringMatching(/^\/uploads\/cafe-logo-[0-9a-f]{8}\.png$/),
    });
    const file = await fetch(env.base + r.body[0].url);
    expect(file.status).toBe(200);
    expect(file.headers.get('content-security-policy')).toMatch(/sandbox/);
    expect(file.headers.get('x-content-type-options')).toBe('nosniff');
    expect((await env.req('DELETE', `/api/admin/media/${r.body[0].id}`, { token: owner })).status).toBe(200);
    expect((await fetch(env.base + r.body[0].url)).status).toBe(404);
  });

  it('stores a video and serves it in parts, so it can be moved forward, on any site', async () => {
    const box = Buffer.from('000000186674797069736f6d0000020069736f6d69736f32', 'hex');
    const mp4 = Buffer.concat([box, Buffer.alloc(5000, 7)]);
    const webm = Buffer.concat([Buffer.from('1a45dfa3', 'hex'), Buffer.alloc(100)]);
    const r = await upload('Visite de l’atelier.mp4', 'video/mp4', mp4);
    expect(r.status).toBe(200);
    expect(r.body[0]).toMatchObject({ mime: 'video/mp4', url: expect.stringMatching(/\.mp4$/) });
    expect((await upload('a.webm', 'video/webm', webm)).status).toBe(200);
    // a web page renamed to look like one
    expect((await upload('b.mp4', 'video/mp4', '<html></html>')).status).toBe(400);

    const url = env.base + r.body[0].url;
    const whole = await fetch(url);
    expect(whole.headers.get('content-type')).toBe('video/mp4');
    expect(whole.headers.get('accept-ranges')).toBe('bytes');
    // the client's site is on another address
    expect(whole.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
    const part = await fetch(url, { headers: { range: 'bytes=1000-1999' } });
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe(`bytes 1000-1999/${mp4.length}`);
    expect((await part.arrayBuffer()).byteLength).toBe(1000);

    const videos = await env.req('GET', '/api/admin/media?kind=video', { token: owner });
    expect(videos.body.map((m: any) => m.mime).sort()).toEqual(['video/mp4', 'video/webm']);
    for (const m of videos.body) await env.req('DELETE', `/api/admin/media/${m.id}`, { token: owner });
  });

  it('rejects a file whose content does not match its type, and unsafe SVG', async () => {
    const fake = await upload('x.png', 'image/png', '<html><script>alert(1)</script></html>');
    expect(fake.status).toBe(400);
    expect(fake.body.error).toBe('« x.png » : le contenu du fichier ne correspond pas à son format.');
    const svg = await upload(
      'logo.svg',
      'image/svg+xml',
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>',
    );
    expect(svg.status).toBe(400);
    expect((await upload('x.html', 'text/html', '<p>')).status).toBe(400);
    expect((await env.req('GET', '/api/admin/media', { token: owner })).body).toHaveLength(0);
  });
});

describe('team and activity log', () => {
  it('keeps a superadmin: no demoting or deleting yourself', async () => {
    const me = (await env.req('GET', '/api/auth/me', { token: owner })).body.admin;
    expect(
      (await env.req('PATCH', `/api/admin/users/${me.id}`, { token: owner, body: { role: 'editor' } })).status,
    ).toBe(400);
    expect((await env.req('DELETE', `/api/admin/users/${me.id}`, { token: owner })).status).toBe(400);
    expect(
      (await env.req('PUT', '/api/admin/roles/superadmin', { token: owner, body: { permissions: [] } })).status,
    ).toBe(400);
  });

  it('logs content changes and exports the log', async () => {
    await env.api.flush();
    const logs = await env.req('GET', '/api/admin/logs?section=pages', { token: owner });
    expect(logs.body.items.map((x: any) => x.action)).toEqual(
      expect.arrayContaining(['cpage.create', 'cpage.translate', 'page.blocks']),
    );
    const facets = await env.req('GET', '/api/admin/logs-facets', { token: owner });
    expect(facets.body.total).toBeGreaterThan(0);
    const csv = await env.req('GET', '/api/admin/logs.csv', { token: owner, headers: { 'accept-language': 'ar' } });
    expect(csv.body.startsWith('"التاريخ"')).toBe(true);
  });
});
