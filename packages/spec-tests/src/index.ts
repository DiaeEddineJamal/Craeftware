/*
 * One test suite per module, written against its spec and not its code (BRIEF §2.4, DECISIONS.md
 * D61): `specSuite(spec, target)` builds Vitest tests from a module spec alone and runs them
 * against a running API of any stack, through the collection contract the back office uses
 * (`/api/admin/collections/<name>`). Express, Nest and later Spring Boot pass the same tests, so
 * they behave the same.
 */
import { TEXT_FIELD_TYPES, type Field, type ModuleSpec } from '@craeftware/schema';
import { beforeAll, expect, it } from 'vitest';

/** A running API: its address, and the session tokens of an administrator and an editor. */
export type SpecTarget = { base: string; adminToken: string; editorToken: string };

type Res = { status: number; body: any };
type SchemaOut = { locales: { code: string }[]; defaultLocale: string; localizeByDefault: boolean };

/** A value for each field type, as the contract stores it; text values name their language. */
export function sampleValue(field: Field, locale: string, ref: (collection: string) => number): unknown {
  switch (field.type) {
    case 'text':
    case 'textarea':
      return `${field.name} (${locale})`;
    case 'richtext':
      return `<p>${field.name} (${locale})</p>`;
    case 'url':
      return 'https://example.test/spec';
    case 'date':
      return '2026-05-04';
    case 'color':
      return '#336699';
    case 'number':
      return 42;
    case 'boolean':
      return true;
    case 'image':
      return '/uploads/spec.png';
    case 'video':
      return {
        src: 'https://www.youtube.com/watch?v=spec',
        poster: '/uploads/spec.jpg',
        alt: field.name,
        playback: 'auto',
        loop: true,
      };
    case 'link':
      return { label: `${field.name} (${locale})`, href: 'https://example.test/link' };
    case 'select':
      return field.options[0]?.value;
    case 'group':
      return Object.fromEntries(field.fields.map((f) => [f.name, sampleValue(f, locale, ref)]));
    case 'list':
      return [Object.fromEntries(field.fields.map((f) => [f.name, sampleValue(f, locale, ref)]))];
    case 'reference':
      return field.multiple ? [ref(field.collection)] : ref(field.collection);
  }
}

type Call = (method: string, path: string, o?: { token?: string | null; body?: unknown }) => Promise<Res>;

const caller =
  (target: () => SpecTarget): Call =>
  async (method, path, o = {}) => {
    const t = target();
    const headers: Record<string, string> = {};
    const token = o.token === undefined ? t.adminToken : o.token;
    if (token) headers.authorization = `Bearer ${token}`;
    const form = o.body instanceof FormData ? o.body : null;
    if (o.body !== undefined && !form) headers['content-type'] = 'application/json';
    const res = await fetch(t.base + path, {
      method,
      headers,
      body: form ?? (o.body === undefined ? undefined : JSON.stringify(o.body)),
    });
    const text = await res.text();
    try {
      return { status: res.status, body: JSON.parse(text) };
    } catch {
      return { status: res.status, body: text }; // not JSON
    }
  };

export function specSuite(spec: ModuleSpec, target: () => SpecTarget) {
  let t: SpecTarget;
  let schema: SchemaOut;
  const refs = new Map<string, number>();
  const ref = (collection: string) => refs.get(collection)!;
  const path = `/api/admin/collections/${spec.name}`;
  const call = caller(target);
  const localized = (f: Field) => f.localized ?? (schema.localizeByDefault && TEXT_FIELD_TYPES.has(f.type));
  /** The module's fields with a value in one language: shared fields take the same value in every one. */
  const values = (locale: string) =>
    Object.fromEntries(
      spec.fields.map((f) => [f.name, sampleValue(f, localized(f) ? locale : schema.defaultLocale, ref)]),
    );
  const locales = () => schema.locales.map((l) => l.code);
  const create = async (locale = schema.defaultLocale) => {
    const r = await call('POST', `${path}?locale=${locale}`, { body: values(locale) });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body as { id: number } & Record<string, unknown>;
  };
  const act = async (id: number, action: 'publish' | 'unpublish' | 'discard', body: unknown = {}) =>
    call('POST', `${path}/${id}/${action}?locale=${schema.defaultLocale}`, { body });
  const read = async (id: number, locale: string) => {
    const r = await call('GET', `${path}/${id}?locale=${locale}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body;
  };

  beforeAll(async () => {
    t = target();
    schema = (await call('GET', '/api/admin/schema')).body;
    // an item in every collection the module refers to, for its references
    const targets = new Set<string>();
    const walk = (fs: readonly Field[]) =>
      fs.forEach((f) => {
        if (f.type === 'reference') targets.add(f.collection);
        if (f.type === 'list' || f.type === 'group') walk(f.fields);
      });
    walk(spec.fields);
    for (const c of targets) {
      const r = await call('POST', `/api/admin/collections/${c}`, { body: {} });
      expect(r.status, `an item in ${c}: ${JSON.stringify(r.body)}`).toBe(200);
      refs.set(c, r.body.id);
    }
  });

  it(`${spec.name}: is in the API's schema, as a collection with every field of its spec`, async () => {
    const c = (await call('GET', '/api/admin/schema')).body.collections.find((x: any) => x.name === spec.name);
    expect(c, 'the collection').toBeTruthy();
    expect(c.fields.map((f: Field) => [f.name, f.type])).toEqual(spec.fields.map((f) => [f.name, f.type]));
    expect(c.titleField).toBe(spec.screen.titleField);
  });

  it(`${spec.name}: keeps what is written, field by field`, async () => {
    const item = await create();
    expect(await read(item.id, schema.defaultLocale)).toMatchObject(values(schema.defaultLocale));
  });

  // an item is saved whole, in one language at a time, as the back office sends it
  it(`${spec.name}: keeps one value per language for its translated fields`, async () => {
    const item = await create();
    for (const l of locales().filter((x) => x !== schema.defaultLocale)) {
      const r = await call('PUT', `${path}/${item.id}?locale=${l}`, { body: values(l) });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    }
    for (const l of locales()) expect(await read(item.id, l)).toMatchObject(values(l));
  });

  it(`${spec.name}: saves a change to one field, sent with the others`, async () => {
    const item = await create();
    const [first] = spec.fields;
    const other = spec.fields.find((f) => f.type === 'text' && f.name !== first!.name) ?? first!;
    const changed = other.type === 'text' ? 'changed' : sampleValue(other, schema.defaultLocale, ref);
    const r = await call('PUT', `${path}/${item.id}?locale=${schema.defaultLocale}`, {
      body: { ...values(schema.defaultLocale), [other.name]: changed },
    });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(await read(item.id, schema.defaultLocale)).toMatchObject({
      ...values(schema.defaultLocale),
      [other.name]: changed,
    });
  });

  it(`${spec.name}: lists its items in order, and reorders them`, async () => {
    const a = await create();
    const b = await create();
    const ids = async () => ((await call('GET', path)).body as { id: number }[]).map((x) => x.id);
    const before = await ids();
    expect(before.indexOf(a.id)).toBeLessThan(before.indexOf(b.id));
    const reordered = [b.id, a.id, ...before.filter((id) => id !== a.id && id !== b.id)];
    expect((await call('POST', `${path}/reorder`, { body: { ids: reordered } })).status).toBe(200);
    expect(await ids()).toEqual(reordered);
  });

  it(`${spec.name}: duplicates an item as an unpublished copy`, async () => {
    const item = await create();
    const r = await call('POST', `${path}/${item.id}/duplicate`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.id).not.toBe(item.id);
    expect(r.body._published).toBe(false);
    const copy = await read(r.body.id, schema.defaultLocale);
    const { [spec.screen.titleField]: _title, ...rest } = values(schema.defaultLocale);
    expect(copy).toMatchObject(rest);
    expect(String(copy[spec.screen.titleField])).toContain(
      String(values(schema.defaultLocale)[spec.screen.titleField]),
    );
  });

  it(`${spec.name}: deletes an item`, async () => {
    const item = await create();
    expect((await call('DELETE', `${path}/${item.id}`)).status).toBe(200);
    expect((await call('GET', `${path}/${item.id}`)).status).toBe(404);
  });

  it(`${spec.name}: refuses a language the site doesn't have, and anyone not signed in`, async () => {
    expect((await call('GET', `${path}?locale=xx`)).body.error).toBeTruthy();
    expect((await call('GET', `${path}?locale=xx`)).status).toBe(400);
    expect((await call('GET', path, { token: null })).status).toBe(401);
    expect((await call('POST', path, { token: null, body: {} })).status).toBe(401);
  });

  const addressFields = spec.fields.filter((f) => ['url', 'image', 'video', 'link'].includes(f.type));
  if (addressFields.length)
    it(`${spec.name}: refuses an unsafe address in any field that holds one`, async () => {
      const item = await create();
      const bad = 'java\tscript:alert(1)';
      for (const f of addressFields) {
        const value = f.type === 'url' ? bad : f.type === 'link' ? { label: 'x', href: bad } : { src: bad };
        const body = { ...values(schema.defaultLocale), [f.name]: value };
        for (const [method, p] of [
          ['POST', path],
          ['PUT', `${path}/${item.id}`],
        ] as const) {
          const r = await call(method, `${p}?locale=${schema.defaultLocale}`, { body });
          expect(r.status, `${method} ${f.name}: ${JSON.stringify(r.body)}`).toBe(400);
          expect(r.body).toMatchObject({ code: 'address_refused', field: f.name });
        }
      }
    });

  it(`${spec.name}: answers malformed input with a client error`, async () => {
    const title = { [spec.screen.titleField]: 'a\u0000b' };
    for (const [method, p, body] of [
      ['GET', `${path}/99999999999999999`],
      ['GET', `${path}/99999999999999999999999`],
      ['DELETE', `${path}/99999999999999999999999`],
      ['GET', `${path}/abc`],
      ['POST', path, title],
    ] as const) {
      const r = await call(method, p, { body });
      expect(r.status, `${method} ${p}: ${JSON.stringify(r.body)}`).toBeLessThan(500);
      if (method !== 'DELETE') expect(r.status, `${method} ${p}`).toBeGreaterThanOrEqual(400);
    }
  });

  it(`${spec.name}: shows an editor without its permission the published titles only`, async () => {
    const shown = await create();
    expect((await act(shown.id, 'publish')).status).toBe(200);
    const draft = await call('POST', path, { body: values(schema.defaultLocale) });
    const list = (await call('GET', path, { token: t.editorToken })).body as Record<string, unknown>[];
    expect(list.map((x) => x.id)).toContain(shown.id);
    if (spec.access.editors) return expect(list.map((x) => x.id)).toContain(draft.body.id);
    expect(list.map((x) => x.id)).not.toContain(draft.body.id);
    for (const x of list)
      expect(['id', 'slug', spec.screen.titleField]).toEqual(expect.arrayContaining(Object.keys(x)));
  });

  const title = spec.screen.titleField;
  /** The item's title replaced, everything else as sent. */
  const titled = (text: string) => ({ ...values(schema.defaultLocale), [title]: text });
  const save = (id: number, body: unknown) => call('PUT', `${path}/${id}?locale=${schema.defaultLocale}`, { body });
  const listed = async (id: number) => {
    const r = await call('GET', `/api/public/collections/${spec.name}?locale=${schema.defaultLocale}`, { token: null });
    return (r.body as { id: number }[]).find((x) => x.id === id) as Record<string, unknown> | undefined;
  };

  it(`${spec.name}: keeps a draft of a saved item, and puts it online on publish only`, async () => {
    const item = await create();
    expect(item).toMatchObject({ _published: false, _status: { state: 'draft', publishedAt: null } });
    expect(await listed(item.id)).toBeUndefined();
    const live = await act(item.id, 'publish');
    expect(live.status, JSON.stringify(live.body)).toBe(200);
    expect(live.body).toMatchObject({ _published: true, _status: { state: 'published' } });
    const before = String((await listed(item.id))![title]);

    const saved = await save(item.id, titled('a draft'));
    expect(saved.body).toMatchObject({ [title]: 'a draft', _published: true, _status: { state: 'changed' } });
    expect(String((await listed(item.id))![title])).toBe(before);
    expect((await act(item.id, 'discard')).body).toMatchObject({ [title]: before, _status: { state: 'published' } });

    await save(item.id, titled('published'));
    expect((await act(item.id, 'publish')).body._status.state).toBe('published');
    expect(String((await listed(item.id))![title])).toBe('published');
    // typed back to what is online: no draft is left
    await save(item.id, titled('other'));
    expect((await save(item.id, titled('published'))).body._status.state).toBe('published');

    await save(item.id, titled('kept offline'));
    expect((await act(item.id, 'unpublish')).body).toMatchObject({
      [title]: 'kept offline',
      _published: false,
      _status: { state: 'offline' },
    });
    expect(await listed(item.id)).toBeUndefined();
  });

  it(`${spec.name}: takes \`_published\` as an order when it is sent`, async () => {
    const r = await call('POST', `${path}?locale=${schema.defaultLocale}`, {
      body: { ...titled('now'), _published: true },
    });
    expect(r.body).toMatchObject({ _published: true, _status: { state: 'published' } });
    expect(await listed(r.body.id)).toBeTruthy();
    const off = await save(r.body.id, { ...titled('off'), _published: false });
    expect(off.body).toMatchObject({ [title]: 'off', _published: false, _status: { state: 'offline' } });
  });

  it(`${spec.name}: warns who saves over someone else's change, unless they saw it`, async () => {
    const item = await create();
    const mine = await read(item.id, schema.defaultLocale);
    expect(mine._base).toBeTruthy();
    const first = await save(item.id, { ...titled('theirs'), _base: mine._base });
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    const second = await save(item.id, { ...titled('mine'), _base: mine._base });
    expect(second.status).toBe(409);
    expect(second.body).toMatchObject({ code: 'edit_conflict', base: first.body._base, changes: [title] });
    expect(second.body.by).toContain('@');
    expect(second.body.error).toBeTruthy();
    expect((await act(item.id, 'publish', { _base: mine._base })).status).toBe(409);
    expect((await save(item.id, { ...titled('mine'), _base: second.body.base })).status).toBe(200);
  });

  it(`${spec.name}: keeps a version of each save, with what changed, and marks the one online`, async () => {
    const item = await create();
    await save(item.id, titled('second'));
    await act(item.id, 'publish');
    const list = (await call('GET', `/api/admin/revisions/entry/${item.id}?locale=${schema.defaultLocale}`)).body;
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ changes: [title], locale: schema.defaultLocale, current: true });
    expect(list[0].published).toBeTruthy();
    const first = await call('GET', `/api/admin/revision/${list[1].id}?locale=${schema.defaultLocale}`);
    expect(first.body.data[title]).toBe(values(schema.defaultLocale)[title]);
  });

  it(`${spec.name}: says what is left to translate, and names the item on the dashboard until it is online`, async () => {
    const item = await create();
    const board = async () => (await call('GET', '/api/admin/dashboard')).body;
    const mine = (x: { kind: string; ref: string }) => x.kind === 'entry' && x.ref === String(item.id);
    expect((await board()).drafts.items.find(mine)).toMatchObject({ collection: spec.name });
    const other = locales().find((l) => l !== schema.defaultLocale);
    const texts = spec.fields.filter((f) => TEXT_FIELD_TYPES.has(f.type) && localized(f)).map((f) => f.name);
    if (other && texts.length) {
      const left = async () => {
        const r = await call('GET', `/api/admin/translations?kind=entry&collection=${spec.name}&ref=${item.id}`);
        expect(r.status, JSON.stringify(r.body)).toBe(200);
        return r.body[0].languages[other] as { missing: string[]; outdated: string[] };
      };
      expect((await left()).missing).toEqual(expect.arrayContaining(texts));
      expect((await call('PUT', `${path}/${item.id}?locale=${other}`, { body: values(other) })).status).toBe(200);
      expect(await left()).toMatchObject({ missing: [], outdated: [] });
      const again = { ...values(schema.defaultLocale), [texts[0]!]: 'changed' };
      expect((await call('PUT', `${path}/${item.id}?locale=${schema.defaultLocale}`, { body: again })).status).toBe(
        200,
      );
      expect((await left()).outdated).toEqual([texts[0]]);
    }
    expect((await act(item.id, 'publish')).status).toBe(200);
    const after = await board();
    expect(after.drafts.items.some(mine)).toBe(false);
    expect(after.recent.some(mine)).toBe(true);
  });

  it(`${spec.name}: gives a deleted item back from the bin, as it was, off the site`, async () => {
    const item = await create();
    await save(item.id, titled('from the bin'));
    await call('DELETE', `${path}/${item.id}`);
    const [first] = (await call('GET', '/api/admin/bin')).body;
    expect(first).toMatchObject({ kind: 'entry', collection: spec.name, title: 'from the bin' });
    const r = await call('POST', `/api/admin/bin/${first.id}/restore`);
    expect(r.body).toMatchObject({ collection: spec.name, id: item.id });
    expect(await read(item.id, schema.defaultLocale)).toMatchObject({ [title]: 'from the bin', _published: false });
  });

  it(`${spec.name}: lets editors in only when the spec says so`, async () => {
    const r = await call('POST', `${path}?locale=${schema.defaultLocale}`, {
      token: t.editorToken,
      body: values(schema.defaultLocale),
    });
    expect(r.status, JSON.stringify(r.body)).toBe(spec.access.editors ? 200 : 403);
  });
}

export { everyField, forEditors } from './fixtures.js';

/**
 * The page builder on a running API of any stack: a built page holding every block the site offers,
 * its header's video, an unsafe address inside an item, and a video of the media library.
 */
export function builderSuite(target: () => SpecTarget) {
  const call = caller(target);
  let page: any;
  let blocks: { type: string; fields: Field[] }[];
  const path = () => `/api/admin/custom-pages/${page.id}`;
  const section = (...column: unknown[]) => ({ layout: '1', columns: [column] });

  it('the page builder: keeps and publishes every block, item by item', async () => {
    const schema = (await call('GET', '/api/admin/schema')).body;
    blocks = schema.builder.blocks;
    const made = await call('POST', '/api/admin/custom-pages', { body: { title: 'Spec blocks', template: 'blank' } });
    expect(made.status, JSON.stringify(made.body)).toBe(200);
    page = made.body;
    const value = (f: Field) => sampleValue(f, 'fr', () => 0);
    const data = Object.fromEntries(
      blocks.map((b) => [b.type, Object.fromEntries(b.fields.map((f) => [f.name, value(f)]))]),
    );
    const video = { src: '/uploads/spec.mp4', poster: '/uploads/spec.jpg', alt: 'Spec', playback: 'auto', loop: true };
    const doc = {
      ...page.doc,
      hero: { ...page.doc.hero, style: 'image', video, align: 'center', height: 'full', overlay: 'light' },
      sections: [section(...blocks.map((b, i) => ({ id: `spec${i}`, type: b.type, data: data[b.type] })))],
    };
    const saved = await call('PUT', path(), { body: { doc } });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect((await call('POST', `${path()}/publish`, { body: {} })).status).toBe(200);
    const online = await call('GET', `/api/public/custom-pages/resolve?path=${encodeURIComponent(page.route)}`, {
      token: null,
    });
    expect(online.status, JSON.stringify(online.body)).toBe(200);
    expect(online.body.doc.hero).toMatchObject({ video, align: 'center', height: 'full', overlay: 'light' });
    const got = online.body.doc.sections[0].columns[0] as { type: string; data: unknown }[];
    expect(Object.fromEntries(got.map((b) => [b.type, b.data]))).toEqual(data);
  });

  it('the page builder: refuses an unsafe address in an item of any block', async () => {
    const lists = blocks.flatMap((b) =>
      b.fields.flatMap((f) =>
        f.type === 'list' && f.fields.some((x) => x.name === 'href' || x.type === 'link' || x.type === 'image')
          ? [{ type: b.type, list: f }]
          : [],
      ),
    );
    expect(lists.length).toBeGreaterThan(0);
    const bad = 'java\tscript:alert(1)';
    for (const { type, list } of lists) {
      const item = Object.fromEntries(
        list.fields.flatMap((f): [string, unknown][] =>
          f.type === 'link'
            ? [[f.name, { label: 'x', href: bad }]]
            : f.type === 'image'
              ? [[f.name, { src: bad }]]
              : f.name === 'href'
                ? [[f.name, bad]]
                : [],
        ),
      );
      const doc = { ...page.doc, sections: [section({ id: 'bad', type, data: { [list.name]: [{}, item] } })] };
      const r = await call('PUT', path(), { body: { doc } });
      expect(r.status, type).toBe(400);
      expect(r.body.code, type).toBe('address_refused');
    }
  });

  it('the media library: takes a video and serves it in parts', async () => {
    const bytes = new Uint8Array(4096).fill(7);
    bytes.set([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]); // an mp4's first box
    const form = new FormData();
    form.append('files', new Blob([bytes], { type: 'video/mp4' }), 'spec.mp4');
    const r = await call('POST', '/api/admin/media', { body: form });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const part = await fetch(target().base + r.body[0].url, { headers: { range: 'bytes=100-199' } });
    expect(part.status).toBe(206);
    expect(part.headers.get('content-type')).toBe('video/mp4');
    expect((await part.arrayBuffer()).byteLength).toBe(100);
  });
}
