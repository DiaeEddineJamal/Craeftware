# Architecture

This document describes what exists in the repo today. For where it's going, see `BRIEF.md` and `ROADMAP.md`. For why things are the way they are, see `DECISIONS.md`.

## Layout

```
packages/
  schema/    @frescokit/schema  the content model: fields, defineSite, languages, page-builder core
  api/       @frescokit/api     the Express engine: createApi(site, options)
  admin/     @frescokit/admin   the back office: a React app built once, served by the API at /admin
  cli/       @frescokit/cli     frescokit create / check / upgrade: generates and upgrades client projects
  ui/        @frescokit/ui      the UI layer the back office and the platform share (never published)
  spec-tests/ @frescokit/spec-tests  one test suite per module, from its spec, for every stack (test code only)
examples/
  starter/   a small fr / en / ar site built on both packages (server, Dockerfile, smoke test)
clients/
  legacy/       client one: Legacy rebuilt on FrescoKit (site definition, server, tests, copies of Legacy's apps)
apps/
  platform/  the FrescoKit platform: a local app driving @frescokit/cli (npm run platform)
modules/     FrescoKit's shared modules, promoted from a project (module.json, slot.ts); made on the first promote
docs/        BRIEF, ARCHITECTURE, DECISIONS, ROADMAP, preview-protocol
e2e/         end-to-end tests of the back office and the platform (Playwright)
```

Each package builds with `tsc -b` to `dist/`, and `@frescokit/admin` with Vite (`npm run build` does both). Workspace packages export a `source` condition, so Vitest and the typecheck of tests read the TypeScript sources directly.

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

### Modules (D51–D56)

A module is a JSON `ModuleSpec` (`spec: 1`, name, version, labels, fields, back-office screen, optional route, `access.editors`, `shared` when it came from FrescoKit), nothing in it tied to a stack. `checkModuleSpec` checks one; `withModules(site, specs)` makes each a collection (marked with `module`, and `editors: false` when editors don't see it) and defines the site again, so every site rule still applies.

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
  hooks.ts          the client's hooks around saves and its /api/custom routes (D40, D43, docs/hooks.md)
```

`createApi` also returns `purge(now?)`, which a client's server runs at start and once a day.

### Routes

| Prefix        | Who                    | What                                                                                                                 |
| ------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `/api/health` | anyone                 | `{ ok, db, version, modules? }`: 503 when the database or a Spring Boot project's Java side doesn't answer (D84)     |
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

Lifted from Legacy and kept: no fallback JWT secret, sessions reloaded on every request (role changes apply at once), e-mailed sign-in codes (hashed, single use, attempt and resend limits), account lockout (also for unknown e-mails), permissions per section derived from the site, an activity log of every write and sign-in, allowlist HTML sanitising, uploads checked by magic bytes with SVG script detection and a sandboxing CSP, flood limits and a honeypot on public forms, generic 500s with a reference in the log. New: CSV exports defuse formulas, and messages follow the user's language (D15). The back office's session is an httpOnly `__Host-` cookie (`SameSite=Strict`), and every write made with it must come from the API's own address or an allowed origin (D28); bearer tokens still work for scripts. `/admin` has its own CSP: scripts from this address only, the client's site allowed in frames for previews, never framed itself.

## Tests

`npm test` runs Vitest with four projects: `schema`, `api`, `admin` and `cli`. `schema` is pure unit tests. `api` starts a real Postgres for the run (embedded locally, the CI service container when `TEST_DATABASE_URL` is set, D9); each test file creates its own UTF8 database and an engine on a random port, and talks to it over HTTP. The starter's smoke test runs the compiled `examples/starter/dist/server.js` as its own process. `clients/legacy/test` checks Legacy's site definition and its API end to end; `compare.test.ts` also compares the answers with a local copy of Legacy's own backend when `LEGACY_BACKEND_DIR` is set (never in CI, D18). The `admin` project runs the back office's component tests (happy-dom, Testing Library).

`npm run e2e` runs Playwright against the starter and the built back office (`e2e/serve.mjs`: a fresh database, sign-in codes written to a file): sign-in, editing in Arabic, the mirrored interface, collections, the builder, personal data, and an axe accessibility check. Locally it uses the installed Edge; CI installs Chromium (D32).

## @frescokit/spec-tests

Test code only (D61): `specSuite(spec, target)` builds Vitest tests from a module spec alone and runs them against a running API through the collection contract (schema, round trip of every field type, languages, saving, order, copies, deletion, refusals, editors' access). Its fixtures (`everyField`, `forEditors`) run on the Express engine in process (`packages/api/test/spec-suite.test.ts`), on a host app built on `engine` (`engine.test.ts`), and on the starter generated on Express, on Nest and on Spring Boot (`packages/cli/test/projects.test.ts`; Spring Boot when a JDK is there).

## @frescokit/admin

The back office (DECISIONS.md D27): React 19, Vite, Tailwind 4, on beUI's components (motion, no Radix underneath), copied with the shadcn registry CLI into `src/ui/motion/` and `src/lib/` and edited there (Phosphor icons, motion within BRIEF §4.3, logical sides); screens import a thin layer of ours in `src/ui/*.tsx`. ReUI's badge in `src/ui/reui/`; Radix only for the rich-text link popover (D36, D37). It is built once into static files and set up at run time from `GET /api/admin/schema` (the site definition, its `siteUrl` and brand), so one build serves every client and every back-end stack.

```
src/
  app/      router (data router, under /admin), shell (sidebar from the schema and permissions,
            breadcrumbs, Ctrl+K palette), session (cookie), dashboard, branding
  api/      client (same address, interface language, lost-session event), schema, downloads
  i18n/     the interface in fr / en / ar (D29); <html lang dir> mirrors the whole interface
  theme/    tokens (styles.css), dark mode, the brand colour as the accent with checked contrast
  ui/       base components (shadcn / Radix), loader (thinking-orbs), segmented control
  fields/   one editor per field type, language direction and default-language hints, rich text (Tiptap)
  media/    library grid, upload, picker, focus point
  builder/  document operations, outline canvas, live canvas (docs/preview-protocol.md), inspector
  screens/  sign-in, account, pages and settings (DocEditor), collections, media, submissions,
            personal data, team, activity log, new pages, blocks added to site pages
```

- **Editing one language at a time** (D17): every editor reads and saves with `?locale=`, shows the content language's direction on translated fields and the default language's text as a hint; `?lang=` keeps the choice in the address.
- **Safety while editing**: Ctrl+S, a guard against leaving unsaved work, history with restore, undo / redo in the builder.
- **Lint rules** for this package refuse left / right classes and `lucide-react`.
- `server.js` exports `adminDir` (the built files) for a client's server: `createApi(site, { admin: { dir: adminDir } })`.

## @frescokit/cli and client projects

`frescokit create <folder> --from <starter|path to a site>` generates a client project that builds and deploys with plain npm, without FrescoKit (D38, D39, D42):

```
my-client/
  core/                  FrescoKit's, replaced as a whole by an upgrade
    vendor/              @frescokit/schema, api, admin as .tgz; package.json points at them (with overrides)
    server.ts            createApi(site, { hooks, routes }) from custom/
    tsconfig.json  Dockerfile  HOOKS.md
    check.mjs            the core check (no dependencies)
    manifest.json        FrescoKit and package versions, a sha256 per core file
  custom/                the client's: site/ (index.ts exports site), hooks.ts, routes.ts, assets/
  CLAUDE.md  .github/workflows/frescokit.yml  .githooks/pre-commit   FrescoKit's, fingerprinted
  package.json  .env.example  .gitignore                              the client's
```

- `core/check.mjs` (run by the pre-commit hook, which the `prepare` script turns on, and by CI) fails when a fingerprinted file is changed or missing, or a file is added to `core/`. `frescokit check` runs the same code.
- `frescokit upgrade` builds the new core in a temporary folder and shows the changed files, a diff and the packages' `UPGRADE.md` notes; `--yes` applies it. `custom/` is never touched (D43).
- **Modules:** `custom/modules/<name>.module.json` per module, `custom/modules/<name>/slot.ts` for its code slot (`defineSlot`: hooks and routes, served at `/api/custom/<name>/`), and `custom/modules/index.ts` listing both (written by the platform). `core/server.ts` merges them with `withModules`, `composeHooks` and `composeRoutes`. A collection's permission key is granted to the built-in roles when it first appears, editors' only when the module allows it. `upgrade` creates the client files an older project lacks (`custom/modules/index.ts`), never overwriting one.
- **Stacks (D58–D63):** `create --backend express|nest`, kept in the manifest's `stacks`. On Express the engine serves a module from its spec. A Nest project's core (`templates/core-nest`) hosts the engine on one Express instance and boots Nest after it: the engine passes the modules' admin routes on (`externalCollections`), and Nest serves them with code generated from each spec into `core/modules/<name>/` (base service, controller, module; `src/generate.ts`). `core/nest.ts` provides the engine (`createApi(...).engine`), guards with its session and permission checks and answers errors with its messages. The module's service, `custom/modules/<name>/<name>.service.ts`, subclasses the generated base and is the client's (written once). `frescokit generate` writes the modules again and fingerprints them, and retires the service of a removed module (D80); `upgrade` generates them with the new FrescoKit.
- **Spring Boot (D71–D78):** `create --backend spring`. The engine stays the front door: after its session check it forwards the modules' admin routes (`externalCollections` with `upstream`, `packages/api/src/forward.ts`) to a Spring Boot app on a local port, with the user, the message language and the client's address in `x-frescokit-*` headers and a secret made at each start; rich text is sanitised before it leaves, and Spring's `{ key }` errors are translated by the engine. `core/spring.ts` starts the app (`java -jar dist/spring/app.jar`) and waits for it; `core/spring/` is its Maven build (wrapper included) and its kit, `frescokit.core`: the internal-header filter, the errors, the language rules and `CollectionService`, the collection contract on the engine's `entries`, `revisions` and `audit_logs` tables, ported from the engine (`Locales.java` is `locales.ts`). Each module is generated into `core/modules/<name>/` as `<Name>Base.java` (its spec as a text block) and `<Name>Controller.java`; `custom/modules/<name>/<Name>Service.java` extends the base and overrides its hooks (`beforeSave`, `beforePublish`, `afterSave`, `afterDelete`) or methods. The engine's own entry hooks don't run for modules on Spring: the Java hooks replace them.
- `packages/cli/test/projects.test.ts` generates the starter and Legacy, installs, builds, starts them and checks the core guard (D41).

### Importing a Legacy-engine site (D89–D94)

`frescokit import --from-legacy-engine <backend> <folder>` (`src/import.ts`) makes an Express project from a copy of a site built on Legacy's engine: its content model (`packages/cms/src`) is copied as it was into `custom/site/model/` (relative imports get `.js`), and a generated `custom/site/index.ts` (and `builder.ts` when the site has a page builder) assembles it with `defineSite`, marked `TODO(import)` where a person decides (languages, shared text, search, brand, forms and privacy; the form block waits for the privacy settings). `IMPORT.md` lists the steps. `frescokit import-data <folder> --from <copy> --into <new> [--uploads <folder>]` then copies the content, in a child process (`src/import-data-main.ts`) that loads the project's built site and vendored engine: the engine migrates the empty database, and the rows are copied in one read-only snapshot of the source, keeping IDs (entries refer to each other by ID), adding what FrescoKit's tables have more (language of custom pages and page blocks, storage key, the answers' subject and consent), renaming Legacy's answer keys; `IMPORT-REPORT.md` gives rows per table and what to look at. Tested on a made-up Legacy-engine site (`test/fixtures/legacy-engine`) and, locally with `LEGACY_BACKEND_DIR`, on Legacy's design content against Legacy's own backend.

## @frescokit/ui

The back office's and the platform's UI layer (D49): beUI's copied components in `src/motion/`, ReUI's in `src/reui/`, both edited to our rules; our components at the top level; `lib/` (beUI's helpers), `theme/` (light / dark / system, the brand accent), `kit.tsx` (the libraries' built-in texts in fr / en / ar) and the tokens stylesheet. Read from its sources and bundled by Vite into each app; never published or vendored into client projects. Its shadcn config installs new components into it. Since D96–D99 it also holds the shared frame (`page-header.tsx`, `settings-dialog.tsx`, `empty-state.tsx` with the skeleton) and Rare UI's components adapted in `src/rare/` (theme selector, OTP input, animated counter, hook rail), each keeping its licence notice; they reach client projects only inside the back office's built bundle, with the credit link in Settings → About.

## apps/platform

FrescoKit's platform (BRIEF §4.1, §6, D44–D48, D50, D51–D57, D65–D70), a local app on each developer's machine.

- `server/`: Express on 127.0.0.1:4400. A token per launch (printed, then an httpOnly cookie), Host and Origin checked. The project list and canvas positions in `~/.frescokit/platform.json`. It reads projects (manifest, git, core check, upgrades, the site definition through the project's own build), creates them (wizard), upgrades them, serves their files to the code tab (core read-only) and opens VS Code. Long work runs as jobs followed over server-sent events.
- `server/modules.ts`: a project's modules: save one (checked, versioned by what changed: major when a field went away or changed type, minor when one was added, patch otherwise), its starting slot, take one out (the slot's code stays), regenerate `custom/modules/index.ts`; promote one to FrescoKit's `modules/`, list those, add one to a project.
- `server/ai.ts`: optional AI (D65–D70): finds Claude Code and the Codex CLI and whether they are signed in, runs one headless in a throwaway copy of a project (file tools only for Claude Code, the workspace sandbox for Codex; the prompt on stdin after the core/custom rules), streams its activity as a job, lists its changes with their diff and what the code tab's rules refuse, and applies only the allowed files the user ticks. Tests use the fake CLIs in `apps/platform/test/fake-cli`, also used by the e2e platform.
- `src/`: the UI on `@frescokit/ui`, in fr / en / ar: the home dashboard, the new client wizard, the workspace (canvas on React Flow with a side panel, the module builder, the code tab with Monaco, the upgrades view, "Help me write this" on its own page with its conversations when a CLI is found, D103–D105; conversations in `~/.frescokit/conversations/`), Ctrl+K.
- Tests: the server against generated projects (`apps/platform/test`), the screens' helpers (`src/**/*.test.ts*`), and `e2e/platform.spec.ts`.

## examples/starter

A site definition in French, English and Arabic (home and contact pages, news, site / header / footer settings, contact form), `server.ts` (environment options, migrate, first administrator, the back office at /admin, graceful stop), `.env.example` and a `Dockerfile` that builds from the repository root.

## clients/legacy

Legacy rebuilt as FrescoKit's first client (D16). Nothing here goes into a `@frescokit/*` package.

- `src/site/`: the site definition, written from Legacy's `@legacy/cms`: 21 pages, 7 collections, 3 settings groups, 17 page-builder blocks, the forms and their privacy settings. French only (D19).
- `src/server.ts`, `.env.example`, `Dockerfile`: like the starter's. `src/import-assets.ts` puts Legacy's design images in the media library.
- `front/`: a copy of Legacy's Next.js site and back office with the patches listed in `PLAN-phase-2.md` §1 (D18, D24). Local only: never pushed to Legacy's repositories, and kept out of lint, the build and CI. It speaks the preview protocol (`fk:*`) with `@frescokit/admin`, which replaced the copy of Legacy's back office (removed, D33).
