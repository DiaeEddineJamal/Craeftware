# Plan: phase 0 (setup) and phase 1 (engine extraction)

Status: **approved 2026-12-18** and **done 2026-12-18**, with the recommended answers (see `DECISIONS.md` D6–D10, and D12–D15 for what came up while building). Privacy goes in phase 2.

Based on the Legacy code as of 2026-12-15 (`Legacy-BackEnd@93d07e3`), cloned read-only to `C:\Users\Luziv\reference\`.
The three copies of `@legacy/cms` are identical today, so lifting from the backend copy loses nothing.
The engine to lift is about 3,000 lines. The other ~4,000 lines are Legacy's own pages and collections, which stay behind.

---

## Repo layout at the end of phase 1

```
frescokit/
  package.json              npm workspaces: packages/*, apps/*, examples/*
  tsconfig.base.json        strict TS, ES2022, NodeNext
  eslint.config.js          ESLint + typescript-eslint, Prettier for formatting
  vitest.config.ts
  .github/workflows/ci.yml  typecheck, lint, tests on Postgres 17, npm audit
  CLAUDE.md                 rules from BRIEF §2.2, §4.3, §4.5 (+ ui-skills rules)
  docs/
    BRIEF.md  ARCHITECTURE.md  DECISIONS.md  ROADMAP.md
  packages/
    schema/                 @frescokit/schema   (no runtime deps; runs in Node and the browser)
    api/                    @frescokit/api      (Express engine)
  examples/
    starter/                fr / en / ar demo site + Dockerfile + .env.example
  apps/                     empty until phase 5
```

Packages build with `tsc -b` to `dist/` (JS + `.d.ts`), so a client repo can install them like any npm package.
Legacy ran raw `.ts` through `tsx`; that doesn't work for versioned packages.

---

## Phase 0: setup (4 commits)

1. Workspace skeleton: root `package.json`, `tsconfig.base.json`, `.gitignore`, `.editorconfig`, `.nvmrc` (Node 22 LTS).
2. Tooling: ESLint, Prettier and Vitest, plus the `typecheck`, `lint` and `test` scripts.
3. CI: a GitHub Actions workflow with a Postgres 17 service and `npm audit --audit-level=high` (the dependency scan).
4. Docs: `ARCHITECTURE.md`, `DECISIONS.md` (seeded with the decisions below), `ROADMAP.md` and FrescoKit's `CLAUDE.md`.

The git repo is set up locally with `origin` = `DiaeEddineJamal/Craeftware`. **No push until you say so.**

---

## Phase 1: engine extraction

### `@frescokit/schema`

| File          | What it holds                                                                                                                                                                                                                                                                                             | From Legacy                 |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| `fields.ts`   | The 15 field types and the `f.*` helpers, plus a new `localized?: boolean` option                                                                                                                                                                                                                         | `cms/types.ts`              |
| `locales.ts`  | `Locale = { code, label, dir }`, plus `resolveLocalized(value, fields, locale, fallback)`, which walks a field tree and picks one language, falling back to the default language                                                                                                                          | new                         |
| `site.ts`     | `defineSite({ name, locales, defaultLocale, localizeByDefault, pages, collections, settings, forms, builder, brand })`. Checks the definition when it starts up: duplicate slugs, references to unknown collections, an unknown default locale. It replaces the global `PAGES / COLLECTIONS / SETTINGS`.  | `cms/index.ts`              |
| `util.ts`     | `slugify` (handles Arabic, see question 3) and `withDefaults`                                                                                                                                                                                                                                             | `cms/util.ts`               |
| `builder/`    | The page-builder mechanics: sections, layouts, zones, placements, routes, `cleanDoc` and the form block with `checkForm`. **The site provides the block library, colours, hero styles, text styles, templates and reserved routes**, and there's a small neutral default set (text, image, button, form). | `cms/custom-pages.ts`       |
| `messages.ts` | Form validation messages in fr / en / ar                                                                                                                                                                                                                                                                  | new (Legacy is French only) |

**Localized storage:** a localized value is stored inline in the JSONB as `{ fr, en, ar }`.
A plain string found where a localized value is expected is read as the default language.
So switching a field to `localized` later doesn't need a data migration.

### `@frescokit/api`

`createApi(site, options)` returns `{ app, migrate(), seed(), close() }`. It doesn't listen on a port itself; the client's `server.ts` does that.

`options`: `databaseUrl` or a `pg.Pool`, `jwtSecret`, `storage` (adapter), `mailer`, `corsOrigins`, `trustProxy`, `otp`, `lockout`, `brand` for the OTP email.
Nothing is read from global `process.env` inside the engine. Reading the environment is a separate `configFromEnv()` helper.
It keeps Legacy's rule: refuse to start with a weak `JWT_SECRET`.

Legacy's 770-line `server.ts` is split into route modules:

```
src/
  create-api.ts      wires everything together
  config.ts          configFromEnv(), weak-secret check
  db/                pool, q/one helpers, numbered SQL migrations + frescokit_migrations table
  http/              async handler, error handler (generic message + reference ID), locale from ?locale= / Accept-Language
  i18n/              API messages in fr / en / ar (Legacy's French strings become the fr catalogue)
  security/          rbac (permissions derived from the site), audit, lockout, sanitize, upload checks, rate limits
  storage/           StorageAdapter interface + LocalDiskStorage
  mail/              mailer + OTP email (uses the site's brand, not Legacy's)
  routes/            auth, public, pages, revisions, collections, settings, media,
                     submissions, users, roles, logs, custom-pages, page-blocks, forms, health
```

Behaviour carried over unchanged: OTP sign-in, lockout, roles and permissions, the activity log with CSV export, sanitising, helmet, upload content checks, submission rate limits and honeypot, revisions with restore, reset to design content, duplicate and reorder, placements and search.

What changes from Legacy:

- The public API resolves content to one language, with fallback to the default.
- The admin API returns the raw `{ fr, en, ar }` values.
- Submission types, search labels and reserved routes come from the site.
- Uploads go through the storage adapter.

### `examples/starter`

A small fr / en / ar site: a home page (hero and an about section), a "news" collection, the site, header and footer settings, and a contact form.
It also has `server.ts`, a `Dockerfile`, `.env.example` and a documented `/api/health` check.

### Tests

- **schema:** unit tests for the field helpers, `defineSite` checks, locale resolution and fallback, slugify, `withDefaults`, `cleanDoc`, `routeProblem` and `checkForm` in all three languages.
- **api smoke test** against a real Postgres, using the starter site:
  - migrate and seed
  - sign in with an OTP (a fake mailer captures the code), lockout after repeated failures
  - an editor is refused the settings
  - edit a page: a revision is created and restore works
  - public page in `ar` with a missing translation falls back to `fr`
  - collection CRUD and reorder
  - an upload whose content doesn't match its declared type is rejected
  - a submission with the honeypot filled is dropped
  - the activity log records all of it
  - the health check answers

### Phase 1 commits (each one passes typecheck and tests)

5. schema: field model, helpers, util
6. schema: locales, localized fields and fallback
7. schema: `defineSite` and its checks
8. schema: page-builder core with site-provided blocks and form messages
9. api: config, db, migrations, `createApi`, health, error handling, test harness with Postgres
10. api: auth, OTP, lockout, rbac, audit
11. api: pages, settings, revisions, public locale resolution
12. api: collections
13. api: media and storage adapter
14. api: submissions, forms, users, roles, logs and CSV exports
15. api: custom pages, page blocks, placements, search
16. examples/starter, Dockerfile and the end-to-end smoke test
17. docs: ARCHITECTURE, DECISIONS and ROADMAP brought up to date

---

## Choices I'm making (veto any of them)

- **Express 5**, not Legacy's Express 4. Async errors are handled natively, so Legacy's `h()` wrapper goes away. The route code barely changes.
- **Numbered SQL migrations** replace Legacy's `CREATE TABLE IF NOT EXISTS`. Module upgrades (§2.3) need schema changes applied in order, exactly once.
- **The database pool is created by `createApi`**, not at import time. This allows one engine per process in tests, and no crash on import without `DATABASE_URL`.
- **Rate limits and the lockout "ghost" counters stay in memory**, as in Legacy, marked `TODO(frescokit)`. Several instances behind a load balancer (festival on-sale days) will need Redis or Postgres for these later.
- **Phosphor / UI stack:** not touched in phase 1; there's no UI yet.

## Questions for Luzi

1. **Postgres for the tests.** Docker and `psql` aren't installed on this machine. Options:
   - (a) the `embedded-postgres` npm package, which downloads a real Postgres binary for local tests, with CI using a Postgres service container (recommended);
   - (b) install Docker Desktop;
   - (c) point the tests at a Neon dev branch.
2. **Git identity.** The global git config is the work account (`djamal-g9`). Which name and email should commits to the personal `FrescoKit` repo use? I'll set them for this repo only.
3. **Arabic slugs.** `slugify` currently drops Arabic letters, so an Arabic-only title gives an empty slug. Options:
   - (a) keep Arabic letters in the URL (browsers show them natively, search engines index them), falling back to the item's ID (recommended);
   - (b) transliterate to Latin letters, which is lossy and approximate.

   The slug itself is shared across languages and taken from the default-language title.

4. **Custom pages per language** (§5): a custom page row gets a `locale` and its own route, and the language versions are linked by a shared `translation_group` ID. OK?
5. **Privacy 09-08:** phase 2 or 3?

## Deliberately not in phase 1

These get `TODO(frescokit)` notes and are listed in `ROADMAP.md`:

- **Hooks API:** phase 4. The route modules are shaped so hooks slot in later.
- **Privacy 09-08** (consent, retention, export or erase one person's data): the brief lists it as a core module, but Legacy doesn't have it, so it's new work. I propose phase 2 or 3. Your call.
- **S3 / R2 storage:** only the interface plus local disk for now. S3 comes when a client deploys with it.
- **CMI payments, leads:** business modules, later.
