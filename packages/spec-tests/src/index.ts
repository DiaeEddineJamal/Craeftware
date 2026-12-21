/*
 * One test suite per module, written against its spec and not its code (BRIEF §2.4, DECISIONS.md
 * D61): `specSuite(spec, target)` builds Vitest tests from a module spec alone and runs them
 * against a running API of any stack, through the collection contract the back office uses
 * (`/api/admin/collections/<name>`). Express, Nest and later Spring Boot pass the same tests, so
 * they behave the same.
 */
import { TEXT_FIELD_TYPES, type Field, type ModuleSpec } from '@frescokit/schema';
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
      return { src: 'https://www.youtube.com/watch?v=spec' };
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

export function specSuite(spec: ModuleSpec, target: () => SpecTarget) {
  let t: SpecTarget;
  let schema: SchemaOut;
  const refs = new Map<string, number>();
  const ref = (collection: string) => refs.get(collection)!;
  const path = `/api/admin/collections/${spec.name}`;
  const call = async (method: string, p: string, o: { token?: string | null; body?: unknown } = {}): Promise<Res> => {
    const headers: Record<string, string> = {};
    const token = o.token === undefined ? t.adminToken : o.token;
    if (token) headers.authorization = `Bearer ${token}`;
    if (o.body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(t.base + p, {
      method,
      headers,
      body: o.body === undefined ? undefined : JSON.stringify(o.body),
    });
    const text = await res.text();
    let body: any = text;
    try {
      body = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    return { status: res.status, body };
  };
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
    const draft = await call('POST', path, { body: { ...values(schema.defaultLocale), _published: false } });
    const list = (await call('GET', path, { token: t.editorToken })).body as Record<string, unknown>[];
    expect(list.map((x) => x.id)).toContain(shown.id);
    if (spec.access.editors) return expect(list.map((x) => x.id)).toContain(draft.body.id);
    expect(list.map((x) => x.id)).not.toContain(draft.body.id);
    for (const x of list)
      expect(['id', 'slug', spec.screen.titleField]).toEqual(expect.arrayContaining(Object.keys(x)));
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
