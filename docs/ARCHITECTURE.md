# Architecture

This document describes what exists in the repo today. For where it's going, see `BRIEF.md` and `ROADMAP.md`. For why things are the way they are, see `DECISIONS.md`.

## Layout

```
packages/
  schema/    @craeftware/schema  the content model: fields, defineSite, languages, page-builder core
  api/       @craeftware/api     the Express engine: createApi(site, options)
  admin/     @craeftware/admin   the back office: a React app built once, served by the API at /admin
  cli/       @craeftware/cli     craeftware create / check / upgrade: generates and upgrades client projects
  ui/        @craeftware/ui      the UI layer the back office and the platform share (never published)
  spec-tests/ @craeftware/spec-tests  one test suite per module, from its spec, for every stack (test code only)
examples/
  starter/   a small fr / en / ar site built on both packages (server, Dockerfile, smoke test)
apps/
  platform/  Cræftware, the platform: a local app driving @craeftware/cli (npm run platform)
desktop/     the platform as a Windows app: Tauri 2 (Rust) around the same server and screens (D111)
modules/     Craeftware's shared modules, promoted from a project (module.json, slot.ts); made on the first promote
docs/        BRIEF, ARCHITECTURE, DECISIONS, ROADMAP, HANDOVER, PLAN-*, preview-protocol
e2e/         end-to-end tests of the back office and the platform (Playwright)
```

Each package builds with `tsc -b` to `dist/`, and `@craeftware/admin` with Vite (`npm run build` does both). Workspace packages export a `source` condition, so Vitest and the typecheck of tests read the TypeScript sources directly.

## @craeftware/schema

Stack-neutral and free of I/O: it runs in the API, the back office and the site.

| File                   | What                                                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `fields.ts`            | The 15 field types, the `f.*` helpers, labels (`Label` = a string or a per-language map).                                |
| `locales.ts`           | Languages: which fields are localized, `normalizeFields` (to store), `resolveFields` (to read), `negotiateLocale`.       |
| `site.ts`              | `defineSite()`: validates a site definition (pages, collections, settings, forms, brand, languages) and returns lookups. |
| `messages.ts`          | `createTranslate`: message catalogues with fallback to English.                                                          |
| `privacy.ts`           | Privacy settings for forms and the site (law 09-08), their checks, the sensitive-field check.                            |
| `util.ts`, `text.ts`   | Unicode `slugify`, `withDefaults`, plain text and search normalization.                                                  |
| `builder/`             | The page builder: block, layout and template definitions, document cleaning, routes, form blocks.                        |
| `builder/blocks.ts`    | The ready-made blocks in four groups. What each one holds, with an HTML example for the site, is in `BLOCKS.md`.         |
| `builder/templates.ts` | The pages to start from, with sample text in the page's language.                                                        |
| `video.ts`             | What a video address is: a file, YouTube or Vimeo.                                                                       |
| `brand.ts`             | The client's identity: its fields, checks, fonts, menu, look, and `custom/brand.json` over `brand` (D159).               |
| `brand-assets.ts`      | Checks a logo, icon, picture or font by its content; SVG without code.                                                   |
| `translations.ts`      | Which texts a document lacks in a language, by path.                                                                     |

A **site definition** is everything client-specific: pages (with sections of fields), collections, settings documents, form types, brand and languages. Nothing client-specific lives in the packages.

### Languages

- Localized values are stored inline as `{ fr, en, ar }` maps (D5). A plain value counts as the default language.
- Text, textarea and rich-text fields are localized by default (`localizeByDefault`); any field can opt in or out with `localized`. A link's label is localized, its address is shared (D14).
- Reading resolves one language with fallback: requested → default → any language that has a value.
- Slugs keep Arabic letters and fall back to the ID (D6). Custom pages are one row per language with a `translation_group` (D7).

### Modules (D51–D56)

A module is a JSON `ModuleSpec` (`spec: 1`, name, version, labels, fields, back-office screen, optional route, `access.editors`, `shared` when it came from Craeftware), nothing in it tied to a stack. `checkModuleSpec` checks one; `withModules(site, specs)` makes each a collection (marked with `module`, and `editors: false` when editors don't see it) and defines the site again, so every site rule still applies.

## @craeftware/api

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
  brand.ts          the identity from custom/brand.json, and the page sent with its look
  translations.ts   what is missing or older in each language (D161)
  mail.ts           mailer interface; SMTP implementation
  security/         rbac, audit log, lockout, OTP, rate limits, sanitising, upload checks, links sent by e-mail (D160)
  privacy.ts        form notices, consent proof, retention at creation, builder-form warnings
  purge.ts          retention: settle, purge (delete, legal holds, activity log), erase one person
  routes/           auth, content (admin), public, media, submissions, custom-pages, team, privacy
  hooks.ts          the client's hooks around saves and its /api/custom routes (D40, D43, docs/hooks.md)
```

`createApi` also returns `purge(now?)`, which a client's server runs at start and once a day.

### Routes

| Prefix        | Who                    | What                                                                                                                                          |
| ------------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/health` | anyone                 | `{ ok, db, version, modules? }`: 503 when the database or a Spring Boot project's Java side doesn't answer (D84)                              |
| `/api/auth`   | anyone / signed in     | login, e-mailed code verify and resend, me, profile, password, forgotten password, accepting an invitation                                    |
| `/api/public` | the site               | bootstrap, pages, collections, search, custom pages, submissions, builder forms, form notices, unsubscribe                                    |
| `/api/admin`  | signed in, per section | schema, stats, settings, pages, revisions, collections, media, submissions, custom pages, page blocks, personal data, dashboard, translations |
| `/api/admin`  | superadmin             | users, roles, activity log, invitations                                                                                                       |
| `/uploads`    | anyone                 | media on local disk, with a sandboxing CSP                                                                                                    |

Public reads return one language (`?locale=`, then Accept-Language, then the default) with `Content-Language` and `Vary: Accept-Language`, and say the text direction. Admin reads return the stored per-language maps; admin writes go through `normalizeFields` and the HTML sanitiser.

### Database

Tables (migration 001): `admins`, `roles`, `settings`, `pages`, `entries`, `media`, `submissions`, `revisions`, `audit_logs`, `login_challenges`, `custom_pages`, `custom_page_previews`, `page_blocks`, plus `frescokit_migrations`. Content documents are JSONB.

Migration 002 (privacy) adds to `submissions` the language, the person (`subject`, the e-mail), the consent and prospection proofs, `retain_until`, `held_until`, `anonymised_at` and an unsubscribe token, and creates `suppressions` (hashed unsubscribed addresses) and `privacy_requests` (the rights-request register).

Migration 006 adds the links sent by e-mail (hashes only) and the invitations; migration 007 the translations marked as checked.

### Privacy (law 09-08, D21)

Every form declares its privacy settings in the site definition: purpose, legal basis, recipients, CNDP receipt, retention, consent and prospection texts. `defineSite` refuses a site with forms and no controller, a form field that looks sensitive (national ID, health, religion…) without a CNDP authorisation, and a form type named `form` (kept for page-builder forms, which take their settings from `privacy.builderForms`).

- **Notice:** `GET /api/public/forms/:type/notice` gives the site everything to show next to a form (art. 5), with a version hash of the consent text.
- **Consent:** a consent-based form is refused without `consent: true`; the proof (time, language, text, version) is stored with the answers. Only declared fields are kept.
- **Retention:** `retain_until` is set at creation and moved when the clock is the last change or a status. `purge()` deletes what has expired, or keeps only the reference and the held fields during a legal hold, and clears then deletes old activity-log rows.
- **Rights:** `/api/admin/privacy/subject` finds, exports and erases one person’s data, and `PATCH /api/admin/submissions/:id` corrects an answer; `/api/admin/privacy/requests` is the register of requests with due dates; `/api/admin/privacy/register` lists every processing for the CNDP. All need the `privacy` permission and are written to the activity log with the address masked.
- **Unsubscribe:** newsletters and prospection carry a token; `POST /api/public/unsubscribe/:token` erases or stops them and remembers the hashed address.

### Security

Lifted from Legacy and kept: no fallback JWT secret, sessions reloaded on every request (role changes apply at once), e-mailed sign-in codes (hashed, single use, attempt and resend limits), account lockout (also for unknown e-mails), permissions per section derived from the site, an activity log of every write and sign-in, allowlist HTML sanitising, uploads checked by magic bytes with SVG script detection and a sandboxing CSP, flood limits and a honeypot on public forms, generic 500s with a reference in the log. New: CSV exports defuse formulas, and messages follow the user's language (D15). The back office's session is an httpOnly `__Host-` cookie (`SameSite=Strict`), and it is accepted from the API's own address only, for reads and writes (D142); each session has a row in the database, so it can be ended; bearer tokens still work for scripts and servers. `/admin` has its own CSP: scripts from this address only, the client's site allowed in frames for previews, never framed itself.

## Tests

`npm test` runs Vitest with four projects: `schema`, `api`, `admin` and `cli`. `schema` is pure unit tests. `api` starts a real Postgres for the run (embedded locally, the CI service container when `TEST_DATABASE_URL` is set, D9); each test file creates its own UTF8 database and an engine on a random port, and talks to it over HTTP. The starter's smoke test runs the compiled `examples/starter/dist/server.js` as its own process. Two client projects are generated outside the repository and run on that Postgres: the starter, and a site from the wizard's choices (D41, D112). The `admin` project runs the back office's component tests (happy-dom, Testing Library).

`npm run e2e` runs Playwright against the starter and the built back office (`e2e/serve.mjs`: a fresh database, sign-in codes written to a file): sign-in, editing in Arabic, the mirrored interface, collections, the list of pages, the builder, the activity log, an invitation and a forgotten password, a client's identity on the sign-in page (a second server), personal data, and an axe accessibility check. Locally it uses the installed Edge; CI installs Chromium (D32).

## @craeftware/spec-tests

Test code only (D61): `specSuite(spec, target)` builds Vitest tests from a module spec alone and runs them against a running API through the collection contract (schema, round trip of every field type, languages, saving, order, copies, deletion, refusals, editors' access). Its fixtures (`everyField`, `forEditors`) run on the Express engine in process (`packages/api/test/spec-suite.test.ts`), on a host app built on `engine` (`engine.test.ts`), and on the starter generated on Express, on Nest and on Spring Boot (`packages/cli/test/projects.test.ts`; Spring Boot when a JDK is there).

## @craeftware/admin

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

## @craeftware/cli and client projects

`craeftware create <folder> --from <starter|path to a site>` generates a client project that builds and deploys with plain npm, without Craeftware (D38, D39, D42):

```
my-client/
  core/                  Craeftware's, replaced as a whole by an upgrade
    vendor/              @craeftware/schema, api, admin as .tgz; package.json points at them (with overrides)
    server.ts            createApi(site, { hooks, routes }) from custom/
    tsconfig.json  Dockerfile  HOOKS.md
    check.mjs            the core check (no dependencies)
    manifest.json        Craeftware and package versions, a sha256 per core file
  custom/                the client's: site/ (index.ts exports site), hooks.ts, routes.ts, assets/, brand.json (D159)
  CLAUDE.md  .github/workflows/craeftware.yml  .githooks/pre-commit   Craeftware's, fingerprinted
  package.json  .env.example  .gitignore                              the client's
```

- `core/check.mjs` (run by the pre-commit hook, which the `prepare` script turns on, and by CI) fails when a fingerprinted file is changed or missing, or a file is added to `core/`. `craeftware check` runs the same code.
- `craeftware upgrade` builds the new core in a temporary folder and shows the changed files, a diff and the packages' `UPGRADE.md` notes; `--yes` applies it. `custom/` is never touched (D43).
- **Modules:** `custom/modules/<name>.module.json` per module, `custom/modules/<name>/slot.ts` for its code slot (`defineSlot`: hooks and routes, served at `/api/custom/<name>/`), and `custom/modules/index.ts` listing both (written by the platform). `core/server.ts` merges them with `withModules`, `composeHooks` and `composeRoutes`. A collection's permission key is granted to the built-in roles when it first appears, editors' only when the module allows it. `upgrade` creates the client files an older project lacks (`custom/modules/index.ts`), never overwriting one.
- **Stacks (D58–D63):** `create --backend express|nest`, kept in the manifest's `stacks`. On Express the engine serves a module from its spec. A Nest project's core (`templates/core-nest`) hosts the engine on one Express instance and boots Nest after it: the engine passes the modules' admin routes on (`externalCollections`), and Nest serves them with code generated from each spec into `core/modules/<name>/` (base service, controller, module; `src/generate.ts`). `core/nest.ts` provides the engine (`createApi(...).engine`), guards with its session and permission checks and answers errors with its messages. The module's service, `custom/modules/<name>/<name>.service.ts`, subclasses the generated base and is the client's (written once). `craeftware generate` writes the modules again and fingerprints them, and retires the service of a removed module (D80); `upgrade` generates them with the new Craeftware.
- **Spring Boot (D71–D78):** `create --backend spring`. The engine stays the front door: after its session check it forwards the modules' admin routes (`externalCollections` with `upstream`, `packages/api/src/forward.ts`) to a Spring Boot app on a local port, with the user, the message language and the client's address in `x-craeftware-*` headers and a secret made at each start; rich text is sanitised before it leaves, and Spring's `{ key }` errors are translated by the engine. `core/spring.ts` starts the app (`java -jar dist/spring/app.jar`) and waits for it; `core/spring/` is its Maven build (wrapper included) and its kit, `craeftware.core`: the internal-header filter, the errors, the language rules and `CollectionService`, the collection contract on the engine's `entries`, `revisions` and `audit_logs` tables, ported from the engine (`Locales.java` is `locales.ts`). Each module is generated into `core/modules/<name>/` as `<Name>Base.java` (its spec as a text block) and `<Name>Controller.java`; `custom/modules/<name>/<Name>Service.java` extends the base and overrides its hooks (`beforeSave`, `beforePublish`, `afterSave`, `afterDelete`) or methods. The engine's own entry hooks don't run for modules on Spring: the Java hooks replace them.
- `packages/cli/test/projects.test.ts` generates the starter and Legacy, installs, builds, starts them and checks the core guard (D41).

### Importing a Legacy-engine site (D89–D94)

`craeftware import --from-legacy-engine <backend> <folder>` (`src/import.ts`) makes an Express project from a copy of a site built on Legacy's engine: its content model (`packages/cms/src`) is copied as it was into `custom/site/model/` (relative imports get `.js`), and a generated `custom/site/index.ts` (and `builder.ts` when the site has a page builder) assembles it with `defineSite`, marked `TODO(import)` where a person decides (languages, shared text, search, brand, forms and privacy; the form block waits for the privacy settings). `IMPORT.md` lists the steps. `craeftware import-data <folder> --from <copy> --into <new> [--uploads <folder>]` then copies the content, in a child process (`src/import-data-main.ts`) that loads the project's built site and vendored engine: the engine migrates the empty database, and the rows are copied in one read-only snapshot of the source, keeping IDs (entries refer to each other by ID), adding what Craeftware's tables have more (language of custom pages and page blocks, storage key, the answers' subject and consent), renaming Legacy's answer keys; `IMPORT-REPORT.md` gives rows per table and what to look at. Tested on a made-up Legacy-engine site (`test/fixtures/legacy-engine`) and, locally with `LEGACY_BACKEND_DIR`, on Legacy's design content against Legacy's own backend.

## @craeftware/ui

The back office's and the platform's UI layer (D49): beUI's copied components in `src/motion/`, ReUI's in `src/reui/`, both edited to our rules; our components at the top level; `lib/` (beUI's helpers), `theme/` (light / dark / system, the brand accent), `kit.tsx` (the libraries' built-in texts in fr / en / ar) and the tokens stylesheet. Read from its sources and bundled by Vite into each app; never published or vendored into client projects. Its shadcn config installs new components into it. Since D96–D99 it also holds the shared frame (`page-header.tsx`, `settings-dialog.tsx`, `empty-state.tsx` with the skeleton) and Rare UI's components adapted in `src/rare/` (theme selector, OTP input, animated counter, hook rail, and for Sinopis the Grid Reveal, D123, and the Scratch Card, D125), each keeping its licence notice; they reach client projects only inside the back office's built bundle, with the credit link in Settings → About. `src/agents/` holds beUI's agent components used by Sinopis (D116, D122): Todo List, Tool Approval, Tool Result, Approval Card, AI Sidebar, Agent Progress, Message Scroller, Code Block and File Diff, on shiki for their code; Message Scroller's navigation rail is beUI's Preview Rail (`motion/preview-rail.tsx`, D122). `resize-handle.tsx` is the drag handle for widths and, since D118, heights (`axis="y"`).

## apps/platform

Cræftware, the platform (named FrescoKit until D215; BRIEF §4.1, §6, D44–D48, D50, D51–D57, D65–D70), a local app on each developer's machine.

- `server/`: Express on 127.0.0.1:4400 (4472 in the desktop app, D111). A token per launch (printed, then an httpOnly cookie), Host and Origin checked. The project list and canvas positions in `~/.craeftware/platform.json`. It reads projects (manifest, git, core check, upgrades, the site definition through the project's own build), creates them (wizard), upgrades them, serves their files to the code tab (core read-only) and opens VS Code. Long work runs as jobs followed over server-sent events.
- `server/modules.ts`: a project's modules: save one (checked, versioned by what changed: major when a field went away or changed type, minor when one was added, patch otherwise), its starting slot, take one out (the slot's code stays), regenerate `custom/modules/index.ts`; promote one to Craeftware's `modules/`, list those, add one to a project.
- `server/ai.ts`: optional AI (D65–D70): finds Claude Code and the Codex CLI and whether they are signed in, runs one headless in a throwaway copy of a project (the tools and sandbox follow the permission picked in Sinopis since D116; the prompt on stdin after the core/custom rules), streams its activity as a job, lists its changes with their diff and what the code tab's rules refuse, and applies only the allowed files the user ticks. Tests use the fake CLIs in `apps/platform/test/fake-cli`, also used by the e2e platform.
- Sinopis, the AI harness around `ai.ts` (D115, D116, D118–D125): see the next section.
- `server/system.ts`: what this computer has (Node.js 22+ with npm, git, Java 25+ for Spring Boot, the optional AIs), for Settings → This computer and the dashboard (`GET /api/system`); a missing tool shows its install command with Copy and Install, and Install runs only the server's own fixed command (D114, D116).
- `server/installs.ts`: `npm install` in a project, followed by the wizard and the project's page (`GET /api/installs/:id`), stopped and tried again (`DELETE` and `POST /api/projects/:id/install`), with a record in the home folder until it ends well (D169). `server/git-info.ts`: each project's git for the lists, read beside the server.
- `server/runner.ts`: runs a project here to open its back office (D109): the platform's own PostgreSQL, a free port, local secrets and first administrator, a mail catcher for sign-in codes. Since D117 a project can use a hosted database instead (Supabase or Neon, by connection string): the choice is kept beside the project's entry in `platform.json`, never in the client's repository, and read or changed with `GET`/`PUT /api/projects/:id/database` (without the secret); the wizard asks it in `src/screens/DatabaseChoice.tsx`, with a Test button that connects and reads the server's version.
- `src/`: the UI on `@craeftware/ui`, in fr / en / ar: the first-launch onboarding (D114), the home dashboard, the new project wizard (with its database step), the workspace (canvas on React Flow with a side panel, the module builder, the code tab with Monaco, the upgrades view, the activity, the back office panel; a project's sections sit in the main sidebar under the open project, `?tab=` in the address, D116), Sinopis, the Usage window, Settings in a dialog (`settings-link.ts` opens it at a section; `SettingsExtras.tsx` holds Updates and This computer), Ctrl+K. Clients are called Projects in the interface; the code still says client in places.
- The Brand tab (D167): `server/identity.ts` reads and saves a project's identity with the CLI's brand functions (`GET`, `PUT /api/projects/:id/identity`, `POST` and `GET …/identity/assets/…`), on the last reading of the site definition (`brandSite` in `describe.ts`), never building on a save; `POST /api/projects/:id/install` installs a project's packages as a job. `src/workspace/brand/` is the form (`model.ts` holds the pure part). `preview/` is a page of its own, built by `vite.preview.config.ts` into `dist/ui/brand-preview`: the back office's sign-in page and shell from `packages/admin/src`, the engine's e-mail, given the identity by `postMessage` (`protocol.ts`). It is the only page of the platform that may be framed.
- Projects from scratch (D126): a `platform.json` entry with `kind: 'scratch'` and a `name` is any folder, made by `POST /api/projects/scratch` (a new git folder in the projects folder, or a folder given by its absolute path; roots, the home folder, the projects folder, the platform's home, Craeftware projects and duplicates refused). `summarize` gives it a plain summary (`kind`, found, git); `projectRoot` accepts it while its folder exists; every template-only route (run, brand, export, upgrades, modules, database) answers 409 `template_only`. `files.ts`'s `isReadOnly` is false everywhere in a folder without `core/manifest.json`, so review never marks a scratch project's own `core/` as Craeftware's. `ai.ts` picks `SCRATCH_RULES` and `BROWSER_RULE_SCRATCH` when the folder has no manifest, and its working copy also leaves out `.venv`, `venv`, `__pycache__`, `target`, `.next`, `build`, `.turbo` and `.cache`. In the UI, `/new` is the choice (`screens/NewProject.tsx`), `/new/template` the wizard, `/new/scratch` the form; `projectHome` in `api.ts` sends a scratch project to `/atelier/<id>` from the sidebar, the palette and the dashboard, with no sections under it, and Sinopis's browser has no back office for it.
- Bringing in earlier AI work (D127): `server/ai-import.ts` reads, never writes, a folder's Claude Code sessions (`<CLAUDE_CONFIG_DIR>/projects/<folder name>*/`, confirmed by each log's `cwd`) and Codex sessions (`<CODEX_HOME>/sessions/**/rollout-*.jsonl[.zst]`, by `session_meta.cwd`), its instruction files and its own skills. `GET/POST /api/projects/:id/atelier/import` scan and import (a job); an imported session is a conversation with id `sha1(cli:session)`, `imported` set and turns of outcome `imported`; instruction files are merged under `## From <file>` within 8,000 characters; the optional summary runs `ai.summarize` once per CLI on its own sessions. The UI step is `workspace/ImportHistory.tsx`.
- Tests: the server against generated projects (`apps/platform/test`, with the fake CLIs in `test/fake-cli` and `test/fake-mcp`), the screens and helpers (`src/**/*.test.ts*`), and `e2e/platform.spec.ts`.

### Sinopis (the AI harness)

What the interface calls Sinopis (`ai_page_title`, one side of the sidebar's switch, D177) is the Atelier of D115, called Forge from D116 to D136 and Sinopis since D137: the code, the message keys, the stored settings (`forge`) and the routes (`/atelier/<projectId>`) keep the earlier names, and that is fine. It runs Claude Code or Codex headless in a throwaway git copy of a project, shows their work as it happens, and applies the files the person ticks (the whole project is editable here, `core/` with a warning; the code tab keeps core read-only).

Server (`apps/platform/server/`):

- `ai.ts`: finds the CLIs and their sign-in, builds their command lines (`argsFor`: model, effort, permission mode, Fast, Ultracode, tools, MCP servers), parses their activity (context, to-do lists, tools, usage, text), lists and applies changes, steers a running Claude Code through its stream-json input, resumes each AI's own session with only what it has not seen (D141), keeps a record per run in `~/.craeftware/runs/` so its working copy (`~/.craeftware/worktrees/<conversation>`) is found again after a restart (D138), reads Claude Code's limits, and summarises a conversation for Compact.
- `app.ts`: the conversation route (`POST /api/projects/:id/conversations/:cid/turns`) checks every choice, skill and connector, runs the @mentioned AIs in turn and follows `HANDOFF @<ai>: …` lines (at most five steps per message; messages the person sends meanwhile always run, in order, D140). Since D121 a second AI mentioned waits: it runs the prompt the first hands it, or the person's message only if the first hands nothing.
- `harness.ts`: each CLI's models and efforts, `PERMISSIONS` (read, edit, auto, full), `checkedChoice`, skills, `HANDOFF_RULE`. Claude's list is the aliases (Fable, Opus, Sonnet, Haiku) then the versions Claude Code caches in `~/.claude.json` with readable names (D119); Codex's comes from `~/.codex/models_cache.json`. Ultracode (D120) goes to Claude Code as `{"ultracode":true}` in its `--settings` file and to Codex as `-c features.multi_agent_v2=true`.
- `conversations.ts` (one JSON file per conversation in the platform's home, shared by both CLIs; it also holds each CLI's session and what that AI was told, D141), `memory.ts` (instructions, memory notes, uploads per project).
- `connectors.ts`: MCP servers saved in Cræftware, passed as Claude Code's `--mcp-config` and Codex's `-c mcp_servers.*`. `connectors-found.ts`: the connectors already set up outside Cræftware, read from `claude mcp list` (the person's claude.ai connectors and its settings' servers, with their state) and Codex's `config.toml`, asked again at most every two minutes (`GET /api/connectors/found`). A connected claude.ai connector can be switched on per conversation for Claude Code, loaded through tool search.
- `allowed.ts` (D136, D204): which commands Claude Code runs without a question in a project, and what "always allow" keeps.
- `replace.ts` (D157, D202): how the platform keeps its own files: written whole and put in place, read again when another program holds them, never taken for empty. `app.ts` gives each run's tools a key of their own (`passFor`).
- `browser-mcp.ts` and `bridge.ts`: `atelier-browser`, the stdio MCP server given to both CLIs in every run (`browser_open`, `browser_snapshot`, `browser_click`, `browser_type`, `browser_press`, `browser_scroll`, `browser_navigate`, `browser_back`, and since D153 `browser_screenshot` (a picture), widths, dark mode, waiting and errors, `ask_person`, and `approve` as Claude Code's `--permission-prompt-tool`). A tool call goes to the platform (`POST /api/projects/:id/browser/command`), waits in `bridge.ts` until the browser panel open in the person's window takes it (`GET …/browser/commands`), carries it out in the page and answers (`POST …/browser/results/:cmd`); with no panel open it fails at once. A question or a permission request belongs to its conversation and waits on the platform, page or no page, until it is answered, its run ends or thirty minutes pass (D139).
- `ai-files.ts` (D188): the files beside a conversation, from its AI's copy or the project: a name as an AI writes it, reading, and saving over what was read; `desktop-open.ts` opens one in the person's editor or folder. On the page: `FileName.tsx`, `FilesPanel.tsx`, `FileEditor.tsx`; `Archived.tsx` for the conversations put away.
- `audit.ts` (D189): changes read by another AI: the request, the same for both, and its answer made into findings; `ai.ts` runs it read only (`audit`), the conversation keeps the last one with a mark of the changes it read.
- `pull-watch.ts` (D191): the two switches of a pull request. `next` says what to do of what GitHub answers, and is pure; `createWatcher` looks again and again and calls what `app.ts` gives it (ask the AI, send, merge). Kept in the conversation as `watch`.
- Helpers and outputs (D195): `helpers.ts` reads an AI's helpers from what its CLI says, as `helper {…}` and `@helper <id> …` lines beside the conversation's; long outputs are files in `turns/`. On the page, `tasks.ts`, `Helpers.tsx` (the cards) and `TasksPanel.tsx`.
- Activity (D196): `GET /projects/:id/atelier/activity`, for the project or `?conversation=`; `Activity.tsx` draws it on the start page and in the panel.
- Chat (D198): `chats.ts` keeps each chat's folder, its artifacts with their versions, and the memory of chats, under `chats/` in the home; `CHATS` stands for a project's id in the conversations' routes, and `ai.ts` (`chatArgs`) closes the tools. `chats-mcp.ts` is the past-chats server. On the page: `Chat.tsx` (the page and its sidebar, around the same `Session`), `Artifacts.tsx` (beside a chat), `Library.tsx` (their section), `ChatMemory.tsx`, `ToCode.tsx`, `chats.ts` (addresses).
- Office files (D199): `server/office/` makes them from the texts an AI writes: `index.ts` (names, formats, the AIs' rules, reading an attached one), `word.ts`, `slides.ts`, `sheet.ts` (with its formulas), `page.ts` (what is printed, and the printing), `markdown.ts` (all of them as Markdown, D200). On the page, `Office.tsx`. A file the person attaches is shown by `FileViewer.tsx`, read by `read-files.ts` (D201), from `GET /projects/:id/atelier/uploads/:file`.
- Shared memory and instructions for everyone (D197): `memory.ts` keeps the notes of every project and the proposals under `atelier/all-projects/`; `everyone.ts` reads and writes the project's `AGENTS.md`. On the page, `Context.tsx` and `Proposals.tsx`.
- Start again from a message (D190): `fork` in `ai.ts` makes a copy from the trees kept of another one, `branch` in `conversations.ts` the conversation; on the page, `Again.tsx`.
- Dictation (D193): `speech-models.ts` lists the models and their files, `speech.ts` fetches them (resumed, checked, tried again) and hears phrases through `speech-worker.ts`, a process of its own around `sherpa-onnx-node`. On the page, `src/speech/`: `phrases.ts` cuts the sound at the pauses, `useDictation.ts` holds the microphone, `Voice.tsx` the box's controls and Settings → Voice, `SpeechModels.tsx` the choice. `docs/SPEECH.md` has the figures' sources.
- Pages while they load (D193): `src/Skeletons.tsx`, one outline per page; `Loader` for small places.
- `project-tools.ts` (D184): what an AI has Sinopis do for it through `atelier-browser`: `project_run` (`runForAi` in `app.ts`, on `runner.startDev`) and `project_pull` (`pullLatest`, then `follow` in `ai.ts`, which moves the AI's copy onto the project's new version with its changes on top).
- `previews.ts`: the integrated browser's proxy and the overlay script it injects: element picks, the AI's labelled cursor, and since D124 the annotation layer (pen, shapes, arrow, text, undo and redo, kept in page coordinates) and the capture of the page with the drawing as a PNG. The overlay answers only its parent window, at the panel's origin.
- `usage.ts`: tokens by day, model and type, and Claude Code's cost from its own price table, read from both CLIs' session logs; each file's sums are cached by path, size and date in `usage-cache.json`, so later reports read only what changed (`GET /api/usage`). Limits: `GET /api/ai/limits`, and `POST /api/ai/limits/claude` sends one tiny Haiku request when Claude Code has not reported them.
- `terminals.ts` (persistent shells in a conversation's copy or the project).
- Step 6 of the plan (D148 to D158): `commit.ts` (the Commit button: only an Apply's files, never a push, D148), `versions.ts` (the AI's version run before Apply on a throwaway copy of the local database, D151), `search.ts` (what was said, D155), `mentions.ts` (the files `@` offers, never secrets, D156), `awake.ts` (Windows kept awake while a run works, D158), `replace.ts` (how every record is written, D157). A run that meets a usage limit fails with `ai_limit` and the turn keeps it; a timed continue is asked by the person and kept in the conversation (D154). `~/.craeftware/turns/` holds each turn's own diff (D158).
- GitHub (D179, D182, D183, D185): `github.ts` (every call, through `gh`: the account that sees a repository, its pull requests, checks and logs), `pull-request.ts` (a conversation's work as a commit made of git objects on GitHub's version, pushed only on a click), `applied.ts` (what each Apply wrote, which a pull request is made from), `pull-follow.ts` (GitHub's answer in the page's terms, and the files that hand checks and comments to the AI), `pull-merge.ts` (the merge that settles a clash, from the AI's files in `.atelier/merge/`), `clone.ts` (import from a link), and since D185 `pull-land.ts` (merging, then what it leaves) and `github-start.ts` (open issues and pull requests, and what a conversation gets of one). On the page: `workspace/PullRequest.tsx` (sending) `workspace/PullFollow.tsx` (the card), `workspace/PullLand.tsx` (merging, cleaning up) and `workspace/FromGitHub.tsx` (starting from one).
- `describe.ts`'s `siteBrand` serves a project's own colour (`GET /api/projects/:id/brand`, D125): `custom/brand.json` over the site definition, read through the project's build when installed, else from `custom/site/index.ts` as the wizard wrote it; only a hex colour is returned.

UI (`apps/platform/src/`):

- `workspace/AiHelper.tsx`: the Sinopis page (`AiPage`) and a conversation (`Session`: thread, review, composer). The conversation list (`SinopisNav` in `workspace/Atelier.tsx`, a tree of projects with their conversations on beUI's AI Sidebar, a + per project) is what the platform's one sidebar (`Shell.tsx`) holds on its Sinopis side (D177). The thread scrolls in beUI's Message Scroller, code in replies uses beUI's Code Block, and the review draws each file with beUI's File Diff (`workspace/DiffView.tsx`, D122). A generated image keeps its own proportions and opens full screen in `workspace/ImageViewer.tsx`, where an area or a drawing plus a request go back to the AI as a marked copy and a mask (`workspace/image-marks.ts`); while an image is made, the grid reveal covers its frame (D123).
- `workspace/Choices.tsx`: the model picker (`AgentMenu`): a rail of providers in their colours, searchable models (Ctrl+1 to 9), reasoning levels with readable names for unknown ones, the Ultracode switch with a line per AI, Standard or Fast, permissions, and each provider's limits, laid out so their labels never wrap (D116, D119, D120).
- `workspace/ComposerMenu.tsx`: the + of the message box, as in Claude's desktop app: add files or photos (Ctrl+U), add a folder, slash commands, the conversation's connectors with a switch each and Manage connectors, and the permission mode (a mode other than Edit files stays as a chip beside the +).
- `workspace/drafts.ts`: what is written and attached and not sent, per conversation, in the browser's storage (D140); a text that looks like a secret only in memory (D158).
- Step 6 (D148 to D158): `workspace/Commit.tsx`, `DiffNotes.tsx` (notes on the review's lines), `Version.tsx` (the AI's version in the browser), `Paste.tsx` (a large paste as a file), `Limit.tsx`, `Search.tsx`, `Mentions.tsx`, `Quote.tsx`, `secrets.ts`, `TurnChanges.tsx`.
- `workspace/Attachments.tsx`: cards inside the message box (files of any type up to 25 MB, images, browser picks, annotations), drag and drop anywhere on the conversation, kept with the sent message; `uploadAttachments` is shared with the image viewer and the browser's Add to chat.
- `workspace/Browser.tsx` (the integrated browser, with the annotation toolbar `AnnotationBar`, D124), `workspace/Terminal.tsx`, and `workspace/PanelSplit.tsx`, which stacks them in the right panel with a handle that shares the height (D118).
- `server/client-look.ts` (D212): a client's colours, font and logo for what a chat makes; `workspace/Spaces.tsx` (D213): chats together, with what they share (`spaces` in `server/chats.ts`).
- `server/codex-live.ts` (D208): Codex's live protocol, said as `codex exec` would; `workspace/Queue.tsx`: messages that wait for the AI to be done.
- `workspace/Waiting.tsx` and `Warnings.tsx` (D207): what waits for the person, from the lists News reads, and what is about to stand in the way.
- `workspace/News.tsx` (D205): what happens in every conversation while the person is elsewhere, the unread marks, and the one place that asks for the lists again and again.
- `WindowBar.tsx` (the window's bar and buttons), `workspace/SidePanel.tsx` (what stands beside a conversation, as tabs), `workspace/SideChat.tsx` (a question beside the work; `/projects/:id/side/:side` in `app.ts`, `side` in `ai.ts`) and `workspace/ConversationHead.tsx` (D203).
- `workspace/Asks.tsx` (questions in beUI's Approval Card, Claude Code's permission requests in Tool Approval), `workspace/Context.tsx` (the instructions and memory dialog), `workspace/Usage.tsx` (context meter, Compact, limits under the message box), `workspace/ProviderIcons.tsx`.
- `workspace/Connectors.tsx` and `workspace/ConnectorCatalog.tsx`: Settings → Connectors, laid out like Claude's desktop app: your connectors with a switch, the ones found in Claude Code and Codex, and a searchable catalogue of 13 services grouped by type (Supabase, Neon, Vercel, Cloudflare Docs, GitHub, Sentry, Playwright, Chrome DevTools, Figma, Context7, Notion, Linear, Stripe) with their marks (Simple Icons, CC0), the key asked only when needed and a link to where it is made.
- `UsageWindow.tsx`: the Usage window from the main sidebar (and Ctrl+K): Cost, Tokens or Limits over 24 hours to 90 days, all providers or one, a daily chart, totals, tokens by type, and a breakdown by model or day. Codex keeps no prices, so its cost says it is not reported.
- `workspace/BackOffice.tsx`: the back office panel; its sign-in values are behind Reveal credentials, on a scratch card in the project's colour (D125).

## desktop (D111)

The platform as an installable Windows app, in `desktop/`: Tauri 2 and Rust (never Electron), using the system's web view. The window opens the platform's own address, so the screens are the same build of the same code.

- `src-tauri/src/watch.rs` (D205): the log of the server (`~/.craeftware/logs`), what is hidden in it, and whether a server that ended is started again. It takes up its token through `CRAEFTWARE_TOKEN`, which `main.ts` removes at once. `restart_server` and `show_log` answer the splash alone.
- `src-tauri/src/lib.rs` starts the bundled Node.js (Tauri's sidecar) on the staged platform, on port 4472 when free (choices are kept per address), shows the splash (`desktop/splash/`) meanwhile, then opens the platform; links to other sites open in the browser. Closing the app calls `/api/quit`, which only the app's server has: it stops the runs and the local PostgreSQL, then the server.
- `scripts/stage.mjs` copies the built platform and engine packages with their production dependencies into `build/runtime/`, which the installer carries. `scripts/smoke.mjs` runs the real installer and checks the installed app (D113).
- From `localhost` only, the page may use the updater, the folder picker, opening links and restarting (`src/desktop.ts` in the platform; in a browser none of it shows). Settings → Updates checks GitHub releases (Tauri's updater, Craeftware's own signing key), installs and restarts.
- Releases: pushing a tag `v<version>` runs `.github/workflows/desktop.yml`, which builds the installer, makes a draft release, runs the smoke test on it and publishes only if it passes. Each release needs its section in `desktop/CHANGELOG.md`.
- Not yet: code signing (SmartScreen warns on first run), macOS and Linux builds.

## examples/starter

A site definition in French, English and Arabic (home and contact pages, news, site / header / footer settings, contact form), `server.ts` (environment options, migrate, first administrator, the back office at /admin, graceful stop), `.env.example` and a `Dockerfile` that builds from the repository root.
