/*
 * Importing a site built on Legacy's engine (PLAN-phase-9 §5, DECISIONS.md D89–D92).
 *
 * `importLegacyEngine` makes a Craeftware project (Express) from a copy of the site's backend: the
 * site's content model (packages/cms/src) is copied as it was into custom/site/model, and a
 * generated custom/site/index.ts assembles it with `defineSite`. What needs a person is marked
 * TODO(import) there and listed in IMPORT.md: the generated files are a draft, the client's.
 *
 * `importLegacyData` copies the content of a copy of the site's database into the new project's
 * empty database (never production, D90), through the project's own build and vendored engine.
 */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { CliError, REPO, type Manifest } from './core.js';
import { create, projectName } from './create.js';

/* ---------- the site definition */

/** The model's folder in a Legacy-engine backend. */
const MODEL = path.join('packages', 'cms', 'src');

/**
 * Relative imports with the `.js` a Craeftware project's TypeScript (NodeNext) needs: `./types`
 * becomes `./types.js`, a folder `./collections` becomes `./collections/index.js`.
 */
export function withJsExtensions(source: string, file: string): string {
  const dir = path.dirname(file);
  return source.replace(
    /(\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"]*)\2/g,
    (m, lead: string, q: string, spec: string) => {
      if (/\.(js|json|mjs|cjs)$/.test(spec)) return m;
      const abs = path.resolve(dir, spec);
      if (fs.existsSync(`${abs}.ts`) || fs.existsSync(`${abs}.tsx`)) return `${lead}${q}${spec}.js${q}`;
      if (fs.existsSync(path.join(abs, 'index.ts'))) return `${lead}${q}${spec}/index.js${q}`;
      return m;
    },
  );
}

function copyModel(from: string, to: string) {
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, e.name);
    const dest = path.join(to, e.name);
    if (e.isDirectory()) {
      fs.mkdirSync(dest, { recursive: true });
      copyModel(src, dest);
    } else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) {
      fs.writeFileSync(dest, withJsExtensions(fs.readFileSync(src, 'utf8'), src));
    }
  }
}

/** Text fields that usually hold an address, a slug, a date…: one value whatever the language. */
const SHARED_TEXT = ['href', 'link', 'url', 'slug', 'anchor', 'email', 'phone', 'date', 'time', 'year', 'price'];

const indexSource = (name: string, hasBuilder: boolean) => `/*
 * Imported from a site built on Legacy's engine (\`craeftware import\`, DECISIONS.md D91). The site's
 * own content model is in ./model, as it was. This file assembles it for Craeftware; it is a draft
 * and it is yours: finish the TODO(import) points (IMPORT.md lists them).
 */
import { defineSite, type CollectionDef, type Field, type PageDef, type SettingsDef } from '@craeftware/schema';
import * as model from './model/index.js';
${hasBuilder ? "import { builder } from './builder.js';\n" : ''}
// TODO(import): the site's languages. It was built in one language: French is assumed.
const locales = [{ code: 'fr', label: 'Français', dir: 'ltr' as const }];

// TODO(import): text fields that keep one value whatever the language (an address, a slug, a
// date…). The usual names are listed; add the site's own.
const SHARED_TEXT = new Set(${JSON.stringify(SHARED_TEXT)});
const shareText = (fields: Field[]): Field[] =>
  fields.map((x) => {
    if (x.type === 'group' || x.type === 'list') return { ...x, fields: shareText(x.fields) };
    if ((x.type === 'text' || x.type === 'textarea') && SHARED_TEXT.has(x.name)) return { ...x, localized: false };
    return x;
  });

const m = model as Record<string, any>;
/** Pages that are a shared layout (an article, a member…) take no added sections. */
const canHaveBlocks = (slug: string): boolean => (typeof m.canHaveBlocks === 'function' ? m.canHaveBlocks(slug) : true);

const pages = (m.PAGES as PageDef[]).map((p) => ({
  ...p,
  blocks: canHaveBlocks(p.slug),
  sections: p.sections.map((s) => ({ ...s, fields: shareText(s.fields) })),
}));
// TODO(import): how each collection shows in the site search (searchLabel, excerptFields, hrefField).
const collections = (m.COLLECTIONS as CollectionDef[]).map((c) => ({ ...c, fields: shareText(c.fields) }));
// TODO(import): settings are public (the site reads them); make private the ones it doesn't need.
const settings = ((m.SETTINGS ?? []) as SettingsDef[]).map((s) => ({ ...s, public: true, fields: shareText(s.fields) }));

export const site = defineSite({
  name: ${JSON.stringify(name)},
  locales,
  defaultLocale: 'fr',
  // TODO(import): the brand (colours, logo, font) for the back office and the e-mails.
  brand: { name: ${JSON.stringify(name)} },
  pages,
  collections,
  settings,
${hasBuilder ? '  builder,\n' : ''}  // TODO(import): the site's forms and its privacy settings (law 09-08): the data controller, each
  // form's purpose, legal basis, retention and consent text. See core/HOOKS.md and the starter.
});
`;

const builderSource = () => `/*
 * The page builder of the imported site, from its own model (./model/custom-pages.ts): blocks,
 * layouts, colours, hero styles, text styles and templates. A draft, yours: finish the
 * TODO(import) points (IMPORT.md).
 */
import type { BuilderConfig } from '@craeftware/schema';
import * as cp from './model/custom-pages.js';

const m = cp as Record<string, any>;
const options = (list: any) =>
  Array.isArray(list) ? list.map((o: any) => (typeof o === 'string' ? { value: o, label: o } : o)) : undefined;

export const builder: BuilderConfig = {
  // TODO(import): the form block is left out until the site's privacy settings say how page forms
  // treat answers (law 09-08); then remove this filter.
  // TODO(import): icons are Phosphor names in Craeftware's back office; the site's may be others.
  blocks: (m.BLOCKS ?? []).filter((b: any) => b.type !== 'form'),
  categories: options(m.BLOCK_CATEGORIES),
  layouts: m.LAYOUTS,
  sectionBackgrounds: m.SECTION_BG,
  sectionSpacing: m.SECTION_SPACE,
  heroStyles: m.HERO_STYLES,
  textStyle: m.TEXT_STYLE_PARTS
    ? {
        parts: m.TEXT_STYLE_PARTS,
        fonts: m.TEXT_FONTS,
        sizes: m.TEXT_SIZES,
        weights: m.TEXT_WEIGHTS,
        aligns: m.TEXT_ALIGNS,
        colors: m.TEXT_COLORS,
      }
    : undefined,
  templates: m.TEMPLATES,
  reservedSegments: m.RESERVED_SEGMENTS,
  // TODO(import): where the site shows an unsaved new page (docs/preview-protocol.md).
};
`;

const guideSource = (name: string, from: string, hasBuilder: boolean, assets: boolean) => `# Importing ${name}

Made by \`craeftware import --from-legacy-engine\` (DECISIONS.md D91) from \`${from}\`. This file is yours: delete it once the import is finished.

## 1. Finish the site definition

\`custom/site/model/\` is the site's content model as it was (only its imports got \`.js\`). \`custom/site/index.ts\`${hasBuilder ? ' and `custom/site/builder.ts`' : ''} assemble it for Craeftware and are marked \`TODO(import)\` where a person must decide:

- the languages (French is assumed);
- the text fields that keep one value in every language;
- how collections show in the site search;
- which settings the public site reads;
- the brand (colours, logo, font) for the back office and the e-mails;
- the forms and the privacy settings (law 09-08): without them the site's forms receive nothing${hasBuilder ? ', and the page builder has no form block' : ''};${hasBuilder ? '\n- the page builder: block icons, and where the site previews an unsaved page;' : ''}
- left / right values: Craeftware's own blocks use start / end (CLAUDE.md); the site's keep theirs, which its front end reads.

## 2. Build and check it

\`\`\`
npm install
npm run build
\`\`\`

## 3. Copy the content

Only from a **copy** of the site's database, restored from a dump its owner gave you: never production (D90). Into an empty database, from Craeftware:

\`\`\`
craeftware import-data <this folder> --from <copy's URL> --into <new database URL> --uploads <copy of the uploads folder>
\`\`\`

It copies settings, pages, entries, media and their files, new pages and the sections added to pages, the team and its roles, form answers and revisions, then writes \`IMPORT-REPORT.md\`.${assets ? '\n\nThe backend also has `design/assets/`: images the site seeded its default content with. They are in the uploads of a site that ran its setup; copy them too if the report lists missing files.' : ''}

## 4. Then

\`npm start\`, sign in with an imported administrator, and go through the site with its front end pointed at this API.
`;

export type LegacyImport = { root: string; manifest: Manifest; todo: string[] };

/** `craeftware import --from-legacy-engine <backend> <folder>`: the project, without its data. */
export async function importLegacyEngine(o: {
  from: string;
  folder: string;
  name?: string;
  git?: boolean;
}): Promise<LegacyImport> {
  const backend = path.resolve(o.from);
  const modelDir = path.join(backend, MODEL);
  if (!fs.existsSync(path.join(modelDir, 'index.ts')))
    throw new CliError(`${backend} is not a Legacy-engine backend: no ${MODEL.split(path.sep).join('/')}/index.ts.`);
  // the backend's package.json names the API ('api'), not the site: the folder's name unless given
  const name = o.name ?? projectName(o.folder);
  const hasBuilder = fs.existsSync(path.join(modelDir, 'custom-pages.ts'));

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-import-'));
  try {
    const site = path.join(tmp, 'site');
    fs.mkdirSync(path.join(site, 'model'), { recursive: true });
    copyModel(modelDir, path.join(site, 'model'));
    fs.writeFileSync(path.join(site, 'index.ts'), indexSource(name, hasBuilder));
    if (hasBuilder) fs.writeFileSync(path.join(site, 'builder.ts'), builderSource());
    const { root, manifest } = await create(o.folder, {
      from: site,
      stacks: { backend: 'express', frontend: 'by-hand' },
      git: o.git,
    });
    fs.writeFileSync(
      path.join(root, 'IMPORT.md'),
      guideSource(name, backend, hasBuilder, fs.existsSync(path.join(backend, 'design', 'assets'))),
    );
    const todo = ['index.ts', 'builder.ts']
      .filter((f) => fs.existsSync(path.join(root, 'custom', 'site', f)))
      .flatMap((f) =>
        fs
          .readFileSync(path.join(root, 'custom', 'site', f), 'utf8')
          .split('\n')
          .filter((l) => l.includes('// TODO(import):'))
          .map((l) => `custom/site/${f}: ${l.replace(/.*TODO\(import\):\s*/, '').trim()}`),
      );
    return { root, manifest, todo };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/* ---------- the data */

export type DataReport = {
  rows: Record<string, number>;
  files: { copied: number; missing: string[] };
  notes: string[];
};

type Pg = {
  query<T = any>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  connect(): Promise<void>;
  end(): Promise<void>;
};

/** What the import refuses to write over: a database that already has content. */
const CONTENT_TABLES = ['admins', 'settings', 'pages', 'entries', 'media', 'submissions', 'custom_pages'];

/** Legacy's keys in page-builder form answers, and Craeftware's (DECISIONS.md D13). */
const ANSWER_KEYS: Record<string, string> = { formulaire: 'form', consentement: 'consent' };

const EMAIL_KEY = /^(e-?mail|courriel)$/i;

/**
 * The copy itself, run in its own Node process (import-data-main.ts) so the project's engine and
 * site load as the project runs them. The project must be installed and built: its site
 * definition and its vendored engine create the tables (migrations, roles) before the rows are
 * copied.
 */
export async function runImportData(o: {
  project: string;
  from: string;
  into: string;
  uploads?: string;
  /** Where the project keeps uploads (its UPLOAD_DIR). Default `<project>/uploads`. */
  uploadDir?: string;
}): Promise<DataReport> {
  const root = path.resolve(o.project);
  const built = path.join(root, 'dist', 'custom', 'site', 'index.js');
  if (!fs.existsSync(built))
    throw new CliError(`${root} is not built: run \`npm install\` and \`npm run build\` first.`);
  const req = createRequire(path.join(root, 'package.json'));
  // the project's vendored engine, as built (not its sources, which a test runner may prefer)
  const apiPkg = path.join(root, 'node_modules', '@craeftware', 'api');
  const entry = JSON.parse(fs.readFileSync(path.join(apiPkg, 'package.json'), 'utf8')).exports['.'].default;
  const api = await import(pathToFileURL(path.join(apiPkg, entry)).href);
  const pg = (await import(pathToFileURL(req.resolve('pg')).href)).default;
  const { site } = await import(pathToFileURL(built).href);

  // the tables, as the project's own engine makes them
  const engine = api.createApi(site, {
    databaseUrl: o.into,
    jwtSecret: crypto.randomBytes(48).toString('base64url'),
    // only the tables are needed: nothing is sent, nobody signs in
    otp: { enabled: false },
    logger: { log: () => {}, warn: () => {}, error: () => {} },
  });
  try {
    await engine.migrate();
  } finally {
    await engine.close();
  }

  const source: Pg = new pg.Client({ connectionString: o.from });
  const target: Pg = new pg.Client({ connectionString: o.into });
  await source.connect();
  await target.connect();
  const report: DataReport = { rows: {}, files: { copied: 0, missing: [] }, notes: [] };
  try {
    for (const t of CONTENT_TABLES) {
      const n = await target.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${t}`);
      if (n.rows[0]!.n > 0)
        throw new CliError(`The new database already has content (${t}): the import needs an empty one.`);
    }
    // read the copy in one read-only snapshot
    await source.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const cols = async (table: string): Promise<Set<string>> =>
      new Set(
        (
          await source.query<{ c: string }>(
            "SELECT column_name AS c FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1",
            [table],
          )
        ).rows.map((r) => r.c),
      );
    const read = async (table: string): Promise<any[]> => {
      if (!(await cols(table)).size) {
        report.notes.push(`${table}: not in the copy, nothing to import.`);
        return [];
      }
      return (await source.query(`SELECT * FROM ${table}`)).rows;
    };
    const defaultLocale: string = site.defaultLocale;

    await target.query('BEGIN');
    /** Insert rows, keeping their IDs (entries refer to each other by ID). */
    const insert = async (table: string, rows: Record<string, unknown>[]) => {
      for (const r of rows) {
        const keys = Object.keys(r);
        await target.query(
          `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})`,
          keys.map((k) => {
            const v = r[k];
            return v !== null && typeof v === 'object' && !(v instanceof Date) ? JSON.stringify(v) : v;
          }),
        );
      }
      report.rows[table] = (report.rows[table] ?? 0) + rows.length;
    };
    const pick = (r: any, keys: string[]) => Object.fromEntries(keys.filter((k) => k in r).map((k) => [k, r[k]]));

    // the team: the engine made its built-in roles; the site's own roles come along
    const roles = await read('roles');
    const builtIn = new Set((await target.query<{ key: string }>('SELECT key FROM roles')).rows.map((r) => r.key));
    await insert(
      'roles',
      roles
        .filter((r) => !builtIn.has(r.key))
        .map((r) => pick(r, ['key', 'label', 'description', 'rank', 'permissions', 'updated_at', 'updated_by'])),
    );
    if (roles.some((r) => builtIn.has(r.key)))
      report.notes.push(
        "Built-in roles keep Craeftware's permissions for this site; the copy's versions of them were not imported.",
      );
    await insert(
      'admins',
      (await read('admins')).map((r) =>
        pick(r, [
          'id',
          'email',
          'name',
          'password_hash',
          'role',
          'failed_logins',
          'locked_until',
          'last_failed_at',
          'created_at',
        ]),
      ),
    );

    // content
    await insert(
      'settings',
      (await read('settings')).map((r) => pick(r, ['key', 'data', 'updated_at', 'updated_by'])),
    );
    await insert(
      'pages',
      (await read('pages')).map((r) => pick(r, ['slug', 'data', 'seo', 'updated_at', 'updated_by'])),
    );
    const entries = await read('entries');
    await insert(
      'entries',
      entries.map((r) =>
        pick(r, ['id', 'collection', 'slug', 'data', 'sort', 'published', 'created_at', 'updated_at', 'updated_by']),
      ),
    );
    const unknown = new Set(entries.map((r) => r.collection).filter((c: string) => !site.collection(c)));
    if (unknown.size) report.notes.push(`Entries of collections the site doesn't define: ${[...unknown].join(', ')}.`);
    await insert(
      'revisions',
      (await read('revisions')).map((r) => pick(r, ['id', 'kind', 'ref', 'data', 'created_at', 'created_by'])),
    );

    // media, and their files
    const media = await read('media');
    await insert(
      'media',
      media.map((r) => ({
        ...pick(r, ['id', 'filename', 'original_name', 'mime', 'size', 'url', 'alt', 'folder', 'created_at']),
        storage_key: r.storage_key ?? r.filename,
      })),
    );
    if (o.uploads) {
      const dest = o.uploadDir ?? path.join(root, 'uploads');
      fs.mkdirSync(dest, { recursive: true });
      for (const r of media) {
        const file = path.basename(String(r.storage_key ?? r.filename));
        const from = path.join(o.uploads, file);
        if (fs.existsSync(from)) {
          fs.copyFileSync(from, path.join(dest, file));
          report.files.copied++;
        } else report.files.missing.push(file);
      }
    } else if (media.length)
      report.notes.push('No --uploads folder given: the media rows are copied, not their files.');

    // new pages and the sections added to pages: in the site's default language
    await insert(
      'custom_pages',
      (await read('custom_pages')).map((r) => ({
        ...pick(r, [
          'id',
          'route',
          'title',
          'published',
          'doc',
          'placements',
          'created_at',
          'created_by',
          'updated_at',
          'updated_by',
        ]),
        locale: r.locale ?? defaultLocale,
        translation_group: r.translation_group ?? crypto.randomUUID(),
      })),
    );
    await insert(
      'page_blocks',
      (await read('page_blocks')).map((r) => ({
        ...pick(r, ['slug', 'sections', 'updated_at', 'updated_by']),
        locale: r.locale ?? defaultLocale,
      })),
    );

    // form answers: Craeftware's keys, who they are about, and the consent the old site recorded
    const answers = await read('submissions');
    await insert(
      'submissions',
      answers.map((r) => {
        const data = Object.fromEntries(
          Object.entries((r.data ?? {}) as Record<string, unknown>).map(([k, v]) => [ANSWER_KEYS[k] ?? k, v]),
        );
        const email = Object.entries(data).find(([k, v]) => EMAIL_KEY.test(k) && typeof v === 'string' && v.trim());
        const consented = data.consent === true;
        return {
          ...pick(r, ['id', 'status', 'created_at']),
          type: ANSWER_KEYS[r.type] ?? r.type,
          data,
          locale: r.locale ?? defaultLocale,
          subject: r.subject ?? (email ? String(email[1]).trim().toLowerCase() : null),
          consent:
            r.consent ??
            (consented
              ? { at: new Date(r.created_at).toISOString(), locale: defaultLocale, version: 'import', text: '' }
              : null),
          updated_at: r.updated_at ?? r.created_at,
        };
      }),
    );
    const types = [...new Set(answers.map((r) => ANSWER_KEYS[r.type] ?? r.type))].filter(
      (t) => t !== 'form' && !site.forms?.some((f: any) => f.type === t),
    );
    if (types.length)
      report.notes.push(
        `Form answers of types the site doesn't define yet (they are kept, but no retention applies until it does): ${types.join(', ')}.`,
      );
    if (answers.length)
      report.notes.push(
        "Imported answers have no retention date yet: it starts once the forms' privacy settings are set (IMPORT.md).",
      );

    // what the old site showed is what is published: the rest was a draft there
    for (const t of ['pages', 'settings', 'page_blocks'])
      await target.query(`UPDATE ${t} SET published_at = updated_at`);
    for (const t of ['entries', 'custom_pages'])
      await target.query(`UPDATE ${t} SET published_at = updated_at WHERE published`);

    // the IDs go on from the highest imported one
    for (const t of ['admins', 'entries', 'media', 'revisions', 'custom_pages', 'submissions'])
      await target.query(
        `SELECT setval(pg_get_serial_sequence('${t}', 'id'), GREATEST((SELECT max(id) FROM ${t}), 1), (SELECT max(id) FROM ${t}) IS NOT NULL)`,
      );
    await target.query('COMMIT');
    await source.query('ROLLBACK');
  } catch (e) {
    await target.query('ROLLBACK').catch(() => {});
    await source.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    await source.end();
    await target.end();
  }
  fs.writeFileSync(path.join(root, 'IMPORT-REPORT.md'), reportSource(report));
  return report;
}

export type ImportDataOptions = Parameters<typeof runImportData>[0];

/**
 * `craeftware import-data <project> --from <copy's URL> --into <new URL> [--uploads <folder>]`: the
 * copy, in a child process. The database addresses go in its environment, not its arguments
 * (they hold passwords).
 */
export async function importLegacyData(o: ImportDataOptions): Promise<DataReport> {
  const main = path.join(REPO, 'packages', 'cli', 'dist', 'import-data-main.js');
  if (!fs.existsSync(main)) throw new CliError('Craeftware is not built: run `npm run build` in Craeftware first.');
  const child = spawn(process.execPath, [main], {
    cwd: path.resolve(o.project),
    env: { ...process.env, CRAEFTWARE_IMPORT: JSON.stringify(o) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (err += d));
  const code = await new Promise<number | null>((r) => child.on('exit', r));
  if (code === 0) return JSON.parse(out) as DataReport;
  throw code === 2 ? new CliError(err.trim()) : new Error(`The import failed:\n${err.trim()}`);
}

const reportSource = (r: DataReport) => `# Import report

Written by \`craeftware import-data\` (DECISIONS.md D92). Yours: delete it once checked.

## Rows

| Table | Rows |
| ----- | ---- |
${Object.entries(r.rows)
  .map(([t, n]) => `| ${t} | ${n} |`)
  .join('\n')}

## Files

${r.files.copied} copied.${r.files.missing.length ? ` Missing in the uploads folder: ${r.files.missing.join(', ')}.` : ''}

## To look at

${r.notes.length ? r.notes.map((n) => `- ${n}`).join('\n') : 'Nothing.'}
`;
