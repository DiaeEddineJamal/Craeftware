# Decisions

One entry per decision: what was decided, why, and what else was considered. Newest last.
Decisions from the brief marked **Decided** are not repeated here; see `BRIEF.md`.

---

## D1. Monorepo with npm workspaces, packages built with `tsc -b`

- **Decision:** one repo with `packages/*`, `apps/*` and `examples/*` as npm workspaces. Each package compiles to `dist/` (JS plus `.d.ts`) through TypeScript project references.
- **Why:** client projects must install FrescoKit packages like any npm package and build with normal tools (BRIEF §1, Ownership). Legacy ran raw `.ts` through `tsx`, which only works inside one repo.
- **Dev loop:** each package also exports a `source` condition pointing at `src/`, which Vitest uses, so tests run without a build.
- **Considered:** pnpm or turborepo. Rejected because npm workspaces are enough for now and the brief names them.

## D2. Express 5 for the reference engine

- **Decision:** `@frescokit/api` uses Express 5, not Legacy's Express 4.
- **Why:** Express 5 is the stable line and handles rejected promises from async handlers natively, so Legacy's `h()` wrapper goes away. The route code barely changes.

## D3. Numbered SQL migrations

- **Decision:** the schema is created by numbered migrations recorded in a `frescokit_migrations` table, instead of Legacy's `CREATE TABLE IF NOT EXISTS` at start-up.
- **Why:** module upgrades (BRIEF §2.3) must apply schema changes in order, exactly once, on every client's database.

## D4. The engine reads no global state

- **Decision:** `createApi(site, options)` receives the site definition, the database, the storage adapter, the mailer and the secrets. Nothing inside the engine reads `process.env` or opens a pool at import time. A separate `configFromEnv()` helper reads the environment.
- **Why:** Legacy's modules read `process.env` and open the pool on import. That makes the engine impossible to test with several sites and ties it to one deployment shape.

## D5. Localized values stored inline

- **Decision:** a localized field's value is stored in the same JSONB document as `{ fr, en, ar }`. A plain value found where a localized one is expected is read as the default language.
- **Why:** no extra tables or joins, revisions keep working unchanged, and switching a field to `localized` later needs no data migration.

## D6. Arabic slugs keep Arabic letters

- **Decision:** `slugify` keeps letters from every script (Arabic included) and strips only accents, punctuation and symbols. An empty result falls back to the item's ID. One slug is shared across languages, taken from the default-language title.
- **Why:** Legacy's `slugify` dropped every non-Latin letter, so an Arabic-only title produced an empty slug. Browsers display Arabic URLs natively and search engines index them; transliteration is lossy and approximate.
- **Decided by:** Luzi, 2026-12-18.

## D7. Custom pages: one route per language

- **Decision:** each language version of a custom page is its own row with its own `locale` and `route`. The versions are linked by a shared `translation_group` ID.
- **Decided by:** Luzi, 2026-12-18.

## D8. Privacy (09-08) lands in phase 2

- **Decision:** consent, retention and export or erasure of one person's data are built in phase 2, alongside the Legacy rebuild.
- **Decided by:** Luzi, 2026-12-18.

## D9. Embedded Postgres for local tests

- **Decision:** the API tests start a real Postgres 17 through the `embedded-postgres` npm package (about 115 MB on Windows). CI uses a `postgres:17` service container instead, selected by `TEST_DATABASE_URL`.
- **Why:** this machine has no Docker. The package is a real Postgres binary, so the tests exercise the real database.
- **Considered:** Docker Desktop (heavier), a Neon dev branch (needs the network and an account for every test run).
- **Decided by:** Luzi, 2026-12-18.

## D10. Commit identity

- **Decision:** commits in this repo use the personal GitHub account (name `Luziv`, GitHub no-reply email), set in the repo's own git config. The global git config stays on the work account.
- **Decided by:** Luzi, 2026-12-18.

## D11. In-memory rate limits for now

- **Decision:** public-form rate limits and the unknown-email lockout counters stay in memory, as in Legacy.
- **Why:** one instance per client today. Marked `TODO(frescokit)`: several instances behind a load balancer (e.g. a festival on ticket-sale day) will need a shared store.

## D12. Page blocks per page and language

- **Decision:** sections added to a site page in the back office are stored per page slug **and** language (`page_blocks` primary key `(slug, locale)`). The site gets the blocks of the language it asked for. A builder form in those blocks is addressed as `page:<slug>:<locale>`.
- **Why:** follows D7. Block content is free text in one language, like a custom page; storing one set for every language would show French blocks on the Arabic page.
- **Considered:** one set of blocks with localized values inside each block (the builder's block fields would all need language maps, and editors could not lay out a language version differently).
- **Decided by:** Claude, 2026-12-18, following D7. Open to change.

## D13. The database must be UTF8

- **Decision:** `migrate()` refuses a database whose encoding is not UTF8, with a message that says how to create one. The local test harness creates its server and databases in UTF8.
- **Why:** on Windows, Postgres defaults to WIN1252, which cannot store Arabic. The first Arabic text would otherwise fail deep inside a request.
- **Decided by:** Claude, 2026-12-18.

## D14. Link labels are localized

- **Decision:** a link field's label (button or link text) is stored per language like a text field; its address is shared, like an image. `localized: false` keeps one label.
- **Why:** found by the starter smoke test: the Arabic home page received the whole label map for its button.
- **Decided by:** Claude, 2026-12-18.

## D15. Engine changes compared with Legacy

Behaviour that differs from the Legacy code the engine was lifted from:

- **Submission data keys are English and neutral:** builder forms store `form`, `page`, `locale`, `consent` (Legacy: `formulaire`, `page`, `consentement`), and their type is `form` (Legacy: `formulaire`). Legacy's existing rows need a data migration in phase 2.
- **Submission types come from the site definition** (`forms`, with `uniqueBy` and `emailFields`) instead of a hard-coded list with a newsletter special case.
- **CSV exports defuse formulas:** a cell starting with `=`, `+`, `-` or `@` gets a leading quote, so public form answers cannot run as formulas in a spreadsheet.
- **Media go through a storage adapter** (`media.storage_key`); local disk is the only adapter for now. Upload stays open to every signed-in user (image pickers in every form), changing or deleting needs `media`, as in Legacy.
- **Page SEO is localized** like page content.
- **Placements (menu and footer links of custom pages) use Legacy's header and footer shapes** (`header.nav`, `footer.columns`, `footer.legal`) and apply only to pages of the language being read. Marked `TODO(frescokit)`: configurable when a second client needs another shape.
- **Slugs:** `&` becomes a hyphen (Legacy wrote `et`), since the word for "and" depends on the language.
- **Errors, e-mails and CSV headers** are in French, English or Arabic, from `?locale=` or Accept-Language; the sign-in e-mail carries the client's brand and is right to left in Arabic.
- **Decided by:** Claude, 2026-12-18, inside the approved phase 1 plan.
