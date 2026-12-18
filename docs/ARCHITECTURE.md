# Architecture

This document describes what exists in the repo today. For where it's going, see `BRIEF.md` and `ROADMAP.md`. For why things are the way they are, see `DECISIONS.md`.

## Layout

```
packages/
  schema/    @frescokit/schema  the content model: fields, defineSite, languages, page-builder core
  api/       @frescokit/api     the Express engine: createApi(site, options)
examples/
  starter/   a small fr / en / ar site built on both packages (server, Dockerfile, smoke test)
clients/
  legacy/       client one: Legacy rebuilt on FrescoKit (site definition, server, tests, copies of Legacy's apps)
apps/        the FrescoKit platform UI (phase 5)
docs/        BRIEF, ARCHITECTURE, DECISIONS, ROADMAP
```

Each package builds with `tsc -b` to `dist/`. Workspace packages export a `source` condition, so Vitest and the typecheck of tests read the TypeScript sources directly.

## @frescokit/schema

Stack-neutral and free of I/O: it runs in the API, the back office and the site.

| File                 | What                                                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `fields.ts`          | The 15 field types, the `f.*` helpers, labels (`Label` = a string or a per-language map).                                |
| `locales.ts`         | Languages: which fields are localized, `normalizeFields` (to store), `resolveFields` (to read), `negotiateLocale`.       |
| `site.ts`            | `defineSite()`: validates a site definition (pages, collections, settings, forms, brand, languages) and returns lookups. |
| `messages.ts`        | `createTranslate`: message catalogues with fallback to English.                                                          |
| `privacy.ts`         | Privacy settings for forms and the site (law 09-08), their checks, the sensitive-field check.                            |
| `util.ts`, `text.ts` | Unicode `slugify`, `withDefaults`, plain text and search normalization.                                                  |
| `builder/`           | The page builder: block, layout and template definitions, document cleaning, routes, form blocks.                        |

A **site definition** is everything client-specific: pages (with sections of fields), collections, settings documents, form types, brand and languages. Nothing client-specific lives in the packages.

### Languages

- Localized values are stored inline as `{ fr, en, ar }` maps (D5). A plain value counts as the default language.
- Text, textarea and rich-text fields are localized by default (`localizeByDefault`); any field can opt in or out with `localized`. A link's label is localized, its address is shared (D14).
- Reading resolves one language with fallback: requested → default → any language that has a value.
- Slugs keep Arabic letters and fall back to the ID (D6). Custom pages are one row per language with a `translation_group` (D7).

## @frescokit/api

`createApi(site, options)` returns `{ app, db, migrate(), seed(), flush(), close() }`. There is no global state and no `process.env` in the engine (D4); `configFromEnv()` builds options for a client's server.

```
src/
  index.ts          createApi: wiring, helmet, CORS, body limits, routers, error handler
  config.ts env.ts  options, defaults, secret check; options from environment variables
  db.ts             pg pool wrapper (parameterised queries only)
  migrations.ts     numbered migrations under an advisory lock; refuses non-UTF8 databases (D13)
  http.ts           request context, translated errors, auth guards, CSV
  messages.ts       every API message in fr / en / ar
  content.ts        read settings and pages with defaults, revisions, store/resolve helpers
  storage.ts        storage adapter; local disk implementation
  mail.ts           mailer interface; SMTP implementation
  security/         rbac, audit log, lockout, OTP, rate limits, sanitising, upload checks
  privacy.ts        form notices, consent proof, retention at creation, builder-form warnings
  purge.ts          retention: settle, purge (delete, legal holds, activity log), erase one person
  routes/           auth, content (admin), public, media, submissions, custom-pages, team, privacy
```

`createApi` also returns `purge(now?)`, which a client's server runs at start and once a day.

### Routes

| Prefix        | Who                    | What                                                                                                                 |
| ------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `/api/health` | anyone                 | database reachable                                                                                                   |
| `/api/auth`   | anyone / signed in     | login, e-mailed code verify and resend, me, profile, password                                                        |
| `/api/public` | the site               | bootstrap, pages, collections, search, custom pages, submissions, builder forms, form notices, unsubscribe           |
| `/api/admin`  | signed in, per section | schema, stats, settings, pages, revisions, collections, media, submissions, custom pages, page blocks, personal data |
| `/api/admin`  | superadmin             | users, roles, activity log                                                                                           |
| `/uploads`    | anyone                 | media on local disk, with a sandboxing CSP                                                                           |

Public reads return one language (`?locale=`, then Accept-Language, then the default) with `Content-Language` and `Vary: Accept-Language`, and say the text direction. Admin reads return the stored per-language maps; admin writes go through `normalizeFields` and the HTML sanitiser.

### Database

Tables (migration 001): `admins`, `roles`, `settings`, `pages`, `entries`, `media`, `submissions`, `revisions`, `audit_logs`, `login_challenges`, `custom_pages`, `custom_page_previews`, `page_blocks`, plus `frescokit_migrations`. Content documents are JSONB.

Migration 002 (privacy) adds to `submissions` the language, the person (`subject`, the e-mail), the consent and prospection proofs, `retain_until`, `held_until`, `anonymised_at` and an unsubscribe token, and creates `suppressions` (hashed unsubscribed addresses) and `privacy_requests` (the rights-request register).

### Privacy (law 09-08, D21)

Every form declares its privacy settings in the site definition: purpose, legal basis, recipients, CNDP receipt, retention, consent and prospection texts. `defineSite` refuses a site with forms and no controller, a form field that looks sensitive (national ID, health, religion…) without a CNDP authorisation, and a form type named `form` (kept for page-builder forms, which take their settings from `privacy.builderForms`).

- **Notice:** `GET /api/public/forms/:type/notice` gives the site everything to show next to a form (art. 5), with a version hash of the consent text.
- **Consent:** a consent-based form is refused without `consent: true`; the proof (time, language, text, version) is stored with the answers. Only declared fields are kept.
- **Retention:** `retain_until` is set at creation and moved when the clock is the last change or a status. `purge()` deletes what has expired, or keeps only the reference and the held fields during a legal hold, and clears then deletes old activity-log rows.
- **Rights:** `/api/admin/privacy/subject` finds, exports and erases one person’s data, and `PATCH /api/admin/submissions/:id` corrects an answer; `/api/admin/privacy/requests` is the register of requests with due dates; `/api/admin/privacy/register` lists every processing for the CNDP. All need the `privacy` permission and are written to the activity log with the address masked.
- **Unsubscribe:** newsletters and prospection carry a token; `POST /api/public/unsubscribe/:token` erases or stops them and remembers the hashed address.

### Security

Lifted from Legacy and kept: no fallback JWT secret, sessions reloaded on every request (role changes apply at once), e-mailed sign-in codes (hashed, single use, attempt and resend limits), account lockout (also for unknown e-mails), permissions per section derived from the site, an activity log of every write and sign-in, allowlist HTML sanitising, uploads checked by magic bytes with SVG script detection and a sandboxing CSP, flood limits and a honeypot on public forms, generic 500s with a reference in the log. New: CSV exports defuse formulas, and messages follow the user's language (D15).

## Tests

`npm test` runs Vitest with two projects. `schema` is pure unit tests. `api` starts a real Postgres for the run (embedded locally, the CI service container when `TEST_DATABASE_URL` is set, D9); each test file creates its own UTF8 database and an engine on a random port, and talks to it over HTTP. The starter's smoke test runs the compiled `examples/starter/dist/server.js` as its own process. `clients/legacy/test` checks Legacy's site definition and its API end to end; `compare.test.ts` also compares the answers with a local copy of Legacy's own backend when `LEGACY_BACKEND_DIR` is set (never in CI, D18).

## examples/starter

A site definition in French, English and Arabic (home and contact pages, news, site / header / footer settings, contact form), `server.ts` (environment options, migrate, first administrator, graceful stop), `.env.example` and a `Dockerfile` that builds from the repository root.

## clients/legacy

Legacy rebuilt as FrescoKit's first client (D16). Nothing here goes into a `@frescokit/*` package.

- `src/site/`: the site definition, written from Legacy's `@legacy/cms`: 21 pages, 7 collections, 3 settings groups, 17 page-builder blocks, the forms and their privacy settings. French only (D19).
- `src/server.ts`, `.env.example`, `Dockerfile`: like the starter's. `src/import-assets.ts` puts Legacy's design images in the media library.
- `front/`, `backoffice/`: copies of Legacy's Next.js site and back office with the patches listed in `PLAN-phase-2.md` §1 (D18, D24). Local only: never pushed to Legacy's repositories, and kept out of lint, the build and CI.
