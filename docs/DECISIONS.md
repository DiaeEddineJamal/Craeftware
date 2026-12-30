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

## D16. The Legacy rebuild lives in `clients/legacy/`

- **Decision:** phase 2 rebuilds Legacy as a workspace folder `clients/legacy/` in this repo (`@legacy/site`, private, never published). It is not a `@frescokit/*` package, so no Legacy content enters the engine.
- **Why:** it uses the packages directly and runs in the same CI, with no publishing. It moves to its own repo in phase 4, once generated projects with `core/` and `custom/` exist.
- **Considered:** a separate private repo now (needs the packages published or linked).
- **Decided by:** Luzi, 2026-12-18.

## D17. Per-language saves

- **Decision:** page, settings and collection writes accept `?locale=xx`. A plain string sent for a localized field is merged into that language of the stored value; the other languages are kept.
- **Why:** without it, any editor that works one language at a time wipes the other languages on save. Legacy's back office needs it now, and the phase 3 back office (one tab per language) needs it anyway.
- **Considered:** `localizeByDefault: false` for Legacy until phase 3 (no engine work, but against fr/en/ar from day one, and a content migration later).
- **Decided by:** Luzi, 2026-12-18.

## D18. Proving Legacy behaves the same

- **Decision:** Legacy's own backend, copied to a scratch folder outside this repo, runs next to FrescoKit with the Legacy site on the same seeded local data, and a test compares their answers to every request Legacy's site and back office make. Accepted differences are listed in the test, each with its decision. Patched local copies of Legacy's site and back office in `clients/legacy/` run against FrescoKit for manual checks.
- **Decided by:** Luzi, 2026-12-18.

## D19. Legacy declares French only

- **Decision:** the Legacy site definition declares only `fr`, with French labels. English and Arabic are content work for later.
- **Decided by:** Luzi, 2026-12-18.

## D20. Errors in one of the site's languages

- **Decision:** errors, validation messages and e-mails use a language the site declares, chosen from `?locale=` or the browser's languages. A French-only site always answers in French. Amends D15, which negotiated across all engine languages.
- **Decided by:** Luzi, 2026-12-18.

## D21. The full 09-08 set lands in phase 2

- **Decision:** phase 2 builds the form notice with the CNDP receipt, enforced consent with stored proof, a separate prospection opt-in, retention with automatic deletion (including clocks from the last change or a status, and legal holds), per-person search/export/rectify/erase, newsletter unsubscribe with a suppression list, the processing register, a rights-request register and a sensitive-field check. Only the cookie banner waits for a front end.
- **Why:** law 09-08 arts. 4, 5, 7–10, 19, 55, 56, 59 and CNDP deliberations D-939 and D-940 (2025); see `PLAN-phase-2.md` §1. Built once in the engine so every client is covered.
- **Decided by:** Luzi, 2026-12-18.

## D22. Legacy is a reference only

- **Decision:** nothing in FrescoKit touches Legacy's production: no copy of its database, no cut-over, no change to the agency's repos. The patched Legacy site and back office are local copies that are never pushed back. There is no Legacy data-migration script.
- **Decided by:** Luzi, 2026-12-18.

## D23. Search reads what visitors read

- **Decision:** site search matches the readable text of text, textarea and rich-text fields. A text field that holds an address (a path, a web address, an anchor, a `mailto:` or `tel:` link) is skipped, and so are the slugs of related items.
- **Why:** the comparison with Legacy's backend (D18) showed Legacy matching "étude" in every study through its `/etudes` link, and "ftour" in an article that only links to the Ftour article.
- **Considered:** matching Legacy exactly by walking every stored string with a list of keys to skip (what D15 replaced).
- **Effect:** FrescoKit's results are a subset of Legacy's. `clients/legacy/test/compare.test.ts` checks that it never finds anything Legacy did not.
- **Decided by:** Claude while building step 17, 2026-12-18. Open to review.

## D24. Legacy's copied apps keep their own `@legacy/cms`

- **Decision:** the copies of Legacy's site and back office in `clients/legacy/front` and `clients/legacy/backoffice` keep the `@legacy/cms` package they ship with, patched where its values differ from the FrescoKit site definition (D25, the reserved form keys, no consent toggle). They do not read the site definition. Amends `PLAN-phase-2.md` §4.
- **Why:** 27 files use about 25 helpers from it, several with no FrescoKit counterpart or with other shapes (plain French labels, French category names). An adapter would be several hundred lines for copies that only serve manual checks, and the comparison test already proves that the pages, collections and settings match.
- **Considered:** an adapter exporting Legacy's names over the site definition, as the plan said.
- **Decided by:** Claude while building step 18, 2026-12-18. Open to review.

## D25. Logical alignment values in Legacy's blocks

- **Decision:** Legacy's site definition stores `start` / `end` where Legacy stored `left` / `right` (heading and button alignment, image side, text alignment). The copied apps are patched to match.
- **Why:** the logical-properties rule in `CLAUDE.md`; `text-align: end` is valid CSS as it is; an Arabic version later needs no data change.
- **Decided by:** Claude while building step 15, 2026-12-18.

## D26. Privacy defaults chosen while building

- **Decision:**
  - A rights request is due 10 days after it is received unless the site sets `privacy.requestDays`. The law asks for access "sans délais", so a site can set `access` lower.
  - The activity log's IP address and browser are cleared after 365 days and its rows deleted after 730, unless the site sets `privacy.activityLog`.
  - `POST /api/public/unsubscribe/:token` always answers `{ ok: true }`, so it cannot be used to test whether an address is subscribed.
  - Public custom-page reads no longer return who edited the page, when it was created or where it is placed.
  - The purge runs when a server starts and then once a day (the starter and Legacy's server).
  - In Legacy's copied site, pressing "subscribe" next to the newsletter note is the consent for the newsletter. **Legacy should confirm** that the note's wording says so (law 09-08 art. 4).
- **Decided by:** Claude while building steps 9–14 and 18, 2026-12-18. Open to review.

## D27. The back office is a static app served by the API

- **Decision:** `@frescokit/admin` is a React app built with Vite into static files. A client's API serves them at `/admin` (`createApi` option `admin`). It builds its screens at runtime from `GET /api/admin/schema`, so one build serves every client.
- **Why:** one build for every client and every back-end stack (Nest and Spring Boot only serve the same files); no extra container; the same address as the API, which allows cookie sessions (D28); server rendering brings nothing behind a sign-in.
- **Considered:** a Next.js 16 app per client project with one catch-all page. Next.js stays the likely choice for the platform UI (phase 5).
- **Decided by:** Luzi, 2026-12-18.

## D28. Back-office sessions in an httpOnly cookie

- **Decision:** the API sets an httpOnly, `SameSite=Strict` session cookie for the back office and checks the `Origin` header on every write. Bearer tokens stay for scripts and the platform.
- **Why:** page scripts can't read the cookie, so a cross-site-scripting bug can't steal a session. Legacy kept its token in `localStorage`.
- **Decided by:** Luzi, 2026-12-18.

## D29. The back office's interface in French, English and Arabic

- **Decision:** the back office's own texts exist in fr, en and ar from the start, and the whole interface mirrors in Arabic. Content editing has a tab per site language regardless.
- **Why:** `CLAUDE.md` asks for all three from day one; the API's messages already exist in all three; logical CSS makes the mirroring nearly free. The Arabic texts need a native speaker's check.
- **Considered:** fr and en first, as BRIEF §5 suggested.
- **Decided by:** Luzi, 2026-12-18.

## D30. A preview protocol for the live builder canvas

- **Decision:** the messages Legacy's builder and site exchanged become a documented `fk:*` protocol (`docs/preview-protocol.md`) that any client site can implement. A site without it, such as the starter, gets an outline canvas (sections and blocks as cards, with drag and drop). Legacy's site copy is renamed to speak `fk:*`.
- **Decided by:** Luzi, 2026-12-18.

## D31. Inter, with IBM Plex Sans Arabic

- **Decision:** the back office uses Inter, and IBM Plex Sans Arabic (OFL) for Arabic text.
- **Why:** one font (BRIEF §4.2); neither Inter nor Geist has Arabic letters; Inter covers more languages.
- **Decided by:** Luzi, 2026-12-18.

## D32. End-to-end tests with Playwright

- **Decision:** Playwright (Apache-2.0) tests the back office end to end against the starter and Legacy: sign-in, editing per language, RTL, the builder, privacy, plus an axe accessibility check. Locally it uses the installed Edge (`channel: 'msedge'`), so no browser is downloaded; CI installs Chromium.
- **Decided by:** Luzi, 2026-12-18.

## D33. Legacy's patched back office goes once the new one matches it

- **Decision:** `clients/legacy/backoffice` stays until `@frescokit/admin` passes the Legacy checklist (`PLAN-phase-3.md` §1), then it is removed in the last commit of phase 3, after asking Luzi. **Done** 2026-12-18, with Luzi's OK.
- **Decided by:** Luzi, 2026-12-18.

## D34. The back office's libraries and their licences

Free tiers only (BRIEF §4.5). Checked on npm and the projects' licence files when installed.

| Package                                                           | Version                         | Licence                            | Why                                                                                                                                                                                                                            |
| ----------------------------------------------------------------- | ------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| react, react-dom                                                  | 19.3                            | MIT                                | UI                                                                                                                                                                                                                             |
| vite, @vitejs/plugin-react                                        | 8.4, 6.3                        | MIT                                | Build (D27)                                                                                                                                                                                                                    |
| tailwindcss, @tailwindcss/vite                                    | 4.3                             | MIT                                | Styling (BRIEF §4.2)                                                                                                                                                                                                           |
| react-router                                                      | 8.5                             | MIT                                | Screens in the browser, under `/admin`                                                                                                                                                                                         |
| @tanstack/react-query                                             | 5.108                           | MIT                                | API data: caching, refetch after saves                                                                                                                                                                                         |
| @fontsource-variable/geist, geist-mono                            | 5.3                             | OFL-1.1                            | The font and its mono partner, self-hosted (D95); replaced Inter                                                                                                                                                               |
| distortion-waves (libraries.dev)                                  | 0.1                             | MIT                                | Entering a project from its card (D96)                                                                                                                                                                                         |
| Rare UI (copied source in `packages/ui/src/rare`)                 | registry 2026-12                | MIT + Commons Clause + attribution | Theme selector, OTP and password inputs, delete button, animated counter, folder, code block, orbit list, bounce, hook and proximity sidebars (D99, D100), Grid Reveal (D123), Scratch Card (D125); credit in Settings → About |
| prism-react-renderer                                              | 2.4                             | MIT                                | Syntax colours in the code block (D100)                                                                                                                                                                                        |
| sonner, figma-squircle                                            | 2.0, 1.1                        | MIT                                | Rare UI's toast: the notification stack and its card corners (D101)                                                                                                                                                            |
| shadcn (dev)                                                      | 4.24                            | MIT                                | The shadcn MCP server for Claude Code (D100)                                                                                                                                                                                   |
| @fontsource/ibm-plex-sans-arabic                                  | 5.3                             | OFL-1.1                            | Arabic letters (D31)                                                                                                                                                                                                           |
| happy-dom, @testing-library/react, @testing-library/dom           | 21.0, 16.3, 10.4                | MIT                                | Component tests                                                                                                                                                                                                                |
| eslint-plugin-react-hooks                                         | 7.1                             | MIT                                | Lint                                                                                                                                                                                                                           |
| radix-ui                                                          | 1.9                             | MIT                                | The primitives under the base components (Radix rather than Base UI: PLAN-phase-3 §3)                                                                                                                                          |
| class-variance-authority                                          | 0.7                             | Apache-2.0                         | Component variants                                                                                                                                                                                                             |
| @phosphor-icons/react                                             | 2.1                             | MIT                                | Icons (BRIEF §4.4)                                                                                                                                                                                                             |
| thinking-orbs (libraries.dev)                                     | 0.3                             | MIT                                | The one loader, 20 px (BRIEF §4.5); a still frame under reduced motion                                                                                                                                                         |
| @dnd-kit/core, @dnd-kit/sortable, @dnd-kit/utilities              | 6.3, 10.0, 3.2                  | MIT                                | Drag and drop in lists (with keyboard); the pre-1.0 `@dnd-kit/react` is not used                                                                                                                                               |
| @tiptap/react, core, pm, starter-kit, extension-text-style        | 3.35 (exact, upgraded together) | MIT                                | Rich text: headings, bold, italic, underline, colour, links, lists, quotes, text direction. Tiptap's paid features (collaboration, AI, comments, history, import/export, UI components) are not used                           |
| @playwright/test                                                  | 1.66                            | Apache-2.0                         | End-to-end tests (D32): the installed Edge locally, Chromium in CI                                                                                                                                                             |
| @axe-core/playwright                                              | 4.14                            | MPL-2.0                            | Accessibility check in the end-to-end tests (test-only; MPL covers changes to its own files, which we do not make)                                                                                                             |
| beUI (copied source in `packages/admin/src/ui/motion`, `src/lib`) | registry 2026-12                | MIT (© 2026 Saurabh Chauhan)       | Basic components (D36, D37): button, input, select, combobox, multi-select, checkbox, radio, switch, tabs, tooltip, password reveal; Lucide swapped for Phosphor, motion trimmed to BRIEF §4.3, sounds off                     |
| ReUI (copied source in `packages/admin/src/ui/reui`)              | registry 2026-12                | MIT (Keenthemes)                   | Badge; more in later steps (D36)                                                                                                                                                                                               |
| motion                                                            | 15.0                            | MIT                                | beUI's animations (respects reduced motion; `MotionConfig reducedMotion="user"`)                                                                                                                                               |
| @floating-ui/dom                                                  | 1.8                             | MIT                                | beUI's popover and tooltip positioning                                                                                                                                                                                         |
| clsx, tailwind-merge                                              | 2.1, 3.7                        | MIT                                | beUI's class merging (`src/lib/utils.ts`)                                                                                                                                                                                      |
| @tanstack/react-virtual                                           | 3.15                            | MIT                                | beUI's command palette list                                                                                                                                                                                                    |
| @xyflow/react (React Flow)                                        | 13.1                            | MIT                                | The platform's canvas (D48)                                                                                                                                                                                                    |
| monaco-editor, @monaco-editor/react                               | 0.58, 4.7                       | MIT                                | The platform's code tab, bundled (D50)                                                                                                                                                                                         |
| border-beam (libraries.dev)                                       | 1.4                             | MIT                                | The wizard while a project generates                                                                                                                                                                                           |
| ReUI stepper (copied into packages/ui/src/reui)                   | registry 2026-12                | MIT                                | The new client wizard                                                                                                                                                                                                          |
| beUI file-tree (copied into packages/ui/src/motion)               | registry 2026-12                | MIT                                | The code tab's tree                                                                                                                                                                                                            |

- The base components live in `packages/admin/src/ui/base/` as our own source. Their token names are shadcn's (`--primary` is the client's brand colour), so they take our palette as installed. The sheet and sidebar were changed to logical sides, the tooltip waits 500 ms for the first one and opens the next at once (BRIEF §4.3), and sonner follows our theme instead of `next-themes`.
- ReUI and beUI components are added, with their licences, in the steps that use them.
- **Decided by:** Claude while building phase 3, 2026-12-18, under BRIEF §4.5. Each later library is added to this table in the commit that installs it.

## D35. Choices made while building the back office

- **Base components:** the stock shadcn components (style `radix-nova`, which ReUI's free core is built on) covered every phase 3 screen. No ReUI-specific component (data grid, tree, stepper, timeline) and no beUI motion component was needed: lists reorder with dnd-kit, and enter / exit animations come from tw-animate-css (D34). They stay the choice when a screen needs them (likely phase 5). **Open to review** against BRIEF §4.5.
- **Token names** follow shadcn's (`--primary` is the client's brand colour, `--accent` the hover surface), so installed components take our palette unchanged.
- **Switches without panels** (content language, status, kind of media, builder view) are a segmented control with `aria-pressed`, not tabs: axe flagged tabs without panels.
- **The builder:** new pages are edited on the outline canvas and previewed in a new tab at the site's `previewRoute`; blocks added to a site page are edited on the live canvas inside the site, as in Legacy. A live canvas for new pages would need a site-side page that renders an unsaved document: left for a client that asks.
- **Data router** (React Router's `createBrowserRouter`), needed to hold the user back from leaving unsaved work.
- **Opening a new submission marks it as read**, as Legacy did.
- **No client-specific screens** in the back office until phase 4's hooks.
- **Decided by:** Claude while building phase 3, 2026-12-18. Open to review.

## D36. The back office on the brief's libraries, dark mode on #191919

- **Decision:** the back office's components come from the libraries of BRIEF §4.5 (beUI, ReUI, Bencho, libraries.dev, beautifului), not from stock shadcn; the stock components, the `shadcn` package and its CSS are removed. The replacement list is in `PLAN-phase-4.md` §3. Reverses D35's component choice.
- **Dark mode:** the page background is `#191919`; surfaces and borders move up around it, and the brand accent is checked against it.
- **Decided by:** Luzi, 2026-12-18.

## D37. beUI for the basics, small components of our own, Radix only as a fallback

- **Decision:** beUI's components for every basic part; our own few-line components where beUI has none (label, textarea, separator, keyboard key, skeleton, scroll area); Radix, the brief's listed fallback, only inside a component that fails the axe or keyboard tests. beUI's Lucide icons are swapped for Phosphor; its motion is kept within BRIEF §4.3.
- **Why:** beUI has the basics but no accessibility library underneath; ReUI's components are built on basics it does not ship.
- **Considered:** beUI only, accepting its gaps.
- **Decided by:** Luzi, 2026-12-18.
- **In practice (phase 4, steps 3 and 4):** beUI's source is copied into `packages/admin/src/ui/motion` and `src/lib` and edited there: Lucide → Phosphor; timings cut to 300 ms or less (the modal unfolds in 240 ms, the drawer slides in 280 ms, the Ctrl+K palette and its highlight have no animation); left / right made logical (switch margins, drawer side, menu alignment); our radius and density; an `aria-labelledby` name for the modal and the drawer, `alertdialog` for confirmations. Screens import a thin layer of ours (`src/ui/*.tsx`), so a later swap touches one file. beUI's built-in texts come from our catalogue (`i18n/kit.tsx`). Its only popovers are the gooey and morph showcase effects, so the one small form popover (rich-text link) is Radix's, without animation.
- **Lists and fields (Luzi, 2026-12-18, phase 4 step 6):** the lists stay plain lists on beUI (search box and beUI selects as filters; dnd-kit for collection order), and date, number and colour stay native inputs. ReUI's data grid, filters, date selector, colour picker, number field and phone input were dropped from the plan: their registry entries reinstall stock shadcn parts and add Base UI, dnd-kit and TanStack Table. ReUI's self-contained parts (sortable, scrollspy, stepper, file upload, alert) are taken when a screen needs one. Stock shadcn (`src/ui/base`, the `shadcn`, `cn`, `cmdk`, `sonner` and `tw-animate-css` packages) is removed.

## D38. Client projects carry the engine with them

- **Decision:** a generated project keeps the built `@frescokit/*` packages as `.tgz` files in `core/vendor/`, and its `package.json` points at them. An upgrade replaces them.
- **Why:** BRIEF §1: every client app builds and deploys with plain npm even if FrescoKit disappeared.
- **Considered:** a private npm registry (tokens in every client build, publishing each version), a git dependency on this repo.
- **Decided by:** Luzi, 2026-12-18.

## D39. What is core and what is custom

- **Decision:** `core/` (FrescoKit's, replaced as a whole on upgrade, fingerprinted): the vendored packages, the server entry, the Dockerfile, `check.mjs`, `manifest.json`. Generated outside `core/` and fingerprinted as core: `CLAUDE.md`, the CI workflow, the pre-commit hook. `custom/` (the client's, never overwritten): the site definition, `hooks.ts`, `routes.ts`, assets. The client's too: `package.json` scripts, `.env`.
- **Decided by:** Luzi, 2026-12-18.

## D40. The first hooks

- **Decision:** `before…` / `after…` for saving an entry, a page, a settings group and a submission; `beforePublish` (entries, new pages); `afterDelete`; the client's own API routes under `/api/custom/`. A `before…` hook may change a save or refuse it with a message in the site's languages; an `after…` hook never undoes a save. No client screens in the back office yet (phase 6).
- **Decided by:** Luzi, 2026-12-18.

## D41. Core / custom proven on two generated clients

- **Decision:** a test generates a project from the starter and one from Legacy's site definition into temporary folders, installs them from their vendored packages, builds and starts them, and checks that a changed core file fails the check. `clients/legacy` stays as it is for the comparison tests.
- **Decided by:** Luzi, 2026-12-18.

## D42. The pre-commit check is a plain git hook

- **Decision:** `.githooks/pre-commit` runs `node core/check.mjs`; the project's `prepare` script sets `git config core.hooksPath .githooks`. CI runs the same check. No husky.
- **Decided by:** Luzi, 2026-12-18.

## D43. How hooks and the CLI behave (Claude's calls while building phase 4 part B, open to review)

- **Hooks (`@frescokit/api`, docs/hooks.md):**
  - Twelve named hooks: `entry.beforeSave / beforePublish / afterSave / afterDelete`, `page.beforeSave / afterSave`, `settings.beforeSave / afterSave`, `submission.beforeSave / afterSave`, `customPage.beforePublish / afterDelete`. Not hooked: duplicates (draft copies), reordering, blocks on site pages, media, users.
  - Data a `before…` hook returns is cleaned again against the fields' definitions.
  - **A `before…` hook that throws anything but a `HookError`, or times out, refuses the save** (500 with a logged reference, `hook_failed`): a broken check never lets data through. Alternative: let the save through and log, rejected because a check that silently stops checking is worse.
  - `after…` hooks run after the answer is sent, so a slow CRM never slows the back office; `api.flush()` waits for them.
  - A `HookError`'s message is shown in the request's message language (as the engine's own errors), else the site's default.
- **CLI (`@frescokit/cli`):**
  - Runs from this checkout and packs the built workspace packages with `npm pack`; packing is reproducible, so an upgrade with nothing new shows no change.
  - Its version is the FrescoKit version recorded in a project's manifest.
  - Generated projects get npm `overrides` (`"$@frescokit/…"`) so the engine packages' dependencies on each other resolve to the vendored files, and `@types/express` for typing `custom/routes.ts`.
  - The core check compares text files with Unix line endings, so Windows checkouts with `autocrlf` still pass.
  - `upgrade` refuses while the project's core check fails, so local core edits are never silently lost; it only applies with `--yes`.
  - The two-client test runs in the `api` Vitest project, for its Postgres server.
- **Decided by:** Claude, 2026-12-18, while building; open to Luzi's review.

## D44. The platform is a local app

- **Decision:** `npm run platform` starts a server on `127.0.0.1` (port 4400) with the platform UI, on each developer's machine. It reads and writes project folders, runs npm and git there, and opens VS Code. Each launch gets a random token (in the printed address, then an httpOnly cookie); requests must come from `localhost` / `127.0.0.1` (Host and Origin checked, against other sites and DNS rebinding). The team shares projects through git, not through FrescoKit.
- **Why:** "Open in VS Code" and detecting the user's own Claude Code or Codex CLI (BRIEF §4.1, §6) only work on the user's machine; no sign-in or storage of its own to run.
- **Considered:** a shared server for the team (no VS Code, no local CLIs, needs its own accounts and storage).
- **Decided by:** Luzi, 2026-12-18.

## D45. Where projects live

- **Decision:** new projects go in a folder chosen once (default `~/FrescoKit/clients`); any project FrescoKit made can be added by its path. The list, canvas positions and settings live in `~/.frescokit/` as JSON, never in a client's repository.
- **Considered:** one fixed folder.
- **Decided by:** Luzi, 2026-12-18.

## D46. Stacks in the wizard: only what exists

- **Decision:** the wizard shows every stack from the brief and lets only existing ones be chosen: back end Express (Nest and Spring Boot marked "phase 7"); front end "built by hand", with the intended stack (Next.js, React, HTML) recorded in the project's manifest. No front-end code is generated in phase 5.
- **Considered:** a Next.js front-end generator now (a large piece of work of its own).
- **Decided by:** Luzi, 2026-12-18.

## D47. Only real modules on the platform

- **Decision:** the wizard switches on what the starter has (news, contact form, newsletter, page builder; sign-in, media, privacy and team are always on). The canvas shows a project's real blocks, read from its site definition through the project's own build and engine, with their links; the side panel shows fields, settings, version and the client's hooks. New kinds of block come with the module builder (phase 6). Nothing fake (BRIEF §8).
- **Considered:** greyed "coming" blocks for future business modules.
- **Decided by:** Luzi, 2026-12-18.

## D48. The canvas runs on React Flow

- **Decision:** `@xyflow/react` (React Flow, MIT) for dragging, panning, zooming, connecting and keyboard access, drawn in beautifului's flowchart style with Bencho's action node for blocks. An addition to the brief's list (§4.5); its licence goes in D34.
- **Considered:** beautifului's copy-paste flowchart alone, extended by hand.
- **Decided by:** Luzi, 2026-12-18.

## D49. One UI package for the back office and the platform

- **Decision:** the back office's UI layer (beUI copies, our components, tokens, fonts, theme, the language machinery) moves to a private workspace package, `packages/ui`, imported by both apps and bundled by Vite into each. Never vendored into client projects (the back office ships built).
- **Considered:** a copy in the platform (two copies drift).
- **Decided by:** Luzi, 2026-12-18.

## D50. How the platform was built (Claude's calls while building phase 5, open to review)

- **packages/ui:** imports are `@frescokit/ui/...`, mapped to the package's sources by each app (Vite alias, TS paths) and by the shadcn CLI, so new beUI or ReUI components land there. Nothing in it depends on an app: `KitLocale` takes the language and direction, `ThemeProvider` the storage key.
- **Reading a project:** through the project's own build and engine, in a child Node process (`npm run build`, then `dist/custom/site/index.js`), so each project is read with its own engine version and nothing of the client's runs in the platform's process.
- **The wizard:** the page builder is always on (the engine has no switch for it); the data controller's address and e-mail are asked, not invented (law 09-08, every site has the page builder's forms); design tokens are read from W3C (`$value`) or Figma Tokens (`value`) JSON.
- **Jobs:** generating and upgrading run as in-memory jobs followed over server-sent events; they last for one launch.
- **The code tab:** Monaco is bundled (no CDN) and loads with the tab; type errors are off in it (it can't see the project's packages), the project's build checks types. The server refuses writes to `core/`, fingerprinted files, `.env`, `node_modules`, `dist`, `.git`, paths outside the project, and new files outside `custom/`.
- **Left out of the brief's list for now:**
  - libraries.dev's distortion waves (it bends a snapshot of two views inside one component, not a route change into a live canvas);
  - its image-generation effect (`three` for one moment); the border beam marks generating instead;
  - beUI's file diff and beautifului's diff block: a small unified-diff view of ours;
  - Bencho's slide to confirm, palette and action node (copy-paste only, no install path): a confirmation dialog, a native colour input, our own block card.
- **A dependency override:** Monaco 0.58 pins DOMPurify 3.4.17, which has a high advisory (GHSA-qm7q-q8h9-jg8q, GHSA-hrxw-jjj6-2g2j); the root `package.json` overrides it to `^3.5.1` (same API). Remove the override once Monaco moves past it.
- **Accessibility fixes to copied components:** ReUI's stepper made a proper tab widget (presentational wrappers, a step names its panel only when selected); beUI's file tree and ReUI's stepper mirror their arrow keys in Arabic.
- **Decided by:** Claude, 2026-12-18, while building; open to Luzi's review.

## D51. A module is a stack-neutral spec

- **Decision:** a module is a JSON spec describing a collection (name, labels, fields and relations, screen, public route, access, version). The Express engine turns specs into collections at start (`withModules`); phase 7's generators read the same specs.
- **Considered:** the builder writing TypeScript into the site definition.
- **Decided by:** Luzi (delegated: recommended answer taken, standing instruction of 2026-12-18).

## D52. Module specs live in custom/modules

- **Decision:** `custom/modules/<name>.module.json`, listed by `custom/modules/index.ts`; `core/server.ts` merges them into the site, so the client's site file is untouched. `frescokit upgrade` creates the missing `custom/modules/index.ts` in older projects, never overwriting a custom file.
- **Considered:** the builder editing `custom/site/index.ts`.
- **Decided by:** Luzi (delegated, 2026-12-18).

## D53. Who can see a module: editors or not

- **Decision:** a module says whether editors see it; admins and superadmins always do. Finer access stays in the back office's team screen.
- **Considered:** a per-role matrix in the builder.
- **Decided by:** Luzi (delegated, 2026-12-18).

## D54. Code slots per module

- **Decision:** `custom/modules/<name>/slot.ts` exports hooks and routes; its routes are mounted under `/api/custom/<name>/`, its hooks run after `custom/hooks.ts`'s (`before…` hooks pass the data along).
- **Considered:** only the project's single hooks and routes files.
- **Decided by:** Luzi (delegated, 2026-12-18).

## D55. Promoting a module to FrescoKit

- **Decision:** "Promote to FrescoKit" copies a module's spec and slot (as a template) into this repository's `modules/<name>/`, uncommitted, with the rule shown (promote once a second client needs it); "Add from FrescoKit" copies a shared module into a project. Upgrading a project's copy comes later.
- **Considered:** a separate module registry.
- **Decided by:** Luzi (delegated, 2026-12-18).

## D56. The builder's field types

- **Decision:** every field type the schema has, a list one level deep, labels in the site's languages.
- **Considered:** a smaller set first.
- **Decided by:** Luzi (delegated, 2026-12-18).

## D57. How phase 6 was built (Claude's calls while building, open to review)

- **Versions:** a saved module's version follows what changed: a field taken away or its type changed is major, a field added is minor, anything else is patch; a new module starts at 1.0.0. The platform sets it; the builder never asks.
- **Names:** a module's key is lowercase letters, digits and dashes (it names the permission and `/api/custom/<key>/`) and cannot be one of the site's own collections.
- **Taking a module out:** the spec leaves the project and the index; its data stays in the database and its slot's code stays in `custom/` (unlisted), so nothing a developer wrote is deleted.
- **Permissions:** a module's key is granted to the built-in roles the first time the engine sees it (keys seen are recorded), so later edits to a role are not undone on restart.
- **Older projects:** the Modules tab asks for a 0.2.0 core first; an upgrade creates the client files a project lacks and never overwrites one.
- **Promoting:** copies to this checkout's `modules/` without committing; a module of the same name there is refused (no merging). Adding one to a project marks it `shared` with its version.
- **The canvas** is made anew when the project's blocks change (React Flow keeps its nodes as its own state).
- **The accent badge** in dark mode uses a lighter mix of the accent for its text (contrast); the info (violet) badge is not used in the platform, to keep one accent.
- **Decided by:** Claude, 2026-12-18, while building; open to Luzi's review.

## D58. Phase 7 covers the spec tests and Nest

- **Decision:** the spec test suite and the Nest generator; Spring Boot is its own phase once a real client runs on Nest (BRIEF §2.4), starting from the JHipster notes in PLAN-phase-7 §5.
- **Considered:** Spring Boot now as well (against the brief's rule; no Java on this machine).
- **Decided by:** Luzi (delegated: take every recommended answer, 2026-12-18).

## D59. A Nest project hosts the engine and generates its modules

- **Decision:** a Nest app (Nest 12, the current major when built) that hosts the shared Node engine for everything but modules, and serves each module with generated Nest code (module, controller on the same contract, service on the engine's content store).
- **Considered:** generating the whole engine as Nest code (two engines to keep in step).
- **Decided by:** Luzi (delegated: take every recommended answer, 2026-12-18).

## D60. Generated code: generation gap

- **Decision:** `core/modules/<name>/` is regenerated from the spec (fingerprinted, `frescokit generate` updates the manifest); `custom/modules/<name>/<name>.service.ts` subclasses the generated service once and is the Nest code slot.
- **Considered:** generating into `custom/` once (no regeneration when the spec changes).
- **Decided by:** Luzi (delegated: take every recommended answer, 2026-12-18).

## D61. One spec test suite for every stack

- **Decision:** `packages/spec-tests` (private): `specSuite(spec, target)` builds the tests from the spec alone and runs against Express and Nest projects.
- **Considered:** tests per stack.
- **Decided by:** Luzi (delegated: take every recommended answer, 2026-12-18).

## D62. Express stays interpreted

- **Decision:** on Express the engine is the generated code (`withModules`); the spec tests prove both stacks agree.
- **Considered:** generating Express code too.
- **Decided by:** Luzi (delegated: take every recommended answer, 2026-12-18).

## D63. Choosing the back-end stack

- **Decision:** `frescokit create --backend express|nest` (express by default), kept in the manifest; the wizard's Nest choice turns on; the platform generates after a module is saved in a Nest project. No switching an existing project's stack.
- **Considered:** a stack switch command (not needed yet).
- **Decided by:** Luzi (delegated: take every recommended answer, 2026-12-18).

## D64. How phase 7 was built (Claude's calls while building, open to review)

- **The contract the spec suite holds every stack to** is the Express engine's: an item is saved whole (`PUT` replaces it, in one language with `?locale=`), `POST` answers 200, a copy is unpublished, listing is open to every signed-in user, an unknown language is a 400. Required fields and value checks are not part of it: the engine cleans values rather than refusing them.
- **The engine as a library:** the collection routes' work moved into `collectionActions` (Express routes are thin wrappers). `createApi` returns `engine` with promise-style checks (`checkSession`, `checkPermission`), so a Nest guard can call them, and `externalCollections`, whose admin routes the engine passes on after its session check. `@frescokit/api` 0.4.0.
- **The Nest host:** one Express instance; the engine is mounted first, Nest (`bodyParser: false`, the engine has parsed the body) after it. Errors that aren't Nest's own are answered by the engine's handler, so the messages and their languages match Express. The host app gets the engine's `trust proxy`.
- **Generated code:** a base service with a type per module (`<Name>Item`), a controller with `@HttpCode(200)` on its POST routes (Nest's default is 201), the module, and `core/modules/index.ts`. `frescokit generate` keeps the project's recorded FrescoKit version and refuses when core files outside `core/modules/` were changed, so it never blesses a hand edit.
- **Express slots on Nest:** a module's Express slot (`slot.ts`) still composes into the engine's hooks and routes on Nest; the builder offers the Nest service instead for new work.
- **Not covered yet:** the platform's e2e creates an Express client only (a Nest client's run is covered by `packages/cli/test/projects.test.ts`); an upgrade does not move a Nest project's own Nest dependencies (TODO in upgrade.ts).
- **Licences:** NestJS (`@nestjs/common`, `core`, `platform-express`) MIT; `reflect-metadata` and `rxjs` Apache-2.0. They are dependencies of generated Nest projects only.
- **Decided by:** Claude, 2026-12-18, while building; open to Luzi's review.

## D65. The AI works in a throwaway copy

- **Decision:** a copy of the project's files (without node_modules, dist, .git, uploads, .env), made a git repository to list and diff its changes; the project is untouched until approval.
- **Considered:** running in the project and rolling back.
- **Decided by:** Luzi (delegated: take every recommended answer, 2026-12-18).

## D66. What the CLIs may do

- **Decision:** Claude Code in print mode with file tools only (no shell, no web), edits accepted in the copy; Codex `exec` in its `workspace-write` sandbox in the copy. The prompt on stdin, with a preamble of the core/custom rules. One run per project, 10 minutes at most, cancellable.
- **Considered:** letting them run shell commands (npm, git) in the project.
- **Decided by:** Luzi (delegated: take every recommended answer, 2026-12-18).

## D67. AI changes are approved file by file

- **Decision:** the changed files with their diff; what the code tab could not write is shown as refused and never applied; Apply writes the rest without committing; Discard drops the copy.
- **Considered:** applying everything and relying on the core check.
- **Decided by:** Luzi (delegated: take every recommended answer, 2026-12-18).

## D68. Detecting the CLIs

- **Decision:** installed (`--version`) and signed in (`claude auth status --json`, `codex login status`), checked at start and on demand, cached a minute. None: no button. Both: the user picks, Claude Code first. The sign-in method is shown, never a key.
- **Considered:** asking for an API key (the brief rules it out).
- **Decided by:** Luzi (delegated: take every recommended answer, 2026-12-18).

## D69. AI tests use fake CLIs

- **Decision:** fake `claude` and `codex` commands first on PATH in tests, CI and the e2e platform; a real CLI is never called by a test.
- **Considered:** recorded real runs.
- **Decided by:** Luzi (delegated: take every recommended answer, 2026-12-18).

## D70. How phase 8 was built (Claude's calls while building, open to review)

- **The copy** has no `node_modules` (a link would let the AI write into the project's installed packages): the CLI reads `core/`, `custom/` and `core/HOOKS.md` instead of the packages' types. Its changes are listed against the git index (`git add -A`, then `--intent-to-add` for new files): nothing is committed, so no git identity or signing is involved.
- **The CLIs' flags:** Claude Code `-p --output-format stream-json --verbose --permission-mode acceptEdits --allowedTools Read,Edit,Write,Glob,Grep --disallowedTools Bash,WebFetch,WebSearch`; Codex `exec --json --sandbox workspace-write --skip-git-repo-check -C <copy> -`. Signed in: `claude auth status --json` says `loggedIn`; `codex login status` exits 0 with a "Logged in" line.
- **Their output is read leniently:** unknown events are ignored, and what changed comes from the files, not from the CLI's report, so a new CLI version can only make the activity log poorer.
- **Windows:** a `.cmd` shim runs through a shell with fixed arguments only (the prompt is on stdin); Stop kills the process tree (`taskkill /T`).
- **Limits:** prompts of 4,000 characters at most; deletions are listed but never applied (until D206).
- **Contrast:** the accent badge's text in light mode and the diff's added and removed lines are darkened (axe, light mode).
- **Not covered:** a real CLI run (by design, D69); the AI sheet is axe-checked in French and light mode only.
- **Decided by:** Claude, 2026-12-18, while building; open to Luzi's review.

## D71. Spring Boot starts before a real client runs on Nest

- **Decision:** phase 7b (Spring Boot) starts now, on Luzi's word; BRIEF §2.4's order rule is set aside for this stack only.
- **Considered:** waiting for a real client on Nest (the brief's rule, D58).
- **Decided by:** Luzi, 2026-12-18.

## D72. A Spring Boot project is the same split as Nest

- **Decision:** the Node engine stays the front door and runs everything that isn't a module (sign-in, team and roles, media, pages and the page builder, forms, privacy, the back office). Each module is generated Java in a Spring Boot app on the same `entries` table. After its session check, the engine forwards a module's contract requests to Spring on a local port, with the user (id, email, permissions) and an internal secret in headers; Spring listens on localhost only and trusts nothing else. The client's code is Java: `custom/modules/<name>/<Name>Service.java` extends the generated service.
- **Considered:** Spring as the front door forwarding the rest to Node (more Java plumbing for uploads, cookies, origin checks); the whole engine in Java (a second engine to keep in step).
- **Decided by:** Luzi, 2026-12-18.

## D73. Java 25, Spring Boot 4.2, JdbcClient

- **Decision:** Java 25 (the current LTS), Spring Boot 4.2 (4.2.1, the current stable line when built; the plan first said 4.1), Spring Web MVC, `JdbcClient` on PostgreSQL and Jackson. No JPA: an item is a JSON document.
- **Considered:** Spring Boot 4.0 (JHipster 9.2's), JPA entities with a table per module (breaks references, the page builder and public reads that go through `entries`).
- **Decided by:** Luzi (delegated: take every recommended answer, 2026-12-18).

## D74. Maven with its wrapper

- **Decision:** Maven, with `mvnw` in the project, so a developer only needs a JDK.
- **Considered:** Gradle.
- **Decided by:** Luzi (delegated: take every recommended answer, 2026-12-18).

## D75. What the Spring generator writes

- **Decision:** our own small generator (JHipster checked, PLAN-phase-7b §2: its JDL entities, REST shape and sign-in don't fit, and its output is too large to own; ideas only). `core/spring/` holds the build, the application, the internal-header filter, the error handler in the contract's shape, the message lookup and the `entries` store; `core/modules/<name>/` holds the item's validation from the spec, a base service and the controller; error messages stay in the engine's catalogue: Spring answers a key, which the engine translates (the plan first said `.properties` files); `custom/modules/<name>/<Name>Service.java` is written once. Audit and revisions go to the engine's tables in the engine's shape.
- **Considered:** a JHipster blueprint.
- **Decided by:** Luzi (delegated: take every recommended answer, 2026-12-18).

## D76. One command starts both

- **Decision:** `npm start` starts the Node host, which starts the Spring jar as a child process, waits for it and stops it on exit; `npm run build` also runs `mvnw package`; the Dockerfile adds a Java runtime. Deployment stays phase 9.
- **Considered:** two processes started separately.
- **Decided by:** Luzi (delegated: take every recommended answer, 2026-12-18).

## D77. A JDK on the development machine

- **Decision:** Eclipse Temurin JDK 25 installed with winget; the Spring tests run locally and are skipped where no JDK is found; CI gets Java from `actions/setup-java`.
- **Considered:** Java in CI only.
- **Decided by:** Luzi, 2026-12-18.

## D78. Choosing Spring Boot

- **Decision:** `frescokit create --backend spring`; the wizard's Spring Boot choice turns on; the platform runs `generate` after a module is saved; the Modules tab names the Java service. Switching an existing project's stack is still not built.
- **Considered:** nothing else.
- **Decided by:** Luzi (delegated: take every recommended answer, 2026-12-18).

## D79. How phase 7b was built (Claude's calls while building, open to review)

- **No sanitiser in Java:** the engine sanitises a forwarded body by its own rules before it leaves (`cleanContent`), so there is one sanitiser. Data a Java hook returns is normalised, not sanitised (a hook is the client's trusted code); the engine sanitises what a JavaScript hook returns.
- **Texts:** Spring answers `{ key, params?, ...extra }` and the engine translates it; a client's refusal (`Refusal`, with a message per language and a field) is answered as `{ error, field }` and passed on. "copy", for duplicates, and the site's languages come from the Node host at start (`FRESCOKIT_SITE`), from the site definition and the engine's catalogue (`translate`, a new export of the api).
- **Trust:** a secret made at each start (`FRESCOKIT_SECRET`, 32 bytes), compared in constant time; the user travels base64url JSON in `x-frescokit-user`; Spring listens on 127.0.0.1 only. The session cookie and token never reach Spring.
- **Generated code:** each module's spec is embedded in `<Name>Base.java` as a text block (backslashes doubled), with constants for its field names; packages `frescokit.modules.<name>` and `frescokit.custom.<name>` (dashes dropped; a Java keyword gets `m_`). Items are `Map`/`List` values, not typed records: a service reads them with `Fields` constants and `text(value)` for a translated field.
- **Build:** the pom builds into `dist/spring` (outside `core/`, which holds only fingerprinted files) and adds `core/modules` and `custom/modules` as sources (build-helper-maven-plugin 3.9.0); Maven 3.9.16 through the wrapper 3.3.4 (only-script, from Maven Central). The project gets a `.gitattributes` keeping `mvnw` LF and `mvnw.cmd` CRLF; this repository's `.gitattributes` gives `*.cmd` CRLF.
- **Running:** the Node host picks a free local port (or `SPRING_PORT`), starts `java -jar` (from `JAVA_HOME` when set), waits up to two minutes for `/internal/ready`, and exits if Spring stops on its own, so the process manager restarts both. The Docker image builds the jar on `eclipse-temurin:25-jdk` and runs on `node:22-slim` with Temurin's JRE copied in; it is not built here (no Docker).
- **Hooks:** the engine's JavaScript entry hooks don't run for Spring modules; the Java service's hooks replace them, refusals logged like the engine's (`hook.refuse`).
- **Not covered:** the Docker image is untested. (Deleting a module used to leave a service that stopped the build: D80.)
- **Decided by:** Claude, 2026-12-19, while building; open to Luzi's review.

## D80. A removed module's service is retired

- **Decision:** on Nest and Spring Boot, a module's service extends its generated code, so it can't outlive the module. When a module is removed, `frescokit generate` (which the platform runs) deletes its service if the client never changed it (it is what FrescoKit wrote), and otherwise renames it `<file>.removed` (`.removed-2`… when taken): out of the build, the client's code kept. The platform's removal reports it. Other files the client added for that module are not touched.
- **Considered:** keeping the service as it is (the project stops building, the bug this fixes); refusing to remove a module with a changed service (the user would have to edit files by hand first); deleting it whatever it holds (loses the client's code).
- **Decided by:** Claude, 2026-12-19, on Luzi's "Fix it now"; open to review.

## D81. Phase 9: part A now, parts B and C later

- **Decision:** build "ready to hand off" now (health check, hand-off file, images built in CI, the deployed version on the dashboard): it needs nothing outside this repository and is the brief's own minimum (BRIEF §2.5). The hand-off itself (part B) waits for D82; importing (part C) waits too.
- **Considered:** nothing in phase 9 now (the brief's "later, not now").
- **Decided by:** Luzi (delegated: take every recommended answer, 2026-12-19).

## D82. The DevOps platform: open

- **Decision:** none yet. What the DevOps engineer's platform is, how an app reaches it and whether it reports deploys back is for Luzi and the DevOps engineer; part B starts from that.
- **Decided by:** open (2026-12-19).

## D83. The hand-off file

- **Decision:** every project carries `core/deploy.json` and `core/DEPLOY.md`, generated for its stack and fingerprinted: the Dockerfile, port, health path and start-up time, every environment variable (required or not, secret or not, what it is), the uploads volume and the database it needs. Any platform can read them; FrescoKit never holds secret values.
- **Considered:** writing the hand-off in the DevOps platform's own format once it is known.
- **Decided by:** Luzi (delegated: take every recommended answer, 2026-12-19).

## D84. Health with the version

- **Decision:** `GET /api/health` answers `{ ok, db, version }` (the project's and FrescoKit's versions), plus `modules` on Spring Boot (whether the Java app answers); 503 when something is down. The dashboard shows the version it reads.
- **Considered:** keeping `{ ok: true }`.
- **Decided by:** Luzi (delegated: take every recommended answer, 2026-12-19).

## D85. What importing will mean

- **Decision:** when part C starts: sites built on Legacy's engine first (a draft site definition and a data copy from a dump, never from production, D22), and re-adopting a FrescoKit project changed outside it. Not arbitrary apps. Nothing is built for it in part A.
- **Considered:** importing any Express, Nest or Spring app.
- **Decided by:** Luzi (delegated: take every recommended answer, 2026-12-19).

## D86. Images built in CI

- **Decision:** CI builds the starter's image on Express, Nest and Spring Boot, runs each with Postgres and checks `/api/health`. Nothing is installed on the development machine.
- **Considered:** Docker Desktop (licence limited to small companies) or Podman on the development machine.
- **Decided by:** Luzi (delegated: take every recommended answer, 2026-12-19).

## D87. No registry yet

- **Decision:** CI builds images to prove them and drops them; where images are pushed is the DevOps platform's side (D82).
- **Decided by:** Luzi (delegated: take every recommended answer, 2026-12-19).

## D88. How phase 9 part A was built (Claude's calls while building, open to review)

- **Health:** `{ ok, db, version?, modules? }`, 503 when down; the Spring Boot side is asked `/internal/ready` with the secret, two seconds at most. The versions are public, like the rest of `/api/health`: they tell what is deployed, which also tells an attacker which FrescoKit to look up. If that matters for a client, a later option can hide them.
- **Versions:** the core server reads the project's `package.json` at start and has FrescoKit's version written into it when generated.
- **Hand-off file:** required variables are those the API refuses to start without (`DATABASE_URL`, `JWT_SECRET`); secrets are names ending in SECRET, PASSWORD, TOKEN or `_KEY`, and `DATABASE_URL` (it carries a password); a secret's example value is never given as a default. Descriptions come from `.env.example`'s comments, so three variables got their own comment there. `DEPLOY.md` sits in `core/` beside `HOOKS.md`.
- **Images in CI:** a separate `docker` job generates the starter on each stack, builds `core/Dockerfile`, runs it on the host network against the job's Postgres, and checks the health answer, `/admin/` and the image's own HEALTHCHECK command. The Spring Boot image now copies all of `core/` and `custom/` (a checkout of a project without modules has no `core/modules`) and builds its Node part on `node:22-slim`, the image it runs on.
- **Dashboard:** the card says "Up: v1.4.0 (FrescoKit 0.4.0)" when the health check reports a version; "Last deploy" stays "not connected" until part B.
- **Decided by:** Claude, 2026-12-19, while building; open to Luzi's review.

## D89. The importer is built before a second site needs it

- **Decision:** part C is built now, although only Legacy runs on Legacy's engine today (and Legacy is already rebuilt by hand, phase 2): tested on a made-up Legacy-engine site and on Legacy's design content, ready for the next site.
- **Considered:** holding it until a second real site needs it (the brief's rule).
- **Decided by:** Luzi, 2026-12-19.

## D90. Where an import reads data

- **Decision:** only a database copy the site's owner provides (restored from their dump), never production. For Legacy, D22 stands: the importer is tested on Legacy's design content, seeded by Legacy's own setup script in a scratch copy, never on Legacy's data.
- **Considered:** importing the site's structure only, with no data.
- **Decided by:** Luzi, 2026-12-19.

## D91. The import command

- **Decision:** `frescokit import --from-legacy-engine <copy of the backend> <new folder> [--database <copy's URL> --uploads <folder>]` creates a FrescoKit project on Express whose `custom/site/` holds the site's model as it was and a generated `index.ts` assembling it; French only by default; what needs a person is marked `TODO(import)` and listed in `IMPORT.md`.
- **Decided by:** Luzi (delegated: take every recommended answer, 2026-12-19).

## D92. What the data copy moves

- **Decision:** once, into an empty database after migrations: settings, pages, entries, media (rows and files), custom pages and page blocks (in the default language), administrators and roles, form answers (Legacy keys renamed), revisions; not sign-in codes, previews or the activity log. A report gives rows per table and what wasn't mapped.
- **Decided by:** Luzi (delegated: take every recommended answer, 2026-12-19).

## D93. Testing the importer

- **Decision:** in CI, a small made-up Legacy-engine site (no Legacy content) is imported, built, started and read back through the API; locally, when Legacy's scratch copy is set, Legacy's design content is imported and compared with `clients/legacy`.
- **Decided by:** Luzi (delegated: take every recommended answer, 2026-12-19).

## D94. How part C was built (Claude's calls while building, open to review)

- **Two commands, not one:** `import` makes the project; `import-data` copies the content once the project is installed and built, because the project's own site definition and engine create the tables (migrations, roles from its permissions). D91 had `--database` on `import`.
- **The copy runs in a child process** that loads the project's built site and vendored engine as the project runs them; the database addresses go in its environment, not its arguments (they hold passwords).
- **The model is copied as it was,** with its own types; only relative imports get `.js` (NodeNext). The generated assembly reads it loosely (`as Record<string, any>`) and lets `defineSite` check it at run time, so a model that differs from Legacy's still builds and says what is wrong when it starts.
- **Defaults in the draft:** French only; the usual shared text names (href, link, url, slug, anchor, email, phone, date, time, year, price); every setting public; layout pages from the model's `canHaveBlocks`; the form block left out until privacy is set (`defineSite` requires it); the site's name from `--name` or the folder (the backend's package.json names the API).
- **Data:** IDs kept and sequences moved past them; built-in roles keep FrescoKit's permissions for the site, the site's own roles come along; custom pages and page blocks in the default language, each custom page its own translation group; media keep their file name as storage key; answers: `formulaire` → `form`, `consentement` → `consent`, the subject from an e-mail field, consent recorded as `{ version: 'import' }` with the answer's date when the old site stored it, no retention date until the forms' privacy is set; not copied: sign-in codes, previews, the activity log. The target must have no content; the source is read in one read-only snapshot.
- **Legacy check:** Legacy's design content (seeded by its own setup in a scratch copy, never its data) imports with every page and collection answering as Legacy's backend does and the same IDs in the back office.
- **Decided by:** Claude, 2026-12-19, while building; open to Luzi's review.

## D95. The design language: lime plaster and terracotta

- **Decision:** both apps follow one design language, set after an unslop audit against Linear, Vercel (Geist), Supabase, Raycast, Sanity and Stripe (via styles.refero.design and their own write-ups):
  - **World:** tadelakt, the lime plaster a fresco is painted on. Surfaces are one neutral ramp with the faintest warm tint; the dark page stays `#191919` (D36), the sidebar a step below, cards a step above. Three text roles only.
  - **Accent:** the platform's own is terracotta `#b4532a` (white text on it reads on both themes); the back office keeps the client's brand colour. A separate `--primary-ink` is the accent moved until it reads at 4.5:1 as text. The accent marks the primary action, the selection and the one figure that asks for action, nothing else: tabs select with a quiet raised surface, disabled buttons turn neutral.
  - **Type:** Geist replaces Inter (both allowed by BRIEF §4.2), with IBM Plex Sans Arabic for Arabic (D31). **Geist Mono** is the one partner, for versions, paths, keyboard shortcuts and code only. Weights 400 and 500. Arabic gets larger text (15 px) and 1.65 line height, never letter spacing.
  - **Radius:** 6 px controls, 8 px buttons, 10 px inputs, 14 px cards (`--radius: 0.625rem`).
  - **Motion:** springs critically damped and under 300 ms; the bouncy password reveal and the 0.5 s morph are gone (BRIEF §4.3).
  - **Moments:** the platform's block canvas, drawn as a plan on squared paper, the client's blocks in fresco pigments (ochre pages, verdigris collections, lapis forms) and the core in grey; the border beam while a project generates. In the back office, the client's own content.
  - **Signature:** the core seal next to a project's name (intact or changed, BRIEF §2.2); in the back office, the language chip on every translatable field.
  - **Copy:** no greeting (the back office's home is titled by its place and the date), real plurals through `Intl.PluralRules` (`{n, plural, one {…} other {…}}` in the catalogues, Arabic phrased as "label: n"), built-in role names in the interface language unless the site renamed them.
- **Changes BRIEF §4.2's "one font"** by adding a mono partner for metadata only.
- **Considered:** Majorelle blue as the accent (closest to the old blue); keeping Tailwind's blue `#2563eb` and Inter (the template look the audit flagged).
- **Decided by:** Luzi, 2026-12-19 ("Yes, as proposed"); the exact values are Claude's, open to review.

## D96. A mature shell: sidebar, page header, settings

- **Decision:** both apps share one frame, after Linear and Supabase (the references are in `docs/PLAN-design-maturity.md`):
  - **Sidebar:** 240 px with 32 px rows and 16 px icons, one step darker than the page; the logo (or the client's mark) and the fold toggle at its top, `[` or Ctrl+B to fold it; search as its first row; at the bottom, Settings (platform) or the user (back office). Project rows carry a monogram on a fresco pigment instead of the same cube.
  - **Page header:** one 48 px row on every screen: the breadcrumb, whose last step is the page's only h1, then the page's actions at the end (`PageHeader` in the platform, a portal slot `PageActions` in the back office). No empty top bar, no title repeated under it, no second sticky toolbar in the editors.
  - **Settings:** a dialog with a list of sections, as in Claude's desktop app and Linear (General: appearance with theme previews and language; Keyboard shortcuts; About with the credits), opened from the sidebar, the command palette and Ctrl+,. The back office's user menu keeps only My account, Settings and Sign out.
  - **Icons:** Phosphor stays (BRIEF §4.4); no two nav rows share a glyph (settings screens and collections get one from what they are); no icons on section headings.
  - **Lists:** cards or a list on the platform's home (kept per machine); the back office's collections as a table after Beautiful UI's Filter Table.
  - **Motion:** 100 ms hover, the sidebar's spring critically damped, tab contents switch instantly; entering a project from its card runs libraries.dev's distortion wave in terracotta (pointer only, a crossfade under reduced motion).
- **Considered:** keeping the top bar with the toggle and search (the layout Luzi called immature); a settings page instead of a dialog.
- **Decided by:** Luzi asked for the pass (2026-12-19, "mature… like Linear and Supabase"); the layout is Claude's, open to review.

## D97. The new client wizard as a step list

- **Decision:** two columns: a vertical list of the seven steps (number, or a check once done, and the step's answer under its name, so the list is also the summary and jumps back), and the current step in a panel with Back and Next in its footer. No horizontal stepper, no connector lines.
- **Considered:** Supabase's single form with labelled rows; ReUI's horizontal stepper (the one Luzi found ugly, and broken: clipped numbers).
- **Decided by:** Luzi (delegated: recommended answer taken, 2026-12-19).

## D98. Loading: skeletons for known shapes

- **Decision:** a skeleton at the real size of what loads (project cards, rows, the workspace's outline); the Thinking orbs stay for waits with no known shape (AI, generation). Empty states follow Vercel's Geist pattern: icon, title, one line, one "verb noun" action.
- **Changes BRIEF §4.5:** the orbs are no longer "the single loader".
- **Decided by:** Luzi (delegated: recommended answer taken, 2026-12-19).

## D99. Component libraries: Rare UI accepted, what is used from each

- **Decision:** Luzi lifted the brief's "Rare UI not used" (2026-12-19: "I give you permission to use it"). Its licence is **MIT + Commons Clause + attribution** (rareui.com/terms, its LICENSE): projects that ship a component must show a visible link to rareui.com, and the components may not be sold or redistributed as components. FrescoKit meets the first with the credits in Settings → About (both apps) and keeps the notice in each copied file. **Open risk, Luzi's to judge:** `@frescokit/admin` is copied into every client project, which may count as redistributing the components "in a bundle"; if that matters, the four Rare UI files can be swapped for our own.
- **Used:**
  - Rare UI (`packages/ui/src/rare/`, adapted to our tokens and right-to-left): theme selector (Settings), OTP input (sign-in code), animated counter (back office dashboard), hook sidebar as `HookRail` (the editor's sections). Not used: password input (it places its caret with physical left offsets, wrong in Arabic), delete button and AI status (no place yet that needs them).
  - Beautiful UI (MIT, copy-paste): the Filter Table pattern (collection lists), the Code Block's diff (upgrades). Its components import Central Icons, which need a licence key: none copied.
  - libraries.dev (MIT): distortion waves (`distortion-waves`, entering a project); border beam and Thinking orbs as before.
  - beUI (MIT): as before. Its Timeline was looked at for the upgrade history and left out: a horizontal scrubbing ruler laid out with left and right.
- **Decided by:** Luzi (the libraries and Rare UI's use); which component goes where is Claude's, open to review.

## D100. More Rare UI: folders, code blocks, the dial, the sidebars, the inputs

- **Decision:** Luzi asked (2026-12-19) for these Rare UI components where they fit; each is adapted in `packages/ui/src/rare/` with its licence notice (D99):
  - **Folder:** each project card on the platform's home leads with a folder in the project's own colour (a hue from its name, shared with its sidebar initial); its papers lift on hover and fan out on open, and the wave into the project takes the same colour.
  - **Code block:** read-only core files in the Code tab (instead of a read-only Monaco) and job output (generation, upgrades), highlighted with `prism-react-renderer` (MIT) in terracotta.
  - **Orbit list:** the platform's upgrade history, turned one commit at a time with its details beside it, once a project has three or more; a shorter history stays a list.
  - **Bounce sidebar:** the Settings dialog's section list. **Hook sidebar:** the editor's sections (D99). **Proximity sidebar:** the Upgrades view's sections, as a minimap on its end edge (wide screens).
  - **Inputs:** OTP input (sign-in code, D99), password input (sign-in, and My account with its strength meter for the new password), delete button (the item editor's delete asks in place; deleting from the list's menu keeps its dialog), theme selector (D99).
- **Not used, and why:** the duration picker and the task list (nothing in either app takes a duration or is a to-do list; using them would invent features), the waitlist envelope (a marketing sign-up form). The main sidebars keep beUI's: Rare UI's three are text-only lists without the icon rail and folding.
- **Adaptations common to all:** our tokens and accent, labels from the catalogues, logical positions or a pinned left-to-right where the thing is a picture, code or a password, timings under 300 ms and less overshoot (BRIEF §4.3), still under reduced motion.
- **Also:** the shadcn MCP server is configured for Claude Code (`.mcp.json`, `shadcn` as a dev dependency), so later sessions can pull Rare UI components through it.
- **Decided by:** Luzi (which components); where each goes is Claude's, open to review.

## D101. The AI orb, exporting a project, the wizard's rail, the font dial, Rare UI's toast

- **Decision (Luzi, 2026-12-19):**
  - **AI helper:** the "Help me write this" button with a sparkle becomes Rare UI's **matrix orb** in a round button (still named "Help me write this" for screen readers, with a tooltip); it wakes (thinks) when pointed at or focused, and while the helper is open.
  - **Export instead of Open in VS Code:** the project's header has **Export**: the whole project as a .zip (`GET /api/projects/:id/export`), without `node_modules`, builds (`dist`, `target`), `.git` or `.env` files (secrets; `.env.example` stays). Written with Node's zlib (deflate, CRC-32), no dependency; Windows' own unzip reads it. "Open in VS Code" moves to the command palette inside a project. **Changes BRIEF §4.1**, which had an "Open in VS Code" button.
  - **Wizard:** its seven steps sit on Rare UI's **hook sidebar** (the rail hooks into the current step; done steps show their answer; later ones stay locked until earlier ones are valid).
  - **Orbit list:** moved from the upgrade history (a short list there, which the dial repeated round) to the wizard's **site font**: it turns through common site fonts on Google Fonts, says which also draw Arabic, and the field under it takes any other font. The history is a plain list again.
  - **Notifications:** every toast in both apps is Rare UI's **toast** (on Sonner, MIT; corners by `figma-squircle`, MIT), with our status colours, a translated close button and region name, at the end corner in the reading direction. Same `toast.success / error` calls as before.
- **Decided by:** Luzi (what); how each is placed is Claude's, open to review.

## D102. The back office's sign-in page, its date field, its empty states

- **Decision (Luzi, 2026-12-19):**
  - **Sign-in and code pages:** two halves on wide screens. The form half has the site's mark and a language switch at the top, the form in the middle (360 px), and the copyright at the bottom. The other half is the **brand panel**: the client's colour with depth made from that one colour only (lighter at the top, deeper at the bottom, a soft light, a faint grid, film grain), and a tilted glimpse of the back office drawn in its own shapes and tokens. It shows the real section names and the site's name, and bars instead of numbers, so it invents no data. The panel is hidden on small screens and mirrors in Arabic.
  - **Equal fields:** the e-mail and password fields share one width and one height (taller on this page, `h-10`). Rare UI's password input had kept its demo width (`max-w-xs`); it now fills its column everywhere and matches our inputs (`h-8`, `rounded-md`). Its **strength bar** shows when signing in too (Luzi's call).
  - **Code page:** the six slots stretch to the form's width (new `stretch` option on the OTP input); "Use another account" becomes a back link above the title; the resend link sits under the button ("Didn't get it? Send a new code").
  - **Date field:** a small date picker of our own (`@frescokit/ui/date-picker`) replaces the browser's, whose format followed the browser's language, not the interface's (a French back office showed `12/18/2026`). It formats with `Intl` in the interface language, starts the week where the locale does, and moves by keyboard (arrows, Page Up/Down, Home/End). The activity log and privacy filters keep the browser's field for now, since they need to be cleared. TODO(frescokit) if a client asks for it.
  - **Widths and empty states:** every list screen uses one column (`max-w-5xl`, `p-6`; the media library was wider, collections padded differently). The media library's empty state has an icon and a line saying how to add files. The home screen's empty lists say what will appear there.
- **Alternatives:** react-day-picker for the date (MIT, but a new dependency for one field); a centred card for sign-in (calmer, but no place for the client's colour, which Luzi wanted richer).
- **Decided by:** Luzi (what); the layout and panel are Claude's, open to review.

## D103. Writing with AI gets its own page; a bigger orb

- **Decision (Luzi, 2026-12-19):**
  - **Its own page:** the matrix orb in a project's header is now a link to `/projects/:id/ai` ("Write with AI"), not a button that opens a side sheet. The page has three states:
    - **Write:** the orb, one sentence on how it works, and a composer card (the request, the CLI switch with its version and sign-in, Ctrl+Enter or Start).
    - **Working:** a large thinking orb, Stop, and the activity under it.
    - **Review:** the files on one side and the selected file's diff on the other, with Apply and Discard at the top. Applying returns to the project's Code tab.
  - **The orb:** 44 px with 9 × 9 dots (it was 30 px with 13 × 13, which read as a smudge). There is no hover surface behind it: the orb waking (thinking) is the hover state.
- **Alternatives:** a wider sheet (still covers the project and is cramped for a diff); a tab next to Code (the AI is optional and absent when no CLI is signed in, so a tab would come and go).
- **Decided by:** Luzi (own page, bigger orb, no hover container); the layout is Claude's, open to review.

## D104. Rare UI's AI kit on the Write with AI page; the orb drawn closer; web search per request

- **Decision (Luzi, 2026-12-19):**
  - **The AI kit:** the page is drawn with Rare UI's AI kit, adapted in `packages/ui/src/rare/`:
    - **Prompt box:** the composer at the bottom. Enter sends, Shift+Enter breaks the line, and the button turns into Stop while a run goes. It has one effort only, since our CLIs take no effort level, so there is no hold-to-charge.
    - **Model picker:** in the box's action row, choosing Claude Code or the Codex CLI, with each one's version and sign-in. This also fixes the Start button wrapping when Codex was chosen.
    - **Inline AI status:** thinking, reading the project, researching, writing, then "Worked for 12 s" or "Failed after…", with the file it is on.
    - **Web search:** the pages looked up, when the web is on.
    - **Streaming response:** what the AI says, word by word, with a copy button.

    The run reads as a thread: the request, its status, the searches, the answer, then a card that opens the review (files and diff, Apply / Discard).

  - **Adaptations:** our tokens, Geist, Phosphor instead of Lucide, labels from the catalogue (real plurals), logical classes (positions measured in JavaScript stay physical, in inline styles), a ResizeObserver hook instead of `react-use-measure`. Web Search's citation and answer helpers are left out. Each file keeps Rare UI's notice; the credit stays in Settings → About. No new dependency.
  - **Web search, per request:** a "Search the web" switch, off by default and shown for Claude Code only. When on, that one run may use `WebSearch` and `WebFetch` (still never `Bash`); otherwise both stay disallowed as in D65–D69. The activity keeps a search's query and a fetch's address, which the page shows as sources. Favicons are not loaded from the sites (no requests to third parties); each source gets a lettered tile.
  - **The orb, closer:** the matrix orb gets a `zoom` option. In the project header it stays 44 px but draws 11 × 11 dots at 1.9× inside a circle, so fewer, bigger dots show their motion, like Rare UI's demo.
- **Alternatives:** keeping web search off entirely (the component would never show anything); a separate setting for the web (it is a choice per request, and the switch sits where the request is written).
- **Decided by:** Luzi (the kit, the closer orb, the Start fix); the web switch's default (off) and scope (Claude Code only, search and fetch only) are Claude's, open to review.

## D105. Conversations on the Write with AI page, shared by Claude Code and Codex; the orb takes the accent

- **Decision (Luzi, 2026-12-19):**
  - **Conversations:** each project has conversations with the AI. They are listed beside the open one: new, search, grouped by Today / This week / Older, renamed in place, deleted in place with Rare UI's delete button. Each has its own address, `/projects/:id/ai/:conversation`. A conversation is titled from its first request until it is renamed. Every turn keeps its request, the AI that answered, what it said, its tool lines (reads, edits, searches), the files it changed, and how it ended (applied, discarded, stopped, failed).
  - **Stored in the platform's home**, as `~/.frescokit/conversations/<project id>/<id>.json`, written whole then renamed. They stay private to the machine; the client's repository stays clean.
  - **One context for both CLIs:** a conversation is the platform's, not a CLI's session. Before each request, the CLI that takes the turn, Claude Code or Codex, gets "the conversation so far": each earlier request, who answered, what it said, which files it changed, and whether they were applied, discarded or still on the copy. So switching from one CLI to the other mid-conversation loses nothing. The newest turns are kept whole; older ones shrink to their request and files, then drop, so the context stays under 12,000 characters. The rules come first and the request last, as before.
  - **Follow-ups build on one working copy:** a turn carries on the copy left by the turn before ("now add a test for it"). The review shows everything changed against the project, and Apply or Discard settles all pending turns at once; the next request then starts on a fresh copy. A failed follow-up keeps the copy with the earlier turns' changes. If the platform restarts, copies are gone, and pending turns are marked discarded.
  - **API:** `GET/POST /api/projects/:id/conversations`, `GET/PATCH/DELETE …/conversations/:cid`, `POST …/:cid/turns` (a job, as before), `POST …/:cid/apply`, `POST …/:cid/discard`. Stopping a run uses the run's cancel route, as before.
  - **The orb's colour** is the theme's accent (`--primary`, resolved for the canvas) instead of a fixed hex, so it is always FrescoKit's terracotta (or a client's colour in the back office).
- **Alternatives:** each CLI's own session (`claude --resume`, Codex threads) — each would only know its own turns, so switching would lose the context; conversations committed in the project (`.frescokit/`) — shared with the team, but AI chats would land in the client's git history (Luzi chose the home folder).
- **Decided by:** Luzi (conversations, the shared context, the home folder); the details are Claude's, open to review.

## D106. A plain spinner instead of the thinking orbs; fonts never inlined; the activity log waits for its writes

- **Decision (Luzi, 2026-12-19):**
  - **The loader** is a plain 12-bar spinner, as Vercel's Geist draws it, in the muted text colour, 18 px, shown after 200 ms as before. The bars fade round the circle and hold still, shaded, under reduced motion. The thinking orbs read as "the AI is thinking", not "loading" (Luzi), so they are gone; the `thinking-orbs` package is removed. The AI's own moments keep their own signs: the matrix orb and the inline AI status (D104). `Spinner` is exported for buttons and rows. **Changes BRIEF §4.5 / §4.6** (libraries.dev's Thinking orbs as the loader) for good.
  - **Fonts are files:** both apps' Vite builds never inline a font (`assetsInlineLimit` refuses `.woff2/.woff/.ttf/.otf`). Some subsets of IBM Plex Sans Arabic were small enough to be inlined as `data:` URLs, which the back office's content security policy (`font-src 'self'`) rightly refused, with errors in the console. The policy stays as strict as it is.
  - **The activity log waits for its writes:** audit lines are written after the response, without holding it up; the log's list, CSV and filters now wait for those still in flight, so an action done just before always shows. It made a test flaky on CI.
- **Alternatives:** allowing `data:` in `font-src` (loosens the policy for nothing); a ring spinner (Geist's bars read better at small sizes).
- **Decided by:** Luzi (no orbs for loading); the spinner and the two fixes are Claude's, open to review.

## D107. The way into Write with AI is a button beside Export

- **Decision (Luzi, 2026-12-19):** the bare 44 px orb in a project's header did not line up with the rest of the row (it was taller than the buttons and sat off their baseline). It is now an outline button like Export: the same 32 px height, radius and type, labelled "Write with AI", with Rare UI's matrix orb as its icon (20 px, 5 × 5 dots drawn closer so they read at icon size). The orb wakes when the button is pointed at or focused, and the tooltip still says what the AI can write. This replaces D104's 44 px orb in the header; the large orbs on the Write with AI page stay.
- **Alternatives:** a smaller bare orb (it lines up, but an unlabelled dot cluster says little); an icon-only button (the same, with a frame).
- **Decided by:** Luzi (it must line up); the button is Claude's, open to review.

## D108. The wizard's logo upload and fixes, exports in three folders, projects from a .zip, real AI sign-in, project activity

- **Decision (Luzi, 2026-12-19):**
  - **Wizard fixes:**
    - The site font dial no longer plays by itself (Rare UI's orbit list has `autoPlay` on by default, and each turn changed the font). It moves only when turned.
    - The default language list is as wide as its trigger. The wizard's card no longer clips it, so Arabic shows; the card's footer is rounded instead.
    - While a project generates, a panel says so: a spinner, "Generating <name>", what it is doing now (the job's last line) and the time taken. The button shows a spinner.
  - **Logo upload:** beUI's attachment upload, drop or browse: PNG, SVG, JPEG or WebP, up to 1 MB, one file. An address still works instead. The file goes to `custom/assets/logo.<ext>` in the new project (written by `create` before git starts), and the site's `brand.logo` is `/assets/logo.<ext>`.
    - The core servers now serve `custom/assets/` at `/assets` through `@frescokit/api`'s new `assets` option: files only, no listing, no dotfiles, and a `sandbox` content security policy, so an SVG opened on its own runs nothing. This is a core change for every client: `@frescokit/cli` 0.7.0, `@frescokit/api` 0.7.0, with upgrades.
    - beUI's upload comes from its registry: Phosphor instead of Lucide, logical classes, its texts in French and Arabic in the library catalogue.
  - **Export in three folders** (Luzi: each part's files in its folder, and in no other place, connected as needed). The .zip holds `<name>/`:
    - `backend/`: the server (core/, custom/, package.json…).
    - `backoffice/`: the back office's built package, `frescokit-admin-*.tgz`, and a README.
    - `frontend/`: the project's `front/` files if it has any, else a README on what the front end reads from the API.

    The backend points at `file:../backoffice/…` in package.json, package-lock.json and core/manifest.json, so `npm ci`, `npm start` and `npm run check` work in `backend/` (checked: "core intact"). Its README says how to build the Docker image, whose Dockerfile reads core/vendor. Projects on disk keep their single-folder layout.

  - **Add an existing project from a .zip:** the dialog also takes a .zip (beUI's upload, up to 300 MB). It is unpacked into the projects folder under its name, then installed, as a job, and opened.
    - A FrescoKit export is joined back into one project (the back office back in core/vendor, its links undone); a plain zip of a project works too, with or without a folder around it.
    - The reader refuses encrypted entries, absolute paths, `..` and zip bombs (512 MB inflated).
    - A folder can still be given by its path.
  - **The real AIs:**
    - The AI button shows once Claude Code or the Codex CLI is installed, signed in or not.
    - With none signed in, the page shows each one: "Sign in" runs the CLI's own browser login (`claude auth login --claudeai`, `codex login`, never an API key, `POST /api/ai/:cli/login` as a job), or its install command when it is missing.
    - A CLI that is installed but signed out gets a "Sign in" link under the composer.
    - The review server uses this machine's CLIs with `E2E_REAL_AI=1`; the tests keep the fakes.
  - **The conversation list folds away:** a button in the AI page's header (like the main sidebar's), remembered between visits.
  - **Activity:** a project's new Activity tab shows Rare UI's GitHub activity, drawn from the project's own git history (`git log`, the last year; nothing is fetched from GitHub). The panel lists who made the most commits, and the latest ten commits follow. Months and days are in the interface language.
- **Alternatives:**
  - Projects laid out in three folders on disk (a core change for every client; not needed for the export).
  - The logo inline in the site definition (a data: image).
  - GitHub's API for the activity (needs an account, sends requests out).
- **Decided by:** Luzi (all of the above, the export's strict separation, the assets folder, unpacking into the projects folder, the activity on the project page); the details are Claude's, open to review.

## D109. A project's back office, from its page: run it here, or open production

- **Decision (Luzi, 2026-12-19):** a "Back office" button in a project's header, beside Write with AI and Export. Its panel shows:
  - the run's state (stopped, starting, running on a port, failed), with Run, Open, Restart and Stop
  - the administrator to sign in with
  - the latest sign-in code the project sent
  - the server's log
  - the production back office (`<address>/admin`) when the project has a production address
- **Run here** (`GET/POST /api/projects/:id/run`, `POST …/run/stop`):
  - It installs the project when it has no `node_modules`, runs `npm run build`, then starts `node dist/core/server.js` on a free port. Nest and Spring Boot cores start their second process themselves, so a Spring project needs Java. It waits up to four minutes for `/api/health`.
  - The project's `.env` is never read or written.
- **Its database:** the platform keeps one PostgreSQL of its own (`embedded-postgres`, MIT, data in `~/.frescokit/postgres`) and one database per project. Its password and last port are in `postgres.json`; if a PostgreSQL left running by a killed platform still answers, it is reused rather than started twice.
- **Per project** (`~/.frescokit/runs/<id>.json`, readable by its owner only): the database name, a session secret, and a first administrator (`admin@<name>.test` with a random password, created on the first run). Uploads go to `runs/<id>/uploads`.
- **Sign-in codes stay here:** the project's mail goes to a mail catcher the platform runs on 127.0.0.1, a minimal SMTP server that keeps messages in memory and never relays. The panel shows the latest code; the two-step sign-in stays on, as in production.
- **Stopping:** each run stops with Stop. Everything (runs, mail catcher, PostgreSQL) stops when the platform gets SIGINT or SIGTERM. A platform killed outright leaves PostgreSQL running, and the next launch reuses it.
- **Checked by hand:** atlas-motors was built, its database made, its server started on its port, and its back office reached; signing in with the shown administrator and the caught code worked. Tests cover the mail catcher (nodemailer, as the project sends; base64, quoted-printable, encoded subjects).
- **Alternatives:**
  - The production link only (nothing to open before deploying).
  - Using the project's own `.env` and a PostgreSQL the user installs (more set-up, and it could touch the client's settings).
  - Turning sign-in codes off locally (a different flow from production).
- **Decided by:** Luzi ("as proposed"); the details are Claude's, open to review.

## D110. The back office inside the platform: a Back office tab

- **Decision (Luzi, 2026-12-19):** each project page has a **Back office** tab, beside Activity. It runs the project here (D109) and shows its back office in a frame, at full height, for a quick look. A bar above it shows the address, the local administrator, Reload and "Open in a new tab"; real work belongs in the new tab, where the back office has the whole window and the browser's address bar and shortcuts. The header's Back office button and its panel (D109) stay.
- **Framing, for local runs only:**
  - The back office refuses every frame (`frame-ancestors 'none'`, `X-Frame-Options: DENY`, D27), and production keeps that.
  - `@frescokit/api` 0.8.0 adds `adminFrameAncestors` (env `ADMIN_FRAME_ANCESTORS`): local origins only (`localhost`, `127.0.0.1`, `[::1]`), anything else ignored.
  - When it names one, the policy allows exactly that origin and `X-Frame-Options` goes, since it cannot name an origin.
  - The platform sets it to its own address, as the browser reached it, when it runs a project. The project's `.env` is untouched.
- **Older cores:** a project vendoring an engine before 0.8.0 ignores the setting. The runner checks the back office's policy once the project answers; when it does not allow the platform, the tab says so, points to the Upgrades tab, and offers the new tab.
- **Checked:** a new project (Frame Garage) was generated, run from the tab, shown in the frame, and signed in to inside it, with the administrator and the caught code; the session cookie works there (same site, other port).
- **Alternatives:** the new tab only (no quick look); a frame for every project without the API change (impossible: the back office refuses frames).
- **Decided by:** Luzi (both: the tab for a look, a new tab for work); the details are Claude's, open to review.

## D111. The desktop app: Tauri 2 (Rust) in desktop/, the platform's own screens, updates from GitHub releases

- **Decision (Luzi, 2026-12-20):** the platform also comes as an installable app, in `desktop/` at the repository's root, Windows first.
  - **Rust and Tauri 2, never Electron** (Luzi: fast and light). The shell is a small Rust program using the system's web view (WebView2 on Windows).
  - **Exactly the web version, pixel for pixel:** the window opens the platform's own address, so the screens, components (Rare UI, beUI…), animations and transitions are the same build of the same code. There is no second copy to keep in step.
- **How it runs:**
  - The app carries a Node.js (this machine's `node`, as Tauri's sidecar) and a staged copy of the built platform and engine packages (`desktop/scripts/stage.mjs`: the repository's layout, production dependencies only, about 165 MB unpacked, mostly PostgreSQL's binaries).
  - It starts the server on port 4472 when free; the platform keeps its choices per address, and a new port at every launch would forget them.
  - It shows a splash meanwhile: the mark, its terracotta passing from tile to tile, clockwise, a cross-fade about 300 ms a tile, still under reduced motion.
  - Then it opens the platform. Links to other sites open in the browser.
  - Closing the app calls `/api/quit` (only the app's server has it), which stops the runs and the local PostgreSQL, then ends the server.
- **Desktop extras, in the same screens:**
  - a folder picker in "Add an existing project"
  - **Settings → Updates:** the version, "Check now", "Install and restart" with progress, and "Check when FrescoKit opens", on by default, which shows a toast with "View". In a browser, the same section says how to update there.
  - **Settings → This computer:** Node.js 22+ and npm and git (every project needs them), Java 21+ (Spring Boot only), and the optional AIs, found or not, with the install command for this system (`GET /api/system`).

  The page may use, from `localhost` only: the updater, the folder picker, opening links, and restarting.

- **Updates from GitHub releases:**
  - Tauri's updater, with FrescoKit's own signing key (free, separate from a Windows certificate). The public key is in `tauri.conf.json`; the private key stays outside the repository.
  - Pushing a tag `v<version>` runs `.github/workflows/desktop.yml` (Windows): the installer, the signed update files and `latest.json` as a release.
  - The app reads `latest.json` without signing in. The repository is private, so the releases need a place anyone can read: to be decided by Luzi.
- **Not yet:**
  - Code signing: Windows SmartScreen warns on first open until a certificate (Azure Trusted Signing, or a certificate on a token or cloud HSM) is bought by Luzi.
  - macOS and Linux builds: later, on GitHub's runners.
  - Notifications.
- **Alternatives:**
  - Electron (heavier; Luzi refused it).
  - Rewriting the server in Rust (most of its work is starting npm, git, the AIs and the projects).
  - Using the system's Node.js for the server (the bundled one guarantees a version; projects still need the system's npm).
- **Decided by:** Luzi (Tauri/Rust, root folder, Windows first, identical screens, automatic updates and the Settings section); the details are Claude's, open to review.

## D112. No copy of Legacy in the repository

- **Decision (Luzi, 2026-12-20):** Legacy's project is a reference, kept read-only outside the repository (`C:\Users\Luziv\reference\`); what FrescoKit took from it is its own engine (the packages, written fresh). `clients/legacy` (Legacy's site definition, its server, its tests and the copy of Legacy's Next.js site) is deleted.
- **Consequences:**
  - The two-client test (D41) uses the starter and a site made from the wizard's choices (other languages, other modules) instead of Legacy's site.
  - Importing a Legacy-engine site (D89–D93) still tests on the made-up fixture, and against a scratch copy of Legacy's backend only when `LEGACY_BACKEND_DIR` is set.
  - The repository's history still holds the deleted files until it is rewritten; that is a separate decision, needed before the repository is made public.
- **Supersedes:** D16, D18 and D24 as far as they keep Legacy's code in this repository.
- **Decided by:** Luzi.

## D113. The installed app is tested as installed, before every release

- **What went wrong:** 0.7.0 and 0.7.1 installed but did not start. Two causes:
  - Node 22 cannot start a script from Windows' extended-length paths (`\\?\C:\…`), which Tauri gives for the install folder. Fixed in 0.7.1: the shell passes plain paths.
  - npm links the workspaces into `node_modules/@frescokit`, and the installer keeps no links, so the installed platform could not find `@frescokit/cli`. Builds run from the repository never showed it.
- **Decision:**
  - `desktop/scripts/stage.mjs` turns each link into a small real package that re-exports the staged one (the packages keep the repository's layout, which the platform relies on), and fails if any link is left.
  - `desktop/scripts/smoke.mjs` installs the real installer silently into a temporary folder (its own home folder), then checks the files, opens and closes the app, and drives the installed platform through real work: the session, the tools check, the module library, a new project (installed engine, npm install, build), running it on the platform's PostgreSQL until its API and back office answer, stopping it, quitting, and uninstalling.
  - The release workflow publishes a draft, runs the smoke test on the runner, and only then makes the release public.
  - In the app, promoted modules go to `~/.frescokit/modules`: the install folder is replaced by every update.
  - PostgreSQL refuses administrator rights, and embedded-postgres starts `postgres.exe` itself: on Windows, when the platform runs elevated, it starts and stops the database with `pg_ctl`, which drops those rights (found by the smoke test on GitHub's elevated runner).
  - Each release page shows that version's section of `desktop/CHANGELOG.md` (Added, Changed, Fixed; plain language, no emojis, Luzi); a tag without a section fails the release.
- **Alternatives:** testing the unpacked build only (it keeps the links, so it would have passed); a hand check of each installer (slow, and missed both bugs).
- **Decided by:** Claude, after Luzi asked for the tests that make the installed app run correctly; open to review.

## D114. The first-launch onboarding; Write with AI without the CLIs' noise, with image generation and thinking orbs

- **Decision (Luzi, 2026-12-20, "Yes, as proposed"):** a first-launch onboarding, so a colleague who just installed FrescoKit is ready before creating a project.
  - **Five steps**, full window: welcome (language, theme, three quiet facts), this computer's tools (Node.js 22+, npm, git, Java 21+ for Spring Boot), the optional AIs (sign in), the projects folder, then where to start (create a project, add one, or the dashboard).
  - **A missing tool never blocks:** "Continue anyway" says what will fail until it is installed (Luzi's choice).
  - **One-click installs on Windows** (Luzi's choice): `winget` for Node.js, git and Java (Windows shows its own permission prompt), `npm install -g` for the AI command lines. Fixed commands per tool, never text from the request. Elsewhere, the command to copy.
  - **The PATH is read again from Windows** after an install and on "Check again": a running process does not see a new tool otherwise.
  - **The same in the browser version** (Luzi's choice). It shows until finished once (`setupDone` in `platform.json`; someone who already has projects never sees it). Settings → General → Run setup again opens it later.
- **Its layout (Luzi's corrections):**
  - **No card:** the content sits on the page itself, beside a sidebar with Rare UI's Rail TOC. The TOC is adapted to follow the current step instead of scrolling: its paper plane, in the accent, flies to the step, and each finished step shows its answer under its name. It is mirrored for Arabic.
  - **The projects folder is chosen, not typed:** Browse… opens the system's own folder picker. In the desktop app that is Tauri's dialog. In the browser, it is one the local server opens (PowerShell's folder dialog, macOS `choose folder`, or `zenity`). It is typed only where there is no picker.
  - Long paths are shortened in the middle (`C:\…\onb\clients`), with the full path on hover.
- **Write with AI:**
  - **Codex runs without the person's own Codex setup** (`--ignore-user-config`, their sign-in only), `--ephemeral`, `approval_policy=never`, and on Windows `windows.sandbox=unelevated` (the sandbox that needs no setup; without it the copy is read-only). Their MCP servers and plugins no longer start and fail, and the "ask a human for approval" warning is gone.
  - **A CLI's own diagnostics (stderr) stay out of the reply,** shown only when the run fails.
  - **Image requests** show beUI's image-generation animation while they run (MIT, copied with Phosphor icons and logical positions, on the start side under the reply). The image the AI made then shows in place, from the working copy while pending, from the project once applied (`GET /projects/:id/ai/image`: images only, inside the project, an SVG cannot run anything).
  - **libraries.dev's thinking orbs** (MIT) return as the AI's own sign while it works (Luzi): working, searching, solving and composing for its four states, in the terracotta accent. D106 keeps them out of loading.
  - The CLI that answered last stays selected for the next message.
  - **Codex searches the web too** when the request allows it (Luzi): its own `--search`. Its searches and opened pages show like Claude Code's. D104 had it for Claude Code only.
  - **While an image generates, the animation has the finished image's frame** (up to 448 px, 4:3), so the image appears in its place with no jump (Luzi).
  - **The conversation list's toggle is in its own header,** beside New conversation (Luzi: not in the page's header). Folded, a slim rail keeps Reopen and New conversation.
- **Settings → Updates** says in plain words when updates are not published yet (with the Releases page), or that there is no connection, instead of the updater's raw error.
- **Alternatives:** blocking until every tool is installed (it would stop someone who only needs part of it); a guided install with links only (slower, error-prone); keeping the person's Codex config (it is theirs, made for their own work, not for a non-interactive edit in a copy).
- **Decided by:** Luzi (the onboarding and its choices, the Rail TOC, no card, browsing for the folder, the orbs, the image animation); the details are Claude's, open to review.

## D115. The Atelier: the AI harness, with its own place, choices, skills, shared instructions and memory, and usage

- **Decision (Luzi, 2026-12-20; the details delegated to Claude overnight):** Write with AI becomes the Atelier, a complete harness for Claude Code and Codex, with one context per project. The plan is `docs/PLAN-harness.md`.
- **Name:** "Atelier", the fresco painter's workshop (the same word in French; "المرسم" in Arabic). It replaces "Write with AI" on the button, the page, the breadcrumb and the sidebar.
- **Its place:**
  - An entry in the main sidebar opens the last project worked on, or a choice of projects.
  - A switcher in the breadcrumb changes project.
  - A project's page keeps one button into the Atelier on that project.
  - The old `/projects/:id/ai/...` addresses lead to the same conversation in the Atelier.
  - The project's Back office tab and button stay, and share one runner with the Atelier (Luzi: "go with the suggested").
- **Resizable sidebars:** the main sidebar (200–360 px) and the conversation list (220–440 px).
  - Drag the edge, or use the arrow keys on it; a double-click resets.
  - The width is kept between visits. A click on the main sidebar's edge still folds it.
  - Mirrored for Arabic.
- **Model and effort, per CLI:**
  - **Claude Code:** Fable, Opus, Sonnet or Haiku (its aliases for the latest models), with effort from low to max.
  - **Codex:** the models it lists in its own cache, with each model's reasoning levels.
  - One menu, as Claude's desktop app shows it ("Opus · High"), kept per CLI.
  - The server checks every model and effort against these lists before it reaches a command line.
- **Skills from /:**
  - Typing `/` lists the selected CLI's installed skills (Claude Code: the person's, its plugins' and the project's; Codex: its skills folder), with their descriptions. Arrows and Enter pick one, which shows as a chip.
  - Claude Code runs a message starting with `/name` as that skill; Codex is told to use `$name`.
  - Only installed skills are accepted.
- **Shared instructions and memory per project,** in the platform's data (`atelier/<project>/`), given to every request of both CLIs before the conversation:
  - The person writes the instructions.
  - **The AI saves memory by itself, as Claude's desktop app does (Luzi):** a `MEMORY:` line at the end of a reply. It is saved, taken out of the visible answer, and noted under the turn ("Remembered: …").
  - The Instructions & memory panel lists every note, with who saved it and when, to edit, delete or add. A duplicate is kept once.
- **Usage:** tokens (and cost when Claude Code reports it) per turn, from each CLI's last event. The conversation's total sits under the composer, with tokens per model on hover.
- **Codex images:** Codex saves generated images in its own folder; those made during a run are copied into the copy's `custom/assets`, so they show and can be applied. Both CLIs are told to save images there.
- **Connectors, for every project (Luzi):** MCP servers in Settings → Connectors, switched on per conversation from the composer.
  - Presets with a short guide to the key: Playwright (a browser the AI drives to check its own work), Supabase, Neon, GitHub.
  - Claude Code gets a temporary MCP config with only those servers (`--mcp-config`, `--strict-mcp-config`) and their tools allowed.
  - Codex gets `-c mcp_servers.*` overrides in TOML single-quoted strings, which pass the Windows shell untouched, with each server's tools approved (`default_tools_approval_mode=approve`; without it, approvals off refuses every call).
  - Both were checked against real CLIs with a small local test server (`apps/platform/test/fake-mcp`).
  - Every field is checked so nothing can break out of a command line. Secrets stay in the platform's data and are masked toward the page.
  - Connector tool calls show as actions.
- **The terminal, as Claude's desktop app does it:**
  - Persistent shells (PowerShell on Windows) fed line by line, with tabs, live output, history and Stop. No native module, so the installer carries nothing more.
  - It opens in the conversation's working copy (where the AI works, like a Claude session's worktree), or in the project without one.
  - The shells stop with the platform.
- **Commands for the AI,** a switch in the composer, off by default. On, the AI may run commands in its copy (tests, builds, never deploys): Claude Code gets Bash; both get the matching rule.
- **The integrated browser:**
  - A local address shown through a small proxy of the platform's, on its own port. It forwards everything (WebSockets too, for live reload), drops what forbids framing, and adds an overlay script to pages.
  - The overlay picks an element or marks a region, and tells the Atelier by `postMessage`. What was pointed at becomes a chip, sent with the message as context (selector, text, markup; a region with the person's note).
  - Back, forward, reload, the address bar, desktop/tablet/phone widths.
  - The project's run (the runner the project page uses) started, stopped and opened from Servers.
  - Expand, pop out to a window of the app (a new tab in a browser), minimize, resize from its edge. The conversation keeps a readable width, and the list folds to its rail while the browser is open.
  - Applying the AI's changes reloads it when it is open (opening it by itself would fold the conversation list away).
- **The desktop app's permissions** (updates, folder picker, links, restart, windows) now go to the platform's own address only: its usual port (4472) in the capability file, and another port, when 4472 is taken, granted at run time. Before, any page on `localhost:*` had them, which would have included the pages previewed in the browser.
- **Not in this version:**
  - Pixel screenshots of a marked region: the browser's page is on another origin, so the region is described by its elements and the note.
  - Previewing the AI's working copy before Apply: the browser shows the project as it runs.
  - Usage limits per subscription window: the CLIs do not report them to a non-interactive run.
- **Alternatives:**
  - The Atelier inside a project's tabs (too crowded for its panels).
  - Memory proposed for approval (Luzi chose Claude's way).
  - Separate model and effort pickers (they overflowed the composer).
- **Decided by:** Luzi (the harness, its features, memory as Claude does it, the place left to Claude); the rest is Claude's, open to review.

## D116. The Atelier, second pass: the AIs drive its browser, work together, ask, and are steered

- **Decision (Luzi, 2026-12-20, from testing 0.9.0):**
  - **The AIs use the Atelier's browser, as Claude's desktop app does.** Every run gets FrescoKit's own MCP server (`atelier-browser`, `server/browser-mcp.ts`) with `browser_open` ("backoffice" starts the project's run), `browser_snapshot`, `browser_click`, `browser_type`, `browser_press`, `browser_scroll`, `browser_navigate` and `browser_back`.
    - A call goes through the platform (`server/bridge.ts`) to the browser panel in the person's window, which opens itself, carries it out in the page through the overlay, and answers.
    - While an AI acts, the toolbar says who, and its labelled cursor moves over the page: clay orange for Claude, blue for Codex.
    - Checked with the real Claude Code and Codex: each opened the back office, read it, typed into it and answered.
  - **Questions and permissions:** the same server has `ask_person` for both AIs, shown as beUI's Approval Card (options, or the person's own words). Claude Code also sends its permission requests there (`--permission-prompt-tool`), shown as beUI's Tool Approval. Codex in exec mode has no such hook, so it asks questions only.
  - **Steering:**
    - Claude Code runs with stream-json input, kept open until its last answer. A message sent while it works reaches it at once and the run goes on; checked with the real CLI.
    - Codex takes its input once, so the message becomes its next turn on the same copy, and the person is told.
    - Steers show under the request.
  - **Two AIs in one conversation:** `@Claude` and `@Codex` in a message run the AIs mentioned in turn, each on the same copy. An AI hands work over with a `HANDOFF @Codex: …` line, and the other takes the next turn (five turns at most per message). Mentions are coloured in the box, the sent message and the answers.
  - **Progress as they work:**
    - Claude's TodoWrite and Codex's todo list are shown as beUI's Todo List above the thinking status (folded in saved turns).
    - Commands and their output are shown as beUI's Tool Results.
    - Claude Code may use sub-agents (Task) as it sees fit.
  - **Web search and commands are the AIs' to use,** as in Claude and Codex: no toggles.
  - **One picker:** a tab per provider with its mark (OpenAI's from Phosphor, Claude's burst drawn the Phosphor way), its models and its effort, plus its usage limits.
  - **Context, Compact and limits under the message box:**
    - Context used is computed from the last turn's input against the model's window (Claude Code reports it; Codex's from its model list).
    - Compact asks the AI for a summary, which later requests carry instead of the earlier turns.
    - Limits are as the CLIs report them: Claude Code in its stream, Codex in its session files. Nothing is invented.
  - **The message box:**
    - A `/skill` stays in the text, highlighted, and the person keeps typing after it.
    - Files and pasted images are attached as cards, and kept beside the AI's copy, out of its changes. Codex gets images with `-i`.
    - Picks and regions from the browser are cards too, each with an optional note.
    - The Stop button is a neutral rounded square, as Claude's.
  - **Generated images** stay in the Atelier (no copy in the project, which fixes the duplicates). They can be downloaded, and go into `custom/assets` only on "Save to project". While one is made, beUI's Agent Progress walks through the steps.
  - **The whole project is editable in the Atelier (Luzi):** `core/` changes are applied, with a warning that an upgrade replaces them; new parts (a front end) may be created. This lifts D41 inside the Atelier only. The code tab keeps core read-only.
  - **Layout and details:**
    - The terminal lives in the right panel with the browser, stacked when both are open. It has a dark surface, the folder in the prompt, errors in red, and tabs per folder.
    - The conversation list became a tree of projects as folders, each with its conversations (beUI's AI Sidebar). It folds with the main sidebar's motion.
    - "New conversation" stays on one line at any width.
    - No "the AI changed nothing" card.
    - Answers style links, file paths and mentions apart.
    - The large orbs use Rare UI's thinking motion.
- **Later the same day (Luzi):**
  - Instructions and memory open as a dialog, as Claude's desktop app shows its memory: the list on the left (the instructions, then the notes by who saved them), the chosen one on the right to read, edit or delete.
  - Light mode's hairlines are a step darker (`--border` #dcd9d4, `--border-strong` #c9c5bf), so inputs and cards show their edges on the platform and in the back office; still one pixel.
  - The Modules tab lists what the project came with (its collections, its forms, the platform's own sections) above the person's modules. A module an AI writes (`custom/modules/<key>.module.json`, the builder's format) is added to the modules index when applied, so it shows there and in the back office.
  - A project's sections (Canvas, Modules, Code, Upgrades, Activity, Back office) move from a tab strip to the main sidebar, under the open project, as Vercel's and Linear's dashboards do. The section is in the address (`?tab=`), and the page gets its full height.
  - Entering the Atelier folds the main sidebar to its rail; it unfolds on demand.
- **A small context (Luzi: 50.5K for "how are you" is not right):**
  - Claude Code gets only the tools it may use (`--tools`) and only the project's settings (`--setting-sources project,local`). The person's plugins, hooks and skills load only when a skill is picked.
  - The meter reads the latest call's context, not the turn's total.
  - Codex's cached tokens are no longer added on top of its input, which already counts them.
  - Measured on a real "how are you": Claude Code 15.5K (from 50.5K), Codex 20.6K.
  - Usage limits are per CLI and per account, so one set of figures serves every conversation of every project. Claude Code's are also kept in the home folder (limits.json), so the next start shows them before its first run; Codex keeps its own on disk. The context meter stays per conversation: each conversation is its own context window, so there is nothing to add up across them.
- In the Atelier's tree, the hover highlight glides from row to row (160 ms, a plain tint under reduced motion), because beUI's own hover (a tint, plus a scrolling label for long titles) barely showed on short conversation titles in dark mode. Row indents use padding-inline-start.
- Claude Code's mark is Anthropic's (Simple Icons, CC0).
- The memory dialog has two sections, Instructions and Memory; the memory lists the notes by who saved them.
- **The model picker** (Luzi's reference: providers, models, reasoning, Standard or Fast, permissions):
  - One window: a rail of the providers the platform found, each marked by its own colour (the cursor and mention colours); the models of the one shown, searchable, Ctrl+1 to Ctrl+9; the model's own reasoning levels; Standard or Fast, for a model with a fast tier; the permissions in a card that opens from the corner.
  - Fast: Codex's priority tier (`-c service_tier=priority`, offered for the models whose cache lists it), Claude Code's `--settings {"fastMode":true}` for Fable and Opus. Claude Code only turns it on when the account allows it (usage credits); its result says so, so the platform never claims Fast is on.
  - Permissions, one for both AIs: Read only (Claude's plan mode, Codex's read-only sandbox), Edit files (the default: acceptEdits, workspace-write), Auto (Claude's auto mode, workspace-write with network), Full access (bypassPermissions, danger-full-access). The server checks the value before it reaches a command line.
- **The + of the message box**, as in Claude's desktop app: Add files or photos (also Ctrl+U), Add folder (up to 100 files, without dependencies, builds or .git), Slash commands, Connectors with a switch each and Manage connectors (opens Settings on Connectors), Permission mode. A permission other than Edit files stays in sight as a chip beside the +. The separate connectors button is gone.
- **Attachments** take any file (25 MB each). A file shows as a card with a tile marked by its type (PDF, PPTX, XLSX, HTML, code…), an image as its thumbnail. Files can be dropped anywhere on the conversation; a dashed terracotta frame says where.
- **Attachments stay with the request**: the cards sit inside the message box, above the text, as in Claude; once sent, the request keeps them (name, size, upload) and the conversation shows them above it, images as thumbnails. The server keeps only uploads that exist.
- **Replies are whole and laid out**: an AI's text was cut at 300 characters (a cap meant for tool lines); it is now kept whole up to 40,000. A command shows once, as its terminal card with its output, no longer also as a bare "Bash" line. Nothing in a reply can widen the conversation: long commands truncate in their card, code scrolls inside its own box (at most 24 lines high), and markdown tables are drawn as tables, aligned as their rule says.
- **Settings → System**: a missing or old tool shows its command with Copy and Install. Install runs only the server's own fixed command (D114); the AI command lines install with npm on every system, the others with winget on Windows.
- **Settings → Connectors**, laid out like Claude's desktop app: your connectors with their service's mark and a switch; a searchable catalogue grouped by type (databases, hosting, code and errors, browser and testing, design, docs, work and payments) with Supabase, Neon, Vercel, Cloudflare Docs, GitHub, Sentry, Playwright, Chrome DevTools, Figma, Context7, Notion, Linear and Stripe; Connect asks for a key only when the service needs one and says where it comes from; a connector of one's own in its own window. The marks come from Simple Icons 16.41 (CC0-1.0, added to the platform); Playwright, missing there, has Phosphor's theatre mask, Context7 a lettered tile. Vercel's MCP server is documented for OAuth sign-in; the token field is offered for it but not verified with a real account.
- **Usage window** (Luzi's reference), from the platform sidebar: Cost, Tokens and Limits over 24 hours to 90 days, all providers or one. Read from the CLIs' own session logs (server/usage.ts: about 790 MB here, 5 s the first time, then cached per file in the home folder) and Claude Code's own price table in ~/.claude.json; Codex keeps no prices, so its cost says so. Claude Code keeps its limits nowhere on disk, so the Limits view can ask it with one tiny Haiku request.
- **Forge**: the Atelier is called Forge, under its own sidebar heading, Create; Clients are Projects. The addresses stay /atelier and /.
- **Connectors already set up** show on the Connectors page: Claude Code's own list (`claude mcp list`: the person's claude.ai connectors with their state, and its settings' servers) and Codex's config.toml. A claude.ai connector that needs it signs in where Claude Desktop does, on claude.ai's Connectors page. Each catalogue entry links to the page that creates its key. In Forge, a connected claude.ai connector can be switched on per conversation, for Claude Code only: then its account connectors load through tool search (measured: about 38K of context instead of 618K for all 801 tools), the chosen ones allowed and the others disallowed.
- **A fix**: the picker's Fast and permission reached the server but not the command line; they do now, Fast as a settings file because JSON's quotes do not survive the Windows shell.
- A + on each project in Forge's tree starts a conversation there.
- **Nothing spills out of its box**: the page wraps a long name, path or address that would spill out (overflow-wrap: break-word on the body; anywhere broke short names like Codex in tight rows), and the wizard's card and folder line can shrink.
- **Neutral greys** (Luzi: no brownish windows): the grey scale of both themes, the theme previews and the splash lose their warm cast, at the same lightness, so contrast is unchanged.
- The wizard's database step links straight to where Supabase (its Connect panel) and Neon (its projects) show the connection string.
- Settings opens slightly bigger (56rem by 40rem, from 52 by 36); the other dialogs and Instructions & memory a little wider too.
- The desktop splash reveals "FrescoKit" under the animated mark, as beUI's text reveal does, and stays at least three seconds.
- **What the CLIs do not allow** (said in the app, not faked): Codex cannot be steered mid-step or asked for permissions in exec mode; limits appear only once a CLI has reported them.
- **Libraries:** beUI's Todo List, Tool Approval, Tool Result, Approval Card, AI Sidebar and Agent Progress (MIT), copied with Phosphor icons and logical positions; shiki (MIT) for their code.
- **Decided by:** Luzi (every feature named here); the means are Claude's.

## D117. A project's database: local, Supabase or Neon

- **Decision (Luzi):** the wizard asks where the project's data lives when it runs here.
  - **The platform's own PostgreSQL** is already in the app, so there is nothing to install.
  - **Or Supabase or Neon,** by its connection string, with the three steps to find it and a Test button (which connects and reads the server's version).
- The choice is kept in the platform's data (`platform.json`, beside the project's entry), never in the client's repository. The runner uses a hosted string instead of starting the local database. `GET`/`PUT /projects/:id/database` read it (without the secret) and change it.
- With the Supabase or Neon connector (D115), the Atelier can create the database itself.
- **Alternatives:** writing the string into the project's `.env` (it would end up committed); provisioning through the providers' APIs from the wizard (a key per provider for one step the connector already covers).

## D118. The browser and the terminal share the right panel's height by a drag

- **What:** when the browser and the terminal are both open in Forge's right panel, a flat handle between them shares the height, as the width handles share the width (D115): the same hairline on hover and focus, terracotta while dragging, a row cursor during the drag, Up and Down (Shift for bigger steps), Home and End, a double-click or Enter for the default. It is a `separator` with `aria-orientation="horizontal"` and its values. The terminal's height is kept in localStorage (`fk-atelier-terminal-height`, 280 px by default); the browser keeps at least 120 px and the terminal 96 px, and a shorter window squeezes the terminal back within that. While dragging, the browser's iframe stops taking the pointer, so the drag is never lost in it; the terminal is plain elements, and the handle holds the pointer over them. Opening or closing one pane never remounts the other: the browser keeps its page and the terminal keeps its shells (review fix: an earlier version swapped the panel's tree, so opening the browser started a new shell and left the old one running with no tab).
- **How:** `ResizeHandle` and `useStoredWidth` (`packages/ui/src/resize-handle.tsx`) gain a vertical axis (`axis="y"`, no right-to-left flip, top and bottom do not mirror) and an `onDragChange` callback; `useStoredSize` names the same hook for heights. `PanelSplit` (`apps/platform/src/workspace/PanelSplit.tsx`) measures the panel with a ResizeObserver and places the handle. The panel renders it whenever either pane is open, with the closed pane as `null`, so each pane keeps its place in the tree; the terminal no longer takes a fixed 42 %.
- **Alternatives:** react-resizable-panels (an allowed fallback, but a second resize look and model beside ours for one split); a second copy of the handle for heights (two components to keep alike); a share in percent (the terminal would jump when the window changes height, where a kept pixel height stays put).
- **Decided by:** Luzi (request of 2026-12-20); details by Claude, open to review.

## D119. The model picker: Claude's real versions, readable reasoning names, limits on one line

- **What:** Forge's model picker offers, for Claude, the aliases first (Fable, Opus, Sonnet, Haiku: always the latest), then the versions Claude Code itself knows, with the names people use: `claude-opus-5-5` is "Opus 5.5", `claude-fable-5` "Fable 5", the dated `claude-haiku-4-5-20251001` "Haiku 4.5". They come from Claude Code's own state file (`~/.claude.json`, or `CLAUDE_CONFIG_DIR/.claude.json`): the ids of its price table `additionalModelCostsCache` and the `value`s of `additionalModelOptionsCache`, minus any that `modelAccessCache` marks as not allowed for the account. They are grouped by family in the aliases' order, newest first, a version under a dated and an undated id is offered once, Haiku has no reasoning levels, and Fast shows where the price table has a fast tier. Only the model ids are read from that file. Without it, the aliases alone. `checkedChoice` checks against the same list, so the server accepts exactly what is offered and nothing else reaches `--model`.
- **Reasoning names:** a level the catalogue does not know shows as the CLI's own word made readable ("persistent" is "Persistent"), never a raw key like `ai_effort_ultra`; `ultra` (Codex) is in the catalogue in French, English and Arabic.
- **Limits:** each limit takes its own lines, the label and the share on the first, the bar, then when it resets, nothing allowed to wrap, with more room between limits; the picker's reasoning column is 15rem (from 13rem) and the picker 42rem (from 40rem). Luzi's request: the session and week figures were crowded and wrapped ("Wee / k", "Session (5 h)" on two lines).
- **Checked against the real Claude Code (2026-12-20, Claude Code 2.1.353, once, by hand):** each of the 14 ids in this machine's `additionalModelCostsCache` was accepted by a real `claude -p --model <id>`, which answered with that model: `claude-fable-5`, `claude-fable-5-1`, `claude-fable-5-2`, `claude-haiku-4-5-20251001`, `claude-haiku-5-5`, `claude-opus-4-5-20251101`, `claude-opus-4-6`, `claude-opus-4-7`, `claude-opus-4-8`, `claude-opus-5`, `claude-opus-5-5`, `claude-sonnet-4-6`, `claude-sonnet-5`, `claude-sonnet-5-5`. An id Claude Code does not know (`claude-nonexistent-9`) fails at once with `unrecognized_model` and exit code 1, so a bad id shows as a failed run, never as a silent wrong model.
- **No check at runtime (review of 2026-12-20; Claude's choice, open to Luzi):** the code does not try ids itself. That one manual check stands in for HANDOVER §6.6's "check each id before offering it", and an id a later Claude Code adds to its cache is trusted as Claude Code's own list and offered as it is. A probe per id would be a paid model call for every new id, run on the person's subscription, for a failure the run already reports plainly.
- **Not verified:** on this machine `modelAccessCache` and `additionalModelOptionsCache` are empty lists, so their entries' shape is a guess (an entry with `model`, `id` or `modelId` and `allowed`, `hasAccess`, `available` or `access` set to false hides that model; an option with a string `value` adds one).
- **Alternatives:** a hand-written list of versions in the code (stale at every release); asking Anthropic's models API (needs an API key the person may not have; Claude Code signs in by subscription); only the newest version per family (Luzi asked for versions as Codex shows them, and older ones are what people pin); showing the reset time beside the share (what wrapped in the 13rem column).
- **Decided by:** Luzi (request of 2026-12-20); details by Claude, open to review.

## D120. Ultracode at the effort picked, for Claude and Codex

- **What:** Forge's model picker has an "Ultracode" switch under the reasoning levels, with one line saying what it does ("Agents work in parallel at the selected effort" for Claude, "Codex spawns helper agents" for Codex). It is independent of the effort: Medium with Ultracode is the point. It is kept per AI with the model and effort (`fk-atelier-choice` in localStorage) and shows in the picker's button as a small icon (Phosphor `UsersThree`, named "Ultracode"). The switch is beUI's (`@frescokit/ui/switch`).
- **Command lines:** the server takes `ultracode` only as a real `true` (`checkedChoice`), for every route that runs an AI, @mentions and hand-overs included (each AI with its own pick). Claude Code gets `{"ultracode":true}` in its flag settings, merged with `{"fastMode":true}` into the one `--settings` file when Fast is on too (`frescokit-fast-mode.json`, `frescokit-ultracode.json` or `frescokit-fast-mode-ultracode.json` in the temp folder); `--effort` is passed as before. Ultracode orchestrates its agents through Claude Code's Workflow tool, which Forge's own `--tools` list would otherwise leave undefined, so with the switch on `Workflow` is added to both `--tools` and `--allowedTools` (review fix). Codex gets `-c features.multi_agent_v2=true`.
- **Why these flags:** Claude Code 2.1.353 has an `ultracode` setting (boolean, "standing dynamic-workflow orchestration at any effort level"), accepted through flag settings, and `--effort` still takes low to max; it needs workflows enabled and a model that supports it, which the CLI itself decides, so the switch is not limited to some models here. Codex 0.179.0 accepts `features.multi_agent_v2` (it rejects unknown feature keys), and a real `codex exec` with it had the spawn_agent, wait_agent and send_message tools.
- **Verified (2026-12-20, Claude Code 2.1.353):** Claude Opus at `--effort medium` with `{"ultracode":true}` in `--settings` reports ultracode on, and off without it. A `-p` run with that settings file and `--tools Read,Task` lists no Workflow tool in its init message; with `Workflow` added to `--tools` and `--allowedTools` (Haiku, `acceptEdits`) it called Workflow, the workflow's one agent ran and returned its answer. Not verified: a full Forge run through the Atelier with ultracode on (the command line is checked through the fake CLI).
- **Alternatives:** an "Ultracode" level in the effort list (it would replace the effort rather than go with it, which is not what Luzi asked); a second `--settings` for ultracode (Claude Code takes one); passing the JSON inline (its quotes do not survive the Windows shell, D116); limiting it to Claude (Luzi named both, and Codex has a verified equivalent).
- **Decided by:** Luzi (request of 2026-12-20); details by Claude, open to review.

## D121. A second AI mentioned waits for the first one's hand-over

- **What:** when a message mentions both AIs ("@Claude give @Codex a detailed prompt for …"), the first mentioned runs alone. The other waits for its reply: if the reply has `HANDOFF @<other>: <prompt>`, the other runs that prompt only; if the first ends without handing it anything, the other then runs the person's message with the existing "You are mentioned too" note. The at-most-5-steps rule and `HANDOFF_RULE` (harness.ts) are unchanged; hand-overs in later steps work as before.
- **Why:** the turn route (`apps/platform/server/app.ts`) queued every mentioned AI with the person's message from the start, so Codex began with Luzi's message instead of Claude's prompt, and when Claude did hand over, Codex ran twice (once with each). HANDOVER §6.5.
- **How:** the other mentioned AIs are kept aside as `waiting`; after the first step, each one not named in a HANDOFF line of that reply gets a step with the person's message. A test with the fake CLIs (`apps/platform/test/ai.test.ts`) covers both cases: Claude hands over, and Codex receives exactly Claude's prompt in one turn; Claude does not, and Codex runs the person's message after Claude.
- **Review fixes (amended 2026-12-20):** (1) The hand-over is read by `handoffsIn` (`apps/platform/server/harness.ts`), not a one-line pattern: in each message (text block) of the reply, a `HANDOFF @<ai>:` marker at the start of a line, with markdown tolerated around it (`**HANDOFF @Codex:**`, backticks, a list or quote marker), gives everything after it up to the next marker or the end of that message, so a prompt written over several lines arrives whole; code fence lines around it are dropped; text the AI writes in a later message (after a tool) stays out. Before, only the rest of the marker's line was taken, and a bolded marker was missed, so the waiting AI fell back to the person's message. `HANDOFF_RULE` now says the prompt may run over several lines and the marker is plain text at the start of a line. (2) Which AI answers first: the one the message opens with ("@Claude add ..."), else the one picked. Before, it was the first one mentioned anywhere, so "give @Codex a detailed prompt ..." with Claude picked ran Codex at once with the person's message and Claude never ran; now Claude runs and Codex waits for its hand-over. A message opening with a mention behaves as before (D116). Tests: `apps/platform/server/harness.test.ts` (multi-line prompts, markers in bold, backticks, quotes and fences, a prompt starting on the next line, several markers, empty ones and ones to itself left out, a mention in prose ignored) and `apps/platform/test/ai.test.ts` (Claude picked, only @Codex named: Claude runs first, then Codex receives the whole multi-line prompt from a bolded marker; the fake Claude emits it for "detailed hand-over").
- **Alternatives:** running every mentioned AI at once in parallel (they share one working copy and would build on nothing); asking the person which AI goes second (an extra step for what the message already says); dropping the waiting AI when no hand-over comes (the person named it, so it should still do its part).
- **Decided by:** Luzi (request of 2026-12-20); details by Claude, open to review.

## D122. Forge's layout and beUI's Message Scroller, Code Block and File Diff

- **What:** HANDOVER §6.7. (1) Forge's conversation list now runs the whole height of the window, beside the page header instead of under it (`AiPage` in `apps/platform/src/workspace/AiHelper.tsx`: the list column comes first in a row; the header, thread and right panel sit in a column beside it), and it is narrower: 256 px by default, 208 to 360 px when dragged (was 288, 220 to 440; a width saved earlier is clamped into the new range). (2) Three beUI agent components are copied into `packages/ui/src/agents/` and used: **Message Scroller** for the thread's scroll area (it follows the reply while the reader stays at the end, stops following when they scroll up, offers a button back to the latest message, and, with `navigation="rail"`, shows beUI's navigation rail: see below), **Code Block** for fenced code in replies (inside `rare/streaming-response.tsx`, in place of its own CodeBlock), and **File Diff** for each file of the review screen and the upgrades view (`workspace/DiffView.tsx`, which keeps its `parseDiff`). beUI's Todo List stays as it was.
- **Copied components and licences:** from beUI's public registry, fetched with curl on 2026-12-20: `https://beui.dev/r/message-scroller.json`, `https://beui.dev/r/code-block.json`, `https://beui.dev/r/file-diff.json` (author Saurabh Chauhan). beUI's site states that the public library is MIT licensed, commercial use and modification included, and that beUI Pro has a separate paid licence; none of the three needs a Pro key. Their helpers (agent-code, agent-disclosure, icon-swap, action-swap-roll, tooltip, use-copy, use-status-open, i18n, ease) were already in the repository from earlier beUI copies and were reused, not copied again. The message-scroller entry also ships beUI's **Preview Rail** (`components/motion/preview-rail.tsx`), copied into `packages/ui/src/motion/preview-rail.tsx`; its helpers (use-dismiss, use-hover-gesture, use-tap-gesture, layers, touch, `SPRING_LAYOUT` in ease, i18n) were already in `packages/ui/src/lib` and were reused. Each new file's header names its page, its registry entry and the licence.
- **Changes to the copies:** Lucide icons swapped for Phosphor (ArrowDown, FileCode, CircleNotch, Check, Copy, CaretDown); left and right made logical (`ps`/`pe`, `text-start`/`text-end`, `end-1.5`); our tokens instead of fixed colours (success and destructive for additions and removals, at the contrast the old diff view used; the accent for highlighted lines; subtle text for gutters); texts passed in from the catalogue (`code_writing`, `code_ready`, `diff_*`, `ai_jump_latest` in `messages.ts`, in fr, en and ar); the code viewports take keyboard focus (axe: scrollable-region-focusable) and stay left to right in Arabic. Message Scroller is otherwise beUI's as published, its optional navigation rail included. Code Block takes a `languageLabel`, so the header shows the fence's own word (`py`, `css`) rather than the highlighter's fallback. File Diff gains a `hunk` line type for the `@@` headers, a `showStatus` switch (the review shows proposed changes, not applied ones, so the applying/applied mark is hidden there), and draws a finished diff's lines as plain rows rather than one animated element per line (a review can hold thousands); lines that stream in still fade in as beUI's do (180 ms, none with reduced motion).
- **The navigation rail (amended 2026-12-20 on Luzi's request that beUI components match their source):** the first pass left the rail out; it is now restored with every part beUI's Message Scroller has for it (`navigation="rail"`, `navigationLabel`, `railClassName`, the rail sync on mutations and resizes, the active message tracked while scrolling, the previews, `scrollToRailItem`, the labels `navigationLabel`, `preview`, `goToUser`, `goToAssistant`, `goToMessage`). It finds messages as beUI does: elements with `data-slot="message"`, the sender in `data-from` (`user`, `assistant`), the preview text from `data-slot="message-content"` when there is one. Forge's thread marks its rows that way (`AiHelper.tsx`: the person's bubble is a `user` message; what the AI did and said under it is one `assistant` message whose reply text is the `message-content`, so a preview shows the reply rather than tool lines), and turns the rail on. Once the conversation is taller than its window, a tick per message sits on the inline end; hovering or focusing one shows a card with the message and the reply under it; a click, or Enter or Space on the focused tick (native buttons), centres that message, the last one going back to following the end. Changes to beUI's code: `pr-10`/`right-1`/`right-8 left-3`/`mr-1` became `pe-10`/`end-1`/`end-8 start-3`/`me-1`, Preview Rail's card layer and `ml-auto` became `start`/`end`/`ms-auto` (and its horizontal centring `start-1/2` with an RTL translate), and the ticks' transform origin flips under `rtl:`, so in Arabic the rail sits on the left and its cards open to the right; the strings come from the catalogue (`ai_rail_label`, `ai_rail_preview`, `ai_rail_user`, `ai_rail_assistant`, `ai_rail_message`, fr, en and ar); the card uses our card, border and muted tokens as beUI's does. Motion is beUI's: the card fades in 180 ms (out 120 ms), the ticks scale with `SPRING_LAYOUT` (it settles a little past 300 ms), and a jump scrolls smoothly when a pointer starts it. What the keyboard starts does not move (review fix, D128, BRIEF §4.3): a tick activated with Enter or Space and the jump button pressed from the keyboard scroll at once, and while the keyboard drives the rail its ticks and card change without motion (`onItemSelect` now says whether a pointer chose the item). With many messages the ticks shrink to fit the rail's height (beUI's 14 px at most, 4 px at least) and the rail scrolls rather than clipping both ends, so the first and the latest messages stay reachable. Under prefers-reduced-motion nothing animates and jumps are instant (beUI's own handling).
- **Also fixed on the way:** `parseDiff` now skips git's header lines (`new file mode`, `deleted file mode`, mode changes, renames, the "No newline at end of file" note) and the diff's final newline. Before, a new file showed an extra nameless file holding "ew file mode 100644", and each file ended with a blank numbered row. Review fixes (D128): a binary file (git's "Binary files … differ", no `---`/`+++` lines) is named from that note and shown with a "Binary file, contents not shown" row (`diff_binary`) instead of an unnamed file of mangled text; and inside a hunk, whose line counts are now followed, a removed `-- …` or added `++ …` line stays a line instead of starting a new file. Rows now keep both line numbers (old and new) for File Diff's two gutters.
- **Highlighting:** Code Block and File Diff use the shiki highlighter already loaded for beUI's agent code (`agent-code.tsx`: bash, diff, json, text, tsx, typescript). A file or fence in another language shows as plain text rather than loading more grammars.
- **Tests:** `packages/ui/src/agents/message-scroller.test.tsx` (a named region holding a live log; the way back appears once the reader scrolls up and scrolls to the end; it does not show near the end; the rail lists each message by sender in order with the last one current, shows nothing while the transcript fits, previews a message with its reply's own text on hover, jumps to a message clicked or activated from the keyboard and centres it, stops and resumes following, and uses only logical sides, with the RTL origin, under `dir="rtl"`), `packages/ui/src/rare/streaming-response.test.tsx` (a fenced block drawn as Code Block with its language, lines, Ready and copy button; Writing while it streams; fence words mapped to the highlighter's languages), `apps/platform/src/workspace/DiffView.test.tsx` (rows, both line numbers, git headers skipped, languages by file name, the File Diff markup with its marks, counts, keyboard-reachable viewport and fold). These tests stub shiki (its inlined wasm cannot load under happy-dom), so code shows plain in them. Seen in the built platform with the fake CLIs: the list from top to bottom at 256 px, and a review drawn with File Diff and syntax colours; and, for the rail, a four-request conversation: eight ticks on the right, a hover card with the first request and its reply, a click that centred the first request, then in Arabic the rail on the left with its card opening to the right, Arabic tick names, and Enter on a focused tick jumping to that message.
- **Alternatives:** keeping the list under the header and only narrowing it (it still would not fill the column, which is what was asked); adding more shiki grammars for code in replies (a bigger download on first use; can follow if replies need it); restyling our own diff and code views instead (the handover asks for beUI's).
- **Names in the project list (2026-12-21, on Luzi’s report that "Side Project" was cut off):** beUI’s sidebar kept a row’s + and ⋯ buttons on screen on any touch-capable device, and a laptop with a touch screen counts as one, so they took about two thirds of a project row and the name was cut. In `packages/ui/src/agents/ai-sidebar/resource-row.tsx` they now stay only where nothing hovers (a phone, a tablet: touch-capable and no hover-capable fine pointer); elsewhere they take no room until the row is hovered, focused or its menu is open, and then the name scrolls as beUI’s label does. An iPad, which reports a hovering pointer, would need a hover or a focus to show them; FrescoKit’s platform targets desktops. Tested in `resource-row.test.tsx` and seen in the built platform.
- **Decided by:** Luzi (request of 2026-12-20); details by Claude, open to review.

## D123. Generated images in their own proportions, a full-screen viewer with marks, and a grid reveal

- **What:** HANDOVER §6.3. (1) An image an AI made shows in the conversation at its own proportions (`MadeImage` in `apps/platform/src/workspace/AiHelper.tsx`): the frame is the picture, up to the thread's 28rem width and 28rem height, with no side bands; a fixed 4:3 frame is kept only while the image has not loaded yet. Download and Save stay on the picture, its name under it. (2) Clicking it opens `workspace/ImageViewer.tsx`, full screen: the name at the start of the top bar, an X at the end, Escape closes, focus stays inside (Radix Dialog) and goes back to the image that opened it. (3) Its toolbar selects an area (rectangle) or draws on the picture, with undo and clear; a field under the image takes the change wanted. Sending makes two PNGs at the image's own resolution (`workspace/image-marks.ts`): a copy with the marks in red, and a mask, white where marked and black elsewhere (a drawn line marks a strip four times its width). Both are uploaded through the attachments flow (`uploadAttachments`, now shared with `useAttachFiles` in `Attachments.tsx`) and sent with the request, with a short note telling the AI what the two pictures are (since D128 the note goes as the request's `note`, read by the AI but not shown in the person's bubble, and a request that fails keeps the viewer open with its marks and words). The server already puts attached files in the copy's `.atelier/` for Claude and passes images to Codex with `-i` (D116), so nothing changed there. Without marks the copy alone goes. While the AI is still answering, the send button waits (a steering message cannot carry files). (4) The image-generation animation is replaced by Rare UI's Grid Reveal (`packages/ui/src/rare/grid-reveal.tsx`, see the amendment below; the first pass's stand-in in `motion/` is gone).
- **Grid Reveal is Rare UI's own (amended 2026-12-20 on Luzi's request):** the first pass wrote a stand-in because rareui.com answered automated requests (curl) with a 429 bot challenge. Luzi asked for the real component, so its source was read from the component's page in the integrated browser (a normal page visit, which passes the challenge) and copied into `packages/ui/src/rare/grid-reveal.tsx` with Rare UI's notice; the stand-in `packages/ui/src/motion/grid-reveal.tsx` was removed. Changes to Rare UI's code: the caption's position is logical (`start-3`). In Forge it runs while an image is being made (no picture yet, the grid self-paced, caption "Creating image" from the catalogue), and a picture made by a turn this page watched at work resolves through it at the picture's own ratio, once per page visit; other pictures are shown straight away (D128: this replaced "finished in the last 10 minutes", which was measured from the turn's start, so a long turn never revealed its picture). When the turn ends, its live grid stays until the conversation has been read again, so the grid no longer blinks out before the picture's own appears; the picture's grid then starts anew from its first cells, because Rare UI's component rebuilds its grid when it is given its picture, and it is kept as Rare UI made it. Its own timings (the colour fade of 420 ms and the settling grid) are Rare UI's and are longer than BRIEF §4.3's 300 ms: image generation is one of the rare moments of delight §4.3 allows, and Luzi asked for the component exactly as Rare UI made it. beUI's `image-generation.tsx` is no longer used by the platform; it stays in `packages/ui` (not deleted). Catalogue keys it alone used (`ai_img_queued`, `ai_img_complete`, `ai_img_error`, `ai_img_open`) were removed; the new ones (`ai_img_open_name`, `ai_img_view_close`, `ai_img_tools`, `ai_img_tool_*`, `ai_img_change_*`, `ai_img_marks_hint`) are in fr, en and ar.
- **Tests:** `apps/platform/src/workspace/ImageViewer.test.tsx` (opens full screen; closes with the X and with Escape and gives focus back; no tools when nothing can take a request; a selected area and a drawn line become `hero-marked.png` and `hero-mask.png` with the marks drawn on both, sent with the request; undo; without marks only the copy; the copy uploads to the project's uploads like any attached file), `packages/ui/src/rare/rare-reveal.test.tsx` (the grid's caption, ratio and named picture; under reduced motion it settles once the picture loads and says so; a picture that cannot load is reported), `apps/platform/src/workspace/MadeImage.test.tsx` (a picture from a turn not watched is shown at once and opens the viewer; one from a watched turn plays the grid, then shows the picture, and not again on return; one that cannot load leaves no grid), and `apps/platform/test/ai.test.ts` (the request's note reaches the AI but is not saved as the request). The canvas is stubbed there (happy-dom has none).
- **Not verified:** the viewer and the grid reveal were not looked at in the built platform with a real generated image, and no real AI run took a marked image in this session (Claude Code is not signed in on this machine).
- **Alternatives:** a mask only, or the annotated copy only (the copy shows the AI what was meant, the mask says exactly where, and image tools expect masks); drawing the marks on a canvas over the image (an SVG in fractions of the image stays sharp at any size and is simple to test); sending the marks as coordinates in the text (the AIs read pictures better than numbers); the existing centre-morph Dialog for the viewer (it is a box that unfolds from the centre, not a full screen); passing the request as a steering message while the AI works (steering carries text only).
- **Decided by:** Luzi (request of 2026-12-20); details by Claude, open to review.

## D124. Annotating a page in Forge's browser, with a toolbar as in Claude's browser

- **What:** HANDOVER §6.4. "Pick an element" and "Annotate the page" (formerly "Mark a region") in Forge's browser now open an annotation layer on the page itself instead of the small note window at the bottom. The layer is drawn by the overlay the proxy injects (`apps/platform/server/previews.ts`): an SVG over the whole page, its marks kept in page coordinates so they stay on the content as the page scrolls. They follow the page's own scroll only: a pane that scrolls inside the page does not carry them, but while the layer is up the wheel scrolls the page and not such a pane (D128). A toolbar sits at the bottom of the browser panel (`AnnotationBar` in `apps/platform/src/workspace/Browser.tsx`), as in Claude's browser: select, pen, rectangle, ellipse, arrow, text, colour (six), stroke width (three), undo, redo, delete, **Add to chat**, close. Select picks the element clicked (outlined and numbered on the page, a second click lets it go) or selects a mark, which can then be dragged, recoloured, given another width or deleted; delete with nothing selected clears everything. Text opens a box where clicked (Enter keeps it, Shift+Enter a new line, Escape drops it). In the page, Ctrl/Cmd+Z undoes, Ctrl+Shift+Z or Ctrl+Y redoes, Delete or Backspace deletes the mark selected (since D128 they no longer clear everything when nothing is selected: that is the toolbar's button alone), and Escape lets a selected mark go, or closes when nothing is selected. Closing forgets the drawing. At most 12 elements can be picked; a picked element the page has since removed drops out, and the others are numbered alike on the picture, in the panel's count and in the list the AI reads (D128).
- **Add to chat:** the overlay draws the visible page into a canvas through an SVG `foreignObject` (the page's DOM cloned, its same-origin style sheets copied in with their images and fonts inlined as data URLs, images, field values and canvases copied, panes scrolled inside the page shifted by their scroll and sticky bars moved to where they show (D128), the overlay itself, scripts and frame sources left out), then the drawing over it, and sends a PNG with the elements picked and the notes written. The panel uploads the picture through the attachments flow (`annotationAttachment` in `Attachments.tsx`, using `uploadAttachments`) and adds one attachment of a new kind, `annotation`: a thumbnail above the message box, the picture sent as a file (Claude finds it in the copy's `.atelier/`, Codex gets it with `-i`, as for any image, D116), and context text that names the picture, lists the notes and lists the picked elements numbered as on the picture. If the page cannot be drawn (a page whose canvas the browser refuses to read, or a draw slower than 12 s), the drawing alone goes, on the page's background colour, the context says so, and a warning toast tells the person.
- **Messaging stays safe:** the overlay now answers only its parent window (`e.source === parent`) and, once the panel has spoken, posts to the panel's origin instead of `*` (only the first location message still goes to `*`, as before). The panel posts to the page's own origin (`http://localhost:<proxy port>`) instead of `*`, and takes messages only from its frame's window and that origin. Tools and widths are checked against fixed lists in the overlay; a colour must be a `#rrggbb` hex value (corrected by D128: the entry said a fixed list for colours too).
- **Strings:** every label is in the catalogue (fr, en, ar); the only string the injected script shows (the text box's placeholder and label) is sent by the panel with the `mode` message. Icons are Phosphor (Cursor, Scribble, Square, Circle, ArrowUpRight, TextT, ArrowUUpLeft, ArrowUUpRight, Trash, ChatCircleText, X; PencilSimple for the header button). The overlay's hover outline animates only when the page does not prefer reduced motion; nothing else moves.
- **Tests:** `apps/platform/server/overlay.test.ts` (happy-dom; the injected script itself): it ignores messages not from its parent or not tagged, answers at the panel's origin, draws with the colour and width chosen and refuses a stray colour, undoes and redoes, selects a mark to recolour or delete it and clears all, picks and lets go of an element, writes text with the label given, asks to close on Escape and forgets on close, and captures the page and the drawing with the picks and notes, leaving its own nodes and hit areas out. `apps/platform/src/workspace/Browser.test.tsx`: an annotation uploads as `annotated-<page>.png` and gives the context text (whole page or drawing only), only PNG data URLs are taken, the toolbar opens with the right tool and tells the overlay only at the page's origin, follows the page's state and ignores other senders and origins, closes when the page asks, and "Add to chat" turns a capture into the thumbnail above the message box and closes the layer.
- **Checked in a real browser:** a scratch Playwright script in Chromium framed a page from another origin with the overlay, picked an element, drew a rectangle and a line, wrote a note and captured: the PNG showed the page with its external style sheet, an SVG image, a field's typed value and the drawing; the replies came from the page's origin. This found and fixed a bug: the text box opened on pointer down lost its focus to the same click, so it now opens when the click ends.
- **Not verified:** the toolbar was not looked at in the built platform against a real project, and no AI run received an annotation in this session (Claude Code is not signed in on this machine). The capture renders with the page's fonts only when its style sheets are same-origin (through the proxy they are); style sheets from another origin, iframes' contents and video frames are not drawn. WebView2 (the desktop app) is Chromium, like the browser checked, but was not tested.
- **Alternatives:** the toolbar inside the page (it would need its own icons and styles in the injected script, out of reach of our tokens, Phosphor and Testing Library); a library such as html-to-image (MIT) served to the page (another dependency for what a few dozen lines do here); screen capture with `getDisplayMedia` (asks the person for permission each time); a capture in the platform's server with a headless browser (not shipped with the app). Keeping the old note window as well (Luzi asked for the layer instead of it).
- **Decided by:** Luzi (request of 2026-12-20); details by Claude, open to review.

## D125. Back office credentials on a scratch card in the project's own colour

- **What:** HANDOVER §6.8. In a project's back office panel (`workspace/BackOffice.tsx`), "Sign in with" no longer lists the e-mail, password and sign-in code in plain text: a **Reveal credentials** button under it closes the panel and opens a dialog centred over the blurred page (our `Dialog`, beUI's center-morph modal: a 240 ms unfold, focus kept inside, Escape closes, focus returns). It holds Rare UI's Scratch Card three times, one each for the e-mail, the password and the sign-in code (when there is one), in the project's own colour, each with FrescoKit's mark (`Logo` gained a `mono` variant drawn in the current colour) and the project's name in its brand slot; see the amendment below. Scratching a card's strip shows its value with its copy button; "Show without scratching" shows all three at once for keyboard and screen reader users and moves focus to the first copy button (D128: before, the focus was lost with the button, which goes once everything is shown); a strip focused and activated from the keyboard shows its own value; under `prefers-reduced-motion` the cards open already showing their values. The panel and the dialog follow the run status every 1.5 s while open, so a new sign-in code appears on its card.
- **The colour comes from the site definition, never from `readTokens`:** new route `GET /api/projects/:id/brand` → `{ primary }`, from `siteBrand(root)` in `server/describe.ts`. On an installed project it reads `brand.colors.primary` through `describeSite` (the project's own build, cached); before installation it reads `custom/site/index.ts` as the wizard wrote it (`colors: { primary: '#…' }`) without running it. Only a hex colour is returned, so the value can go into a style as it is; anything else gives `null` and the cards fall back to the platform's accent `#b4532a`. The card's own text (the mark, the project's name, the hint and the label) is white or near-black, whichever contrasts better with the colour (`inkOn`, WCAG relative luminance, passed as the card's `ink`; D128: the first Rare UI pass left it white, unreadable on a light colour); the values sit on Rare UI's light strip (`#f3f2ee`), so their contrast never depends on the client's colour.
- **The scratch card is Rare UI's own (amended 2026-12-20 on Luzi's request):** the first pass wrote a stand-in (rareui.com answered curl with a 429 bot challenge). Luzi asked for the same texture and everything, with only the logo, the texts and the colour changed, so the source was read from the component's page in the integrated browser and copied into `packages/ui/src/rare/scratch-card.tsx` with Rare UI's notice; the stand-in `packages/ui/src/motion/scratch-card.tsx` was removed. Kept as Rare UI wrote it: the grained metal with its flower pattern and the light that follows the pointer, the latex strip rubbed off with a coin edge, the fade and the light sweep. Changes to Rare UI's code: Phosphor's `Copy` and `Check` instead of Lucide's, the copy button's position logical (`end-1.5`), and the copy and reveal buttons' names passed in from the catalogue. Rare UI's card holds one value on one strip, so the dialog shows three cards, one each for the e-mail, the password and the sign-in code (when there is one), each scratched on its own; the brand slot holds FrescoKit's mark and the project's name; the metal is the project's colour from `/brand` (the platform's accent when it cannot be read). "Show without scratching" reveals all three; a strip focused and activated from the keyboard reveals its own card. Under reduced motion the cards open revealed. The fade (420 ms) and the light sweep (1.1 s) after a scratch are Rare UI's, longer than BRIEF §4.3's 300 ms: revealing the credentials is a rare moment, and Luzi asked for the component as made ("the same texture, the same everything"; only the logo, the text and the colour change). Review fixes (D128), none of which changes a scratch: a reveal that no scratch made (a strip activated from the keyboard, "Show without scratching") shows the value at once, with no sweep, fade or cross-fade (BRIEF §4.3: nothing triggered from the keyboard animates), focus going to the value; the strip's fade is skipped under reduced motion (`motion-reduce:transition-none`); and the card takes an `ink` for its own text. New strings: `bo_scratch_email`, `bo_scratch_password`, `bo_scratch_code`, `bo_scratch_strip`, in fr, en and ar.
- **Strings:** `bo_reveal`, `bo_card_title`, `bo_reveal_now`, `bo_card_close`, in fr, en and ar (`bo_scratch_hint`, used only by the stand-in, was removed by D128). Icons are Phosphor (`Key`, `X`).
- **Tests:** `packages/ui/src/rare/rare-reveal.test.tsx` (the card's metal in the colour given, covered at first; scratched past its threshold it opens and its strip fades as Rare UI's does, a shorter scratch does not open it; opened from the keyboard it shows the value at once; its value copied; the grid's caption, ratio and named picture). `apps/platform/src/workspace/BackOffice.test.tsx` (three cards in the colour from `/brand` with the project's name, each covered; one opened from its strip, all from Show without scratching, which hands its focus to the first copy button; near-black text on a light colour; each value copied; reduced motion shows them at once; Escape and the close button close it). `apps/platform/test/server.test.ts` covers the `/brand` route.
- **Checked in the built platform:** with `e2e/platform-serve.mjs` on a throwaway state folder, a wizard project with `#0f766e` was installed and its back office started; `/brand` answered `#0f766e`, the panel showed Reveal credentials, the card opened teal over the blurred page with the mark at its top-start, and dragging across it scratched the cover away. That check was of the first pass's stand-in card; Rare UI's three cards have not been looked at in the built platform (pointer scratching, the light, a light colour, Arabic): only the tests above cover them (D128).
- **Alternatives:** keeping the values in the panel as well (the request is to hide them behind the card); reading the colour from the design-tokens file (`readTokens` only prefills the wizard and may not exist); the project detail's `site` from `GET /projects/:id` (it carries the whole site summary, and the panel can be opened where that query is not loaded); our own modal instead of the shared `Dialog` (it already has the blur, the unfold under 300 ms, the focus trap and Escape).
- **One card for all three (2026-12-21, Luzi):** the dialog now shows one Rare UI card, not three. Its strip, once scratched or shown, holds the e-mail, the password and the sign-in code one under the other and scrolls between them: one value per wheel tick or trackpad swipe (a tick is taller than the 50 px strip, so the wheel is taken over and moves one step, smoothly, or at once under reduced motion), a finger swipe snapping to each, or the arrow keys, Page Up and Down, Home and End (at once: nothing keyboard-triggered is animated). The label over the strip names the value shown with its place ("Password 2/3"), dots at the strip's start edge show where it is, and each value keeps Rare UI's copy button. This is a FrescoKit addition to Rare UI's card (`values`, `valuesLabel`, `ScratchValue` in `packages/ui/src/rare/scratch-card.tsx`); without `values` the card is Rare UI's own. Strings `bo_scratch_all` and `bo_scratch_values` replace the per-card ones. Seen in the built platform: scratched with the pointer, then the wheel moved e-mail, password, code and back.
- **Decided by:** Luzi (request of 2026-12-20); details by Claude, open to review.

## D126. Projects from scratch: any folder, worked on in Forge

- **What:** HANDOVER §6.1, built as `docs/PLAN-projects-from-scratch.md` describes. Creating a project starts with a choice: **From the FrescoKit template** (the wizard, unchanged, now at `/new/template`) or **From scratch** (`/new/scratch`): a name and, optionally, a folder (Browse… uses the onboarding's folder picker; where the system has none, the folder is typed). A project from scratch is any folder on the platform's list that only Forge works on: conversations, the terminal, the browser on a local address, instructions and memory, review and apply. Template projects behave as before.
- **Server:** `ProjectEntry` gained `kind?: 'scratch'` and `name?`; a missing `kind` means a template project, so older `platform.json` files read as before. `ProjectSummary` has `kind`. `summarize` answers a scratch entry with its folder's existence and git, and nothing of the template (no versions, upgrade or health). `projectRoot` accepts a scratch entry while its folder is a directory. `POST /api/projects/scratch { name, path? }`: the name trimmed, 1 to 80 characters, no control characters (`scratch_name`); without a path, `projectsDir/<folder name>` is made, the folder name being NewClient's `slug` of the raw name (not `projectName`, which takes the last part of a path first, so 'Q3 / Q4 report' would have become `q4-report` while the form showed `q3-q4-report`; fixed after review) and `git init` runs in it (`folder_exists` when it holds files); with one, it must be absolute (`folder_absolute`), not a file (`scratch_not_folder`), not a drive root, the home folder, the platform's home or anything inside it, a folder holding the platform's home or the projects folder (the projects folder itself included), a folder holding a listed template project, nor a folder inside a FrescoKit project, found by walking up its parents for `core/manifest.json` (`scratch_folder_unsafe`, because every Forge run copies the whole folder, and a template's `core/` changed from a scratch project would get no `file_core` warning; the ancestor and nested-template cases were added after review); a missing folder is made, an existing one used as it is; the path is then `realpathSync.native`, so a Windows folder spelt in another letter case is one project; a FrescoKit project folder answers `scratch_is_template` and a folder already listed `project_exists`. Every template-only route answers 409 `template_only` for a scratch project: run, run/stop, brand (added since the plan: it reads the site definition for the back office card, D125), export, upgrade (GET and POST), history, modules, modules/included, PUT and DELETE modules/:name, promote, from-library, and the database routes. `GET /projects/:id` sends `site: null` and `hooks: []` for scratch. An AI image saved into a scratch project goes to `assets/<file>`; applying a conversation writes the modules index only in a template project.
- **The hidden blocker:** `isReadOnly` (`files.ts`) called `readManifest`, which throws without `core/manifest.json`, so every AI run on a plain folder would have failed while listing its changes. It now answers false first when the folder has no manifest, and Forge's `changes()` uses it alone, so a scratch project's own `core/` folder is never flagged as FrescoKit's core.
- **AI:** the rules follow the folder, as `isReadOnly` does: with no manifest, `ai.run` sends `SCRATCH_RULES` (work on the project in this folder, follow its own CLAUDE.md or AGENTS.md, change any file; nothing of `core/`, `custom/` or the three languages) and `BROWSER_RULE_SCRATCH` (a local address, no back office). `rulesFor(commands, template = true)` and `promptFor(…, template = true)` keep every older caller unchanged, and the commands swap still finds its line. The working copy of a scratch folder also leaves out `.venv`, `venv`, `__pycache__`, `target`, `.next`, `build`, `.turbo` and `.cache` (`TODO(frescokit)`: read `.gitignore` instead). Known limit: a file the AI writes into one of those folders shows as added.
- **UI:** `screens/NewProject.tsx` holds the choice (two cards as links, Phosphor `SquaresFour` and `FolderSimplePlus`, a focus ring, no entrance animation) and `ScratchForm` (the new folder's path shown while no folder is given, the server's error under its field, then a toast and Forge). `projectHome(p)` in `api.ts` sends a scratch project to `/atelier/<id>` from the sidebar (no sections under it), the palette and the dashboard; `Workspace` redirects one there. The dashboard shows a scratch project with a From scratch label in place of the core seal and its git line, without health, stacks, versions, the upgrade footer or the production address. Add an existing project offers **Add it as a project from scratch** when the folder is not a FrescoKit project. Forge shows one message when the folder is gone, and its browser, for a scratch project, starts at `/`, never asks for the run, has no back office menu or Start button, and answers the AI's `browser_open "backoffice"` with an error that asks for a local address. Forge's empty state and example request are neutral for scratch (`ai_lead_conv_scratch`, `ai_placeholder_scratch`, added since the plan). `nav_new_client` reads New project. All strings in fr, en and ar (the Arabic needs the native review of HANDOVER §7).
- **Questions of the plan, with the answer taken:** 1. BRIEF §2.6 may change: (a) yes, scratch projects are Forge-only folders (§2.6's old "only projects it created" sentence was replaced by one line, after review). 2. Which folder: (b) a new one by default, or any existing one picked with Browse. 3. Git: (b) `git init` only in a folder FrescoKit names under the projects folder. 4. Where they appear: (a) in the same Projects list with a From scratch label, opening in Forge. 5. Code tab, Activity, Export: (a) not in this pass, Forge only (the files routes stay open but no scratch screen calls them; export is refused). 6. Saving an AI image: (a) `assets/<file>` at the root. 7. The working copy: (a) the fixed skip list, with a TODO for `.gitignore`. 8. AI rules: (a) neutral, the folder's own instructions decide. 9. "New client" becomes "New project": (a) yes, for the sidebar and palette; the wizard keeps its title. 10. Add an existing project offers from scratch: (a) yes, one button.
- **Tests:** `apps/platform/test/server.test.ts` (creating with and without a path, git only in a named folder, every refusal, the list's `kind` and a missing folder, `site` and `hooks`, every template-only route at 409, Forge's routes at 200, the image in `assets/`, a template's database read after its folder went, `isReadOnly` with and without a manifest). `apps/platform/test/ai.test.ts` with the fake CLIs, which now answer scratch runs (neutral rules without the back office or the languages, the heavy folders left out of the copy, a `core/x.ts` allowed without `file_core` and applied, no modules index written, Codex too, a template run keeps its back office rule). UI: `screens/NewProject.test.tsx`, `screens/Dashboard.test.tsx`, `workspace/Browser.test.tsx`. `e2e/platform.spec.ts` goes through the choice to the wizard, makes a project from scratch and opens Forge, and checks the choice and the form with axe in Arabic and dark mode; it was not run here.
- **Checked in the built platform** (`e2e/platform-serve.mjs` with `E2E_REAL_AI=1` on a throwaway state folder): a scratch project on a new folder and one on an existing git repository with a Python file; one real Claude Code turn (Haiku) and one real Codex turn (low effort) each changed `calc.py` with the neutral rules, Claude's change applied; `run` and `modules` answered `template_only`; the dashboard, the choice, the form (also in Arabic), Forge with its browser panel, the redirect from `/projects/<id>`, and a deleted folder's message were looked at in the browser. After the review fixes: `apps/platform/test/server.test.ts` as a whole (36 of 36, with the Spring tests), `ai.test.ts`, `ai-import.test.ts` and `NewProject.test.tsx` (38 of 38), the platform and server typechecks, eslint on the touched files, `npm run format:check` and `npm run build` passed. Not checked: Browse… with the system's picker (it opens a native dialog), the terminal on a dev server in the app, `npm run check` and `npm run e2e` as a whole (the review-fix step was told not to run them), so the e2e test for scratch projects has still not run.
- **Alternatives:** a scratch flag threaded through `ai.run` (the folder already tells, and the entry's kind decides only routes and UI); a separate sidebar group; the Code tab and Activity for scratch now; `.gitignore` for the copy now.
- **Decided by:** Luzi (delegated on 2026-12-20: build every remaining HANDOVER item; the plan's recommended answers taken); details by Claude, open to review.

## D127. Bringing a project's earlier AI work into Forge

- **What:** HANDOVER §6.2, built as `docs/PLAN-import-ai-history.md` describes. When a folder is added as a project (Add an existing project, template or from scratch, and New project → From scratch on an existing folder), the platform looks for the Claude Code and Codex sessions started in that folder on this computer; if it finds any, or instruction files or skills, the dialog moves to an import step. The same step opens from Forge's Instructions & memory (**Bring in AI history…**), for projects already on the list. Nothing found: the dialog closes as before.
- **Server (`apps/platform/server/ai-import.ts`):** it reads only; it never writes into the project's folder or the CLIs' homes, and takes the CLIs' homes from `CLAUDE_CONFIG_DIR` and `CODEX_HOME` (tests point them at fixtures). Claude Code: the folders under `<claudeHome>/projects` named `claudeFolderName(root)` (every non-alphanumeric character becomes `-`, case kept) or that name followed by `-` (subfolders and desktop-app worktrees), each session confirmed by the `cwd` of its first user record (the first 256 KB are read) with `samePlace`: the folder or inside it, `\\?\` dropped, case ignored on Windows, Git Bash and WSL spellings not matched, a sibling like `D:\Neru-old` never. Title from `<id>/custom-title.json`, else the first typed request. Codex: `rollout-*.jsonl` and `rollout-*.jsonl.zst` under `<codexHome>/sessions` (zstd through `zlib.createZstdDecompress`), kept when `session_meta.payload.cwd` matches (reading stops after that first record when it does not, else at the first typed request, 1 MB at most), titled from `session_index.jsonl`. A session with no typed request is not offered. `readSession` streams a log into Forge turns: typed requests (wrappers starting with a tag, `# AGENTS.md instructions…`, `Caveat:` and interruptions left out; sidechains, meta records and Claude Code's compaction summaries (`isCompactSummary`, `isVisibleInTranscriptOnly`) left out; images become "[image]"), answers, tool lines in the `TOOL` form (`Read`, `Edit`, `Bash <command>`, Codex `add`/`edit`/`delete` from `apply_patch`), changed files relative to the folder, the model (and Codex's effort). Thinking, Codex's encrypted reasoning and tool output are never read. Caps: a request at 4,000 characters, an answer at 3,000, 20 actions a turn, the newest 200 turns, about 1 MB a conversation. Obvious secrets (`sk-…`, `ghp_…`/`github_pat_…`, `AKIA…`, `xox[abp]-…`, private key blocks, `Bearer …`) become `[hidden]` in session titles, requests, answers, action lines, instruction files and summary notes. `instructionFiles` lists `CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, `.cursorrules` and `.cursor/rules/*.md(c)` with the characters each adds; `projectSkills` uses `skillsUnder`, now exported from `harness.ts` with `claudeHome` and `codexHome`; `otherApps` says only whether Cursor's or Windsurf's folders exist.
- **Checked before writing it (plan step 1):** a real `codex exec --ignore-user-config` run in a temporary folder whose `AGENTS.md` held a code word answered the word without any tool call, so Codex reads `AGENTS.md` by itself in Forge's working copy (`readBy: ['codex']`); Claude Code reads `CLAUDE.md` (`readBy: ['claude']`). The 11 Codex user texts on this machine that start with `#` all begin `# AGENTS.md instructions`, so they are filtered as wrappers.
- **Conversations:** `TurnOutcome` gained `'imported'`, which `contextFor` tells the CLIs as "done outside Forge, in its own session; may or may not still be in the project" (before, an unknown outcome fell through to "failed"). `Conversation` gained `imported: { cli, session, at }`, the list gives `imported: <cli>`. An imported conversation's id is the first 12 hex characters of `sha1("<cli>:<session id>")`, so a session already in Forge is found by its file, and deleting the conversation allows a fresh import. It has `run: null` and can be continued like any other; its turns travel as context within the existing 12,000 characters.
- **Routes:** `GET /api/projects/:id/atelier/import` → `{ sessions: [{ cli, id, title, at, size, worktree, readable, imported }], instructions: [{ file, size, readBy, suggested }], room, skills, other }` (no file paths go to the page). `POST` the same path `{ sessions: [{ cli, id }], instructions: [file], summary? }`: more than 50 sessions is 400 `ai_import_too_many`, a malformed session (`cli` not `claude` or `codex`, no `id`) or a file the folder does not have is 400 `ai_import_unknown`; a session a fresh scan no longer finds (deleted since the page's scan) is counted as failed in the job while the others come in, and the instructions merged as the current text, then each file under `## From <file>`, over 8,000 characters is 400 `instructions_too_long` with nothing written. Then a job (`ai-import`) brings each session in, skipping those already in, counting one that cannot be read (deleted since, locked) as failed while the others come in, saves the instructions in one write, and answers `{ conversations, skipped, failed, instructions, notes, unsummarized }`. Both routes go through `projectRoot`, so a template or scratch project works and a vanished folder is 404 `project_missing`.
- **The optional summary:** off by default. `ai.summarize(cli, text, prompt?)` takes a prompt (Compact keeps its own). It runs once per CLI on that CLI's newly imported sessions only, so Claude Code history goes only to Claude Code and Codex history only to Codex, asking for at most 8 one-line facts; each line is saved with `memory.add(…, 'ai')` (400 characters, duplicates kept once). It is the only step that sends text to an AI, and the box says so. A CLI that cannot summarize is reported, and the conversations stay.
- **UI (`apps/platform/src/workspace/ImportHistory.tsx`):** `ImportStep` inside the add dialog, `ImportHistoryDialog` elsewhere. Groups: Conversations (provider mark, title in a `<bdi dir="auto">` so only the title takes its own direction, date and size in the current locale, a Worktree badge, already imported shown checked and disabled with Already in Forge; select all / none), Instruction files (names in a `<bdi dir="ltr">` in Geist Mono, characters left, Too long for the room left on a file that does not fit, which CLI already reads it), Skills (which CLI finds them by itself), Not readable here (Cursor and Windsurf when present, claude.ai and ChatGPT always), and the summary box. While the job runs, its last line is a `role="status"` line; at the end a toast, and the conversations, context and scan are refreshed. Focus goes to the step's title; nothing new moves. In Forge, imported turns read Done outside Forge (no Apply or Discard), the thread opens with "Imported from <CLI>, <date>", and the project tree shows the CLI's mark for an imported conversation. Phosphor `ClockCounterClockwise` and `Info`; logical classes only; all texts in fr, en and ar (the Arabic needs the native review of HANDOVER §7).
- **Questions of the plan, with the answer taken:** 1. What an imported session becomes: (c) a normal conversation whose turns are marked done outside Forge, continued like any other. 2. Which sessions are offered: (b) all listed newest first, those of the last 90 days ticked, at most 50 per import, sessions with no real request hidden. 3. Subfolders and Claude desktop-app worktrees: (a) yes, worktrees marked. 4. Instruction files: (a) copied into the Forge instructions under "From <file>", editable; ticked by default except `CLAUDE.md` in a template project; the 8,000-character limit applies to the total. 5. Bringing in again: (a) sessions already imported are skipped. 6. Mask obvious secrets: (a) yes, a small list of key patterns. 7. A summary into memory: (a) a box, off by default, each CLI summarizing only its own sessions, up to 8 notes. 8. Claude Code's own memory folder: (b) not now (`TODO(frescokit)` below). 9. Where it is offered: (b) after Add an existing project, in Instructions & memory, and after a project from scratch on an existing folder (§6.1 is built).
- **Tests:** `apps/platform/server/ai-import.test.ts` (folder names on real examples; `samePlace` with case, `\\?\`, subfolders, worktrees, siblings, Git Bash paths and POSIX; a Claude session with wrappers, sidechain, thinking, tool use, tool results, a broken line and `custom-title.json`, its worktree found and same-prefix folders refused; Codex as `.jsonl` and `.jsonl.zst` with wrappers, reasoning, a shell call and `apply_patch`; secrets masked; 1,000 turns keep the newest 200; long texts cut; instruction files and skills; other apps). `apps/platform/test/conversations.test.ts` (imported turns told as done outside Forge, one file per session, `imported` in the list). `apps/platform/test/ai-import.test.ts` (the routes with fixture homes in a temporary folder and the fake CLIs: the scan without file paths, `CLAUDE.md` unticked only in a template project, the upgrade history route still answers, `project_missing`; the import with instructions under their heading, the room left, a second import skipped, unknown sessions and files and more than 50 refused, the limit with nothing written, a session deleted after the scan counted as failed, and the summary with each fake CLI given only its own sessions). UI: `workspace/ImportHistory.test.tsx` (groups and unreadable lines, default ticks, disabled rows, only what is ticked sent, select all / none, nothing found) and `screens/Dashboard.test.tsx` (the step after adding a folder when something is found; closing as before when nothing is).
- **Checked on this machine, read only:** the scanner and reader were run on the person's own logs for two folders (no content printed, counts only): this repository (2 Claude Code sessions, 31 turns) and `D:\Neru` (13 Claude Code and 3 Codex sessions, the Codex ones zstd; 15 read into 148 turns in 7 s, none failed). The scan took 2 to 3 s each, as it reads the start of every session file in the folder's own Claude folders and the first records of every Codex file.
- **Checked in the built platform:** `e2e/platform-serve.mjs` (fake CLIs) on a throwaway state folder, with `CLAUDE_CONFIG_DIR` and `CODEX_HOME` pointed at fixture homes: a project from scratch on a folder with one Claude Code session, one Codex session, `CLAUDE.md` and `AGENTS.md`; Instructions & memory → Bring in AI history… showed both sessions and both files ticked with the room left, and the Cursor and Windsurf lines (this machine has both); Bring in gave the toast, the tree showed each CLI's mark, the conversation opened with Imported from Claude Code and Done outside Forge, and a follow-up request continued it on a working copy. This look moved the file names into the boxes' labels.
- **Not verified:** the step was not run through Playwright (the plan's e2e test with fixture homes in `e2e/platform-serve.mjs` and an Arabic pass was not written: this session was asked not to run `npm run e2e`), and no real summary run was made (the fake CLIs cover it). `npm run check`, `format:check` and the e2e suite were not run as a whole. A Codex `.zst` session on a Node without `zlib.createZstdDecompress` (before 22.15) is skipped rather than listed as not readable, because where it ran cannot be told without decoding it. Very long folder paths that Claude Code may name differently were not seen.
- **Review fixes (2026-12-21):** a review reported seven defects; each was checked against the code, found real and fixed with a test. (1) Claude Code writes a compaction's summary as a `type: 'user'` record ("This session is being continued from a previous conversation…"); it became a fake turn and could become the title. 47 of this machine's session files hold one (checked read only, counted with grep). `plainClaude` now drops `isCompactSummary` and `isVisibleInTranscriptOnly` records. (2) Titles (first request, `custom-title.json`, Codex `thread_name`) were not masked, so a key in the first request reached the page, the job log and the conversation file; both scanners now mask them. (3) Instruction file names had no direction of their own, so `.cursorrules` read `cursorrules.` in Arabic; the name is now a `<bdi dir="ltr">`. `Checkbox`'s `label` (packages/ui, beUI) now takes a node, not only a string. (4) `dir="auto"` sat on the whole row, so an English title in Arabic turned the box and the description left to right; only the title is isolated now. (5) One ticked session deleted between the scan and Bring in refused the whole import, and every retry failed the same way; it now counts as failed and the others come in. (6) The Codex scan read up to 1 MB of every rollout on each GET and POST; it now stops after the first record when the session ran elsewhere (on this machine: 96 ms for this repository, 160 ms for `D:\Neru`, read only). (7) Closing Add project while the post-add scan ran left that scan to open the import step the next time Add project was opened, and a project from scratch did not open; a scan that ends after the close is now dropped, and the close still opens the scratch project. Not done: the scan is not cached between GET and POST (POST rescans so it never trusts the page's list).
- **Alternatives:** read-only imported conversations (HANDOVER's suggestion; continuing costs nothing since the context is shared, D105); a summary only; a live link to the instruction files (the person sees and edits what is sent with a copy); matching moved projects by git remote (guesswork); Claude's memory folder now (empty here, so its format could not be checked).
- **Decided by:** Luzi (delegated on 2026-12-20: build every remaining HANDOVER item; the plan's recommended answers taken); details by Claude, open to review.

## D128. Review fixes for D122 to D125 and the docs

- **What:** the reviewers' findings of 2026-12-20 on D122 (Message Scroller rail, File Diff), D123 (image viewer, Rare UI's Grid Reveal), D124 (browser annotations), D125 (Rare UI's Scratch Card) and the docs, each checked against the code; the real ones fixed with tests, one commit per item, and each entry's text corrected in place. D122: rail ticks and the jump button started from the keyboard scroll at once (pointer stays smooth, beUI's motion); the ticks shrink to fit the rail (14 px at most, 4 px at least) and the rail scrolls instead of clipping the first and latest messages; `parseDiff` names a binary file from git's note (`diff_binary`, fr, en, ar) and follows each hunk's line counts, so a removed `-- …` or added `++ …` line is not read as a new file. D123: a failed image-change request keeps the viewer open with its marks and words (the composer is left alone); what the AI is told about the two pictures, and what was pointed at in the browser, now go as the request's `note` (new field of `POST …/conversations/:cid/turns`, read by the first step only, never saved as the request), so the person's bubble shows only their words; the live grid stays until the conversation is read again, so it no longer blinks out; a picture reveals when this page watched its turn at work, not by time since the turn started; attaching several files keeps those uploaded before one fails. D124: picks are numbered alike on the picture, in the count and in the AI's list, a pick the page removed drops out, and at most 12 can be made; the capture shifts panes scrolled inside the page and moves sticky bars to where they show; Escape lets a selected mark go before closing, and Delete or Backspace no longer clear everything; the unused `element` and `region` attachment kinds and their strings (`br_region`, `br_card_element`, `br_card_region`) were removed. D125: a reveal no scratch made (a strip activated from the keyboard, "Show without scratching") shows the value at once, a scratch keeps Rare UI's sweep and fade exactly; the card's own text takes `inkOn`'s colour (`ink`), so it reads on a light project colour; the strip's fade honours reduced motion; "Show without scratching" hands its focus to the first copy button; `bo_scratch_hint` removed. `@frescokit/cli`: `readPackOutput` holds npm pack's parsing, tested with npm 11's list and npm 12's object. Docs: ARCHITECTURE (Rare UI's Grid Reveal and Scratch Card in `src/rare/`, beUI's Preview Rail; the stand-in sentence removed), ROADMAP (the stand-in sentence replaced), the licence table's Rare UI row, the changelog (the npm 12 fix and these fixes).
- **Rare UI's look kept (Luzi: "the same texture, the same everything", only the logo, the text and the colour change):** nothing in the Scratch Card's or Grid Reveal's texture, timings or animations was shortened or changed. The keyboard-only reveal skips them without touching the pointer path (a scratch plays Rare UI's 420 ms fade and 1.1 s sweep as before); the ink colour applies to the text only, white as Rare UI's on dark colours. The Grid Reveal still starts anew from its first cells when the picture arrives: Rare UI's component rebuilds its grid when it is given its `src`, and changing that would change the component.
- **Rejected or kept, with reasons:** with the rail on, Message Scroller hides the conversation's scroll bar: that is beUI's design (the rail replaces it), kept. Marks drawn in the browser follow the page's own scroll only, not a pane scrolling inside it: while the layer is up the wheel scrolls the page, not such a pane, so a mark cannot drift from its content; recorded in D124 rather than anchoring each mark to a pane. The overlay accepts any `#rrggbb` colour: that is all it needs to put one in an attribute safely, so D124 and the comment in `Browser.tsx` were corrected instead of adding a second list to keep in step. Images from a turn that ended while the page was closed are shown without a reveal (the old 10-minute window is gone).
- **Tests:** `packages/ui/src/agents/message-scroller.test.tsx` (pointer smooth, keyboard at once, for ticks and the jump button; ticks fit a long thread), `apps/platform/src/workspace/DiffView.test.tsx` (binary files; `-- `/`++ ` lines in a hunk), `apps/platform/src/workspace/ImageViewer.test.tsx` (the note apart from the words; a failed request keeps the viewer; files attached one by one), `apps/platform/src/workspace/MadeImage.test.tsx` (new), `packages/ui/src/rare/rare-reveal.test.tsx` (Grid Reveal under reduced motion and on error; Scratch Card scratched past its threshold and not before, keyboard at once), `apps/platform/src/workspace/BackOffice.test.tsx` (focus after Show without scratching; near-black text on `#fde047`), `apps/platform/server/overlay.test.ts` (Escape and the keys, Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y, dragging a mark, numbering and the cap of 12, the drawing-only fallback), `apps/platform/test/ai.test.ts` (the note reaches the AI and is not saved), `packages/cli/test/pack-output.test.ts` (new). Seen in a real browser: a scratch Playwright script in Chromium loaded a page with a sticky header and a pane scrolled to its 13th row, ran the overlay and captured; the picture matched the screen, where the code before this fix drew the pane at its 3rd row.
- **Not verified:** none of D122 to D125's screens was looked at in the built platform after these fixes; Rare UI's three scratch cards and the Grid Reveal in particular have still never been seen there (pointer scratching, the light, a light colour, Arabic, a generated image resolving). No real AI run took a `note`. The `[&_*]:transition-none` class that stops the card's smaller fades on a keyboard reveal was checked in the tests' markup, not in a browser.
- **Alternatives:** asking Luzi to accept keyboard-triggered motion as an exception (not needed: it could be skipped without touching the pointer path); stripping the context from the bubble on the client (fragile; a separate field keeps the request as the person wrote it); keeping the live grid and passing it the picture (Rare UI's grid restarts on a new `src` anyway).
- **Decided by:** Claude, following the reviewers' findings and Luzi's instruction that Rare UI's components keep their look; open to review.

## D129. Forge protects the work: kept on Stop or failure, a safe Apply with Undo, an inactivity limit

- **What:** the first batch of `docs/AUDIT-firstmate-t3code.md` ("protect the work"), chosen by Luzi on 2026-12-21.
  - **Work kept when a run stops or fails** (`ai.ts` `run`, the turn route in `app.ts`): a first turn that is stopped, stalls or fails no longer deletes its working copy. If it changed anything, the copy stays for review like a finished turn: the turn reads "Stopped: N changes kept for review" (or "Failed: …"), the review bar shows its files, Apply and Discard work as usual, and a new message carries on in the same copy with either AI. Only a first turn that changed nothing is cleared away. The turn records `kept`; Apply or Discard settles it, keeping its outcome (stopped or failed) and recording what was applied.
  - **An inactivity limit instead of a 10-minute wall clock** (`ai.ts`): a run is stopped after 15 minutes with no output from the CLI (`ai_stalled`, shown as stopped, its work kept), with a 4-hour hard limit for a runaway. Ultracode runs could not finish inside the old 10 minutes. Tests shorten the limit with `FRESCOKIT_AI_IDLE_MS`.
  - **A safe Apply** (`ai.ts` `apply`): each chosen file is compared with its version when the copy was made (the copy's git index). Unchanged in the project, the AI's version is written as before. Changed in the project since, the two are merged line by line with `git merge-file`. When they clash, when the project removed the file or added one the AI also added, or for a non-text file changed on both sides, nothing at all is written and the page names the files (409 `ai_apply_conflict`, with `files`); a dialog offers to keep the project's version or write the AI's over it (`force`). The toast says how many files were merged.
  - **Undo apply** (`ai.ts` `undo`, `POST /projects/:id/conversations/:cid/undo`): every Apply keeps what it replaced (each file's earlier content, or that it did not exist, and a hash of what it wrote) in the platform's home, `apply-undo/<run>/`, so it outlives a restart. The conversation shows "N files written to the project by the last Apply" with **Undo apply**, until the next Apply in that conversation, which replaces it. Undo puts every file back (a file Apply added is removed), but only if none was changed since the Apply wrote it; otherwise nothing is undone and the files are named (409 `ai_undo_changed`). The turns it settled read "applied · undone". Deleting the conversation drops its undo.
  - **A fix found by the audit:** the rules sent the AI to `node_modules/@frescokit/schema/dist/modules.d.ts` for the module format, but `node_modules` is never copied. The type file is now copied into the copy's `.atelier/` (kept out of the changes by git's exclude, like attachments), from the project's install or, failing that, the platform's own, found by walking up from the server's folder; the rules point there.
  - **Reading a project's site no longer freezes the platform** (`describe.ts`): after a change in `custom/` or `core/` (an Apply, for one), the next reading of the project's details ran `npm run build` and the reading script with `spawnSync`, inside the request: the whole server waited, the conversation's refresh included, which is why a turn could take many seconds to show as applied, and why a new project's page could sit on "Loading…". Found while checking this batch in the end-to-end tests. Both now run with `spawn` and are awaited, and requests that arrive during a reading share it. `describeSite` and `siteBrand` became async; their routes await them. The end-to-end wizard test now gives a new project's page 60 seconds, since its first reading builds the project.
- **Why:** with Stop or a crash, minutes of good work were thrown away; Apply wrote whole files over anything the person had changed meanwhile (the code tab, an editor), with no way back; and the 10-minute limit cut long runs. firstmate never tears down unapplied work and ties merges to the verified head; t3code restores checkpoints. A server that freezes during a build makes every one of these slower to see.
- **Strings:** `ai_out_stopped_kept`, `ai_out_failed_kept`, `ai_out_undone`, `ai_applied_merged`, `ai_conflict_title`, `ai_conflict_lead`, `ai_conflict_keep`, `ai_conflict_force`, `ai_undo`, `ai_undo_lead`, `ai_undo_hint`, `ai_undone`, `error_ai_stalled`, `error_ai_apply_conflict`, `error_ai_undo_changed`, `error_ai_undo_none`, in fr, en and ar. Icon: Phosphor `ArrowCounterClockwise`. `AiError` now carries details, sent with the error like `PlatformError`'s.
- **Tests:** `apps/platform/test/ai.test.ts`, "protecting the work (D129)", with the fake Claude Code: a stopped first turn keeps its work and applies it; a silent run is stopped as stalled and keeps its work; a file changed at its top by the person is merged with the AI's change at its end; a clash and an added file are refused untouched, written with `force`, then undone back to the person's versions; undo removes a file Apply added and refuses when a file changed since; the AI finds the module format in `.atelier/`, outside its changes.
- **Checked in the built platform with the real Claude Code (Haiku):** a one-line change applied over a file the project had changed at the same place showed the conflict dialog with nothing written; "Write the AI's" applied it; Undo apply put the project's version back and the turn read "applied · undone". A six-file request stopped after its first files kept four of them, shown as "Stopped: 4 changes kept for review".
- **Not done here (next batches of the audit):** worktrees instead of full copies, several runs per project, runs that survive a platform restart (a copy in `%TEMP%` is still lost on restart; the undo is not), native session resume, Codex through app-server.
- **Alternatives:** applying the files that merge cleanly and leaving the clashes (a half-applied change is harder to reason about than none); git refs in the project for undo (projects from scratch need not be git repositories, and it would touch the person's repository); a pause instead of a stop on inactivity (no CLI here can be paused).
- **Decided by:** Luzi (the batch, 2026-12-21); details by Claude, open to review.

## D130. Forge works in git worktrees, and runs several conversations at once

- **What:** the second batch of `docs/AUDIT-firstmate-t3code.md` (items 5 and 6), chosen by Luzi on 2026-12-21.
  - **A git worktree per run instead of a full copy** (`ai.ts`, `workingCopy`, `worktreeOf`): when the project's folder is the top of a git repository, a run works in a detached git worktree in the platform's home (`worktrees/<run>`), never in the project's folder. It starts from a snapshot of the project as it is now, uncommitted and untracked files included: a commit built through a temporary index (`GIT_INDEX_FILE`, `read-tree HEAD`, `add -A`, `write-tree`, `commit-tree`, with FrescoKit as author), so the person's own index, branch and files are never touched. Left out of the snapshot, as a copy leaves them out: what `.gitignore` ignores, every `.env` (also a tracked one), `node_modules`, `dist` and `uploads`, and in a project from scratch the heavy environments of D126 (`.venv`, `target`, `.next`…), excluded by pathspec before anything is written. A folder that is not the top of a git repository (or where git refuses) still gets the plain copy. Changes, Apply, its merge and Undo (D129) work the same on both, against the snapshot. Discard and Apply remove the worktree and prune it from the repository; at start, the worktrees a stopped platform left behind are removed and each project's repository pruned (`sweep`). `.atelier/` (attachments, the module format) is now left out of the changes by `changes()` itself, since a worktree shares its repository's exclude file.
  - **One run per conversation, not per project** (`ai.ts` `check`/`run` `lane`; the turn route passes `<project>:<conversation>`): several conversations on one project run side by side, each in its own worktree; a second request in the same conversation is still refused (`ai_busy`), as steering covers that case (D116). A request outside a conversation keeps one run per project.
  - **A cap across the platform** (`maxRuns`, 3, or `FRESCOKIT_AI_MAX_RUNS`): beyond it a run waits for one to end, in order; its turn shows "Waiting: other requests are already running" (`queued` line, never saved as something the AI said).
  - **Where each conversation stands** (`GET /projects/:id/conversations` adds `running` and `review`): Forge's sidebar marks a running conversation with a spinner (still under reduced motion) and one with changes waiting for review with a dot, polls every 2 s while one runs and every 10 s otherwise (a run started in another tab), and a toast says when a conversation other than the one open ends ("… is done: changes are waiting for your review", with Open).
- **Why:** an agency works on several client sites, and several tasks in one site, at once; one run per project made the second wait or fail. A full copy of a site on Windows is slow and heavy; a worktree shares the repository's objects and starts from the project's own history. firstmate gives each crewmate its own worktree; t3code a worktree per thread, from a snapshot commit of the dirty tree.
- **Strings:** `ai_st_queued`, `atelier_conv_running`, `atelier_conv_review`, `atelier_conv_done`, `atelier_conv_done_review`, `atelier_conv_open`, in fr, en and ar. Icon: Phosphor `CircleNotch`.
- **Tests:** `apps/platform/test/ai.test.ts`, "worktrees and several runs at once (D130)": a git project's run works in a worktree with the uncommitted draft in and `.env` and an ignored-by-nobody `.venv` out, registered in `git worktree list` while it waits, the person's `status` and `HEAD` unchanged, applied, then gone from the repository; two conversations run side by side while the same conversation refuses a second request, the list says which runs, the second waits its turn with the cap at one, both end with changes to review, the waiting line is not saved, and discarding removes both worktrees. `AiHelper.test.ts`: the waiting state.
- **Checked in the built platform with the real Claude Code (Haiku):** on Atlas Cafe (a git repository with no commit yet), two conversations started at the same moment each ran in its own worktree (both listed by `git worktree list`), changed only their own file, and both applied; the repository then listed the project alone. With one conversation open, a run finishing in another raised the toast and its review dot.
- **Known limits:** a snapshot writes the untracked files' contents into the repository's objects (unreferenced once the worktree goes, cleaned by git's own maintenance), as `git stash -u` does. Runs still live in memory: a platform restart loses a waiting run's worktree (swept at start). A run cannot use the project's `node_modules` (not linked, so the AI's commands cannot reach the project before review); `TODO(frescokit)`: an opt-in install per worktree. Two runs changing the same lines meet at Apply, which names the clash (D129).
- **Alternatives:** keeping the copy and only lifting the lock (as slow, and as heavy, per run); a branch per run in the project's repository (visible in the person's branches, and a checkout would touch their files); linking `node_modules` into each worktree (an `npm install` run by the AI would change the project's own folder before review).
- **Decided by:** Luzi (the batch, 2026-12-21); details by Claude, open to review.

## D131. beUI's Chat App parts copied

- **What:** Part A, step 1 of `docs/PLAN-forge-chat-app-settings.md`: the parts of beUI's **Chat App** (https://beui.dev/components/agents/chat-app) that the repository did not have are copied into `packages/ui`, adapted as for D122, with tests. Forge's screens do not use them yet (the next steps wire them in), so nothing changes for the person today.
- **Source and licence:** beUI's public registry, fetched with curl on 2026-12-21 (all answered 200): `https://beui.dev/r/chat-app.json` and each part's own entry, `message.json`, `message-bubble.json`, `prompt-input.json`, `streaming-response.json`, `agent-activity.json`, `citations.json`, `thinking-shimmer.json`, `text-shimmer.json`, `image-generation.json` (`message-context`, `loading-states` and `sound` have no entry of their own: 404; their files come inside the entries above). Chat App's copy of each part and the part's own entry are identical apart from the source comment on their first line. Author Saurabh Chauhan; MIT (beUI's public library; beUI Pro has a separate paid licence); none of these needs a Pro key. Each copied file's header names its page, its registry entry, the licence and what FrescoKit changed.
- **Files copied** (path → registry entry):
  - `agents/chat-app.tsx` → `chat-app.json`: the shell (beUI's Animated Sidebar provider, FrescoKit's D96 copy, and the fold of the sidebar when the shell is narrower than 600 px). As published.
  - `agents/message.tsx` → `message.json`; `agents/message-context.tsx` (inside `message.json`); `agents/message-bubble.tsx` → `message-bubble.json`.
  - `agents/prompt-input.tsx` → `prompt-input.json`.
  - `agents/streaming-response.tsx` → `streaming-response.json` (beUI's; Rare UI's `rare/streaming-response.tsx`, D104, which Forge uses today, is untouched).
  - `agents/agent-activity/{index.tsx, activity-row.tsx, messages.ts, types.ts}` → `agent-activity.json`.
  - `agents/citations.tsx` → `citations.json`, with its helpers `lib/favicon.ts` and `lib/hooks/use-favicon.ts`.
  - `agents/loading-states/thinking-shimmer.tsx` → `thinking-shimmer.json` (its `messages.ts` was already here, D116); `motion/text-shimmer.tsx` and `lib/text-shimmer.ts` → `text-shimmer.json`.
  - `agents/image-generation.tsx` → `image-generation.json`: the registry's agent Image Generation is, line for line, the component already copied for D114 into `motion/image-generation.tsx`; the new path only re-exports it, so there is one copy.
  - Already here and reused, not copied again: AI Sidebar, Message Scroller, Todo List, Tool Approval, Approval Card, Tool Result, Code Block, File Diff, Agent Code, Agent Disclosure, Icon Swap, Clip Resize Frame, Animated Sidebar, Tooltip, Dropdown Menu, Menu highlight, Button, the hooks and `lib/` helpers, and the sound engine (`lib/sound.tsx`, `lib/sounds/*`, `lib/audio-context.ts`). Compared with the registry of 2026-12-21: their differences are FrescoKit's own adaptations (D96, D116, D122); no newer upstream change that matters was found.
- **Changes to the copies:** Lucide swapped for Phosphor (CaretDown, ArrowUp, Plus, Square, Check, Copy, ArrowCounterClockwise, ThumbsUp/ThumbsDown with Phosphor's fill weight for a chosen rating, BookOpenText, ArrowSquareOut mirrored with `rtl:-scale-x-100`, Globe, Brain, Chat, Circle, FileText, ImageSquare, MagnifyingGlass, PencilLine, TerminalWindow, Wrench; beUI's `strokeWidth` props dropped, Phosphor has none); logical sides (`ps-5` for lists in bubbles and replies, `ms-auto`, `ms-1`, `-ms-1`, `pe-1`, `ps-4`/`ps-8`, `text-start`); transform origins that follow the speaker in right-to-left too (Message's pop-up, the bubble's surface, Prompt Input's command list: `origin-bottom-left rtl:origin-bottom-right` and the reverse); our tokens (Agent Activity's added and removed counts in success and destructive at File Diff's contrast instead of emerald and rose; everything else already used the neutral, primary and destructive tokens); imports on `@frescokit/ui/…`. Texts stay beUI's English defaults inside `packages/ui`; the platform passes its catalogue's fr, en and ar texts in through `labels`, as the earlier copies do. Motion is beUI's and respects reduced motion where beUI does; Agent Activity's active step, which beUI pulses regardless, holds still under reduced motion.
- **Sounds (Luzi's answer to the plan's question 2: on, with a mute):** beUI's menus and button can play its synthesized UI sounds, but they are off by default and Prompt Input never turns them on, so Chat App as published is silent. Prompt Input gets a `sound` prop, **on by default**, passed to its add and model menus (open, close, select) and its send button (press). Ways to mute: the `sound` prop; `SoundProvider enabled={false}` (beUI's, the deepest provider wins); and a page-wide `setSoundsMuted(true)` in `lib/audio-context.ts` (re-exported from `lib/sound.tsx`, read with `useSoundsMuted`), which wins over every provider and is meant for the Forge settings' mute switch. beUI plays its sounds under prefers-reduced-motion; FrescoKit does not: `useSound` and `getAudioContext` stay silent while the system asks for reduced motion, for every beUI sound in the package. The platform and the back office still wrap everything in `SoundProvider enabled={false}` (BRIEF §4.3: no sounds in a tool); for Chat App's sounds to be heard, Forge's screen will nest `<SoundProvider enabled>` around it when it is wired in, and the Forge settings will drive `setSoundsMuted`.
- **Tests (Vitest, happy-dom):** `agents/message.test.tsx` (rows marked for Message Scroller's rail, named from labels, sides and corners in both directions, logical classes, a bubble rendered as a button, the typing dots' screen-reader text, the collapsible bubble opening and closing), `agents/prompt-input.test.tsx` (Enter sends the trimmed text and model and empties the box, Shift+Enter and an empty prompt do not, Stop, the slash list with arrows, Enter and Escape and its ARIA wiring, logical classes, and the sounds: played by default, silent with `sound={false}`, under a muted provider, played in a nested enabled provider, silent while `setSoundsMuted(true)`), `agents/streaming-response.test.tsx` (live region, actions once complete, copy, retry, the rating toggle, the sources disclosure), `agents/citations.test.tsx` (the list's toggle, a marker opening it and lighting its source, the favicon falling back to a globe), `agents/agent-activity.test.tsx` (the live status, the summary and its disclosure, durations, tool rows in our tokens, a web search), `agents/chat-app.test.tsx` (the shell's width and frame, the fold and return as the shell narrows and widens, a controlled sidebar left alone, the Thinking Shimmer and its reduced-motion rule, Image Generation's single copy), `agents/reduced-motion.test.tsx` (no sound and no audio context under reduced motion, an active step that holds still), `lib/sound.test.tsx` (on by default, providers, the page-wide mute).
- **Alternatives:** keeping Chat App's sounds off, as beUI ships them and as the plan recommended (Luzi chose them on); a second copy of Image Generation at `agents/` (two copies of one component to keep in step).
- **Decided by:** Luzi (plan approved 2026-12-21, sounds on); details by Claude, open to review.

## D132. Forge's column on beUI's Chat App, with the full AI Sidebar: folders, pins, moves within a project

- **What:** Part A, step 2 of `docs/PLAN-forge-chat-app-settings.md`. Forge's page (`AiPage`, `apps/platform/src/workspace/AiHelper.tsx`) is now beUI's **Chat App** shell (`agents/chat-app.tsx`, D131), composed as beUI's own demo composes it: beUI's **Animated Sidebar** at the inline start (so on the right in Arabic), the main pane in **AnimatedSidebarInset** (the page header, the conversation and the right panel with the browser and the terminal, unchanged), **AnimatedSidebarTrigger** in the main pane's header and **AnimatedSidebarRail** on the column's edge. The column (`ForgeSidebar` in `workspace/Atelier.tsx`) has a top **AnimatedSidebarMenu** with Forge's own entries, New conversation, Search and Import history (the existing Import history dialog, D127, for the current project), then an **AnimatedSidebarGroup** "Projects" holding the **full AI Sidebar** (`ProjectTree`). Forge settings is not in the menu yet: Settings has no Forge section until Part B, which adds the entry with it. The platform's own sidebar (`Shell.tsx`) is unchanged.
- **The tree:** projects are beUI's `project` rows, the person's folders inside a project are `folder` rows (folders can hold folders), conversations are `file` rows, and a pinned conversation is beUI's `bookmark` kind: beUI draws it with its bookmark icon, and it sits first in its own folder (or at the top of its project), before the folders and the other conversations (newest first). beUI's kinds have no "pinned file", and bookmark is a leaf as a file is, so a pinned conversation keeps every behaviour of a conversation. The running and review marks (D130) and an imported conversation's CLI mark (D127) still take the icon's place (running, then review, then pinned, then the CLI); the finish toast, the "+" for a new conversation on each project, the polling and the search are kept. Each row's menu (beUI's `ResourceMenuAction`): a conversation has Rename, Pin or Unpin, Move to (its project's root and folders) and Delete; a folder has Rename, New folder, Move to and Delete (only when empty); a project has New folder. A new folder is named "New folder" and starts renaming in place at once. Conversations and folders rename in place (double-click a conversation, the menu or F2). Every AI Sidebar text (actions, move announcements, the drop zone, rename and move failures) now comes from the catalogue in fr, en and ar (`ai_sb_*`), where before only two did.
- **The moves rule:** a conversation or folder moves within its project only, by drag, by beUI's keyboard moves (Alt+Shift+arrows) or by Move to. The sidebar sends the project it was dropped in (`project`) with the new folder; the server refuses another project (`400 move_other_project`, "A conversation stays in its project: its context, working copy and memory are the project's"), and beUI's `onMove` rejection rolls the row back, with a toast saying why. A drop outside every project is refused the same way without asking the server; a project moved stays where it is (`atelier_move_project`). A new order among the same siblings is not saved: the list keeps its own order (pinned, folders, newest). The tree's items are memoized on the queries' data (TanStack's `combine`), so a move shows at once and stays shown until the server's answer comes back.
- **Storage and routes:** in the platform's home with the conversations, never in the project: a conversation's JSON gains `folder` (a folder id or null) and `pinned`; a project's folders are `conversations/<project>/folders.json`, `[{ id, name, parent }]` (ids of 12 hex characters, names of 1 to 80 characters without control characters, 200 folders at most). `GET /projects/:id/conversations` returns `folder` and `pinned`. New routes: `GET /projects/:id/folders`, `POST` (name, parent), `PATCH /projects/:id/folders/:fid` (name, parent; never into itself or one of its own folders: `folder_cycle`), `DELETE` (only when no conversation and no folder is in it, else `409 folder_not_empty`). `PATCH /projects/:id/conversations/:cid` now also takes `folder` and `pinned` (a folder of another project: `400 folder_unknown`; a pinned that is not a boolean: `conversation_patch`), still renames with `title`, and checks the title before writing anything. Filing and pinning do not change a conversation's date. The list of conversations skips `folders.json`. Errors go through the catalogue (`error_folder_*`, `error_move_other_project`, `error_conversation_patch`).
- **What changed in behaviour:** folding is beUI's: the trigger in the header, the rail on the edge, a click on the resize edge (as the platform's own sidebar, D115), and folded, the column keeps the menu's icons as a rail (beUI's `collapsible="icon"`), which replaces the old slim rail with its toggle and New conversation. The column's own Hide button is gone (the header's trigger does it). The choice is still kept (`fk-platform-ai-list`), opening the browser still folds it once, and a wide browser still hides it. Below 600 px of shell width Chat App folds it by itself, and on a phone-sized window it is beUI's sheet, opened from the header's trigger (before, the list was not reachable there). The width is still dragged (208 to 360 px, 256 by default, `fk-atelier-list-width`, D122), now through Chat App's `sidebarWidth`. Search is a menu entry: it shows the search box (unfolding the column first if needed), Escape clears and hides it. "[" and Ctrl+B still fold the platform's sidebar only: Animated Sidebar gains a `keyboardShortcuts` prop (FrescoKit), off for Forge's nested provider, so one key never folds both. The AI Sidebar gains a `renameId` prop (FrescoKit) to start renaming a row once it shows, its folders opened. The e2e selectors keep working: the column is still a navigation named "Conversations".
- **Fixed on the way:** beUI's row menu is portalled, but React bubbles its clicks to the row, so any menu action also selected the row (Delete or Move to opened the conversation first). `ai-sidebar/resource-row.tsx` now keeps the menu's clicks to the menu (FrescoKit comment in the file); `Atelier.test.tsx` checks that Move to leaves the page where it was, and fails without the fix.
- **Seen in the built platform** (`e2e/platform-serve.mjs` with the fake CLIs, two projects from scratch made through `POST /api/projects/scratch`, conversations and nested folders through the new routes): in English, light: pinned first with the bookmark, folders, a folder in a folder, the menu's Move to (a conversation moved into a nested folder), a drag of a conversation onto another project refused with the toast and rolled back, the fold to the icon rail by the header's trigger, Search from the rail unfolding the column and filtering; in Arabic, dark: the column on the right beside the platform's rail, a folder's menu with Rename, New folder and Move to (no Delete: not empty) in Arabic; English, dark, as well.
- **Sounds:** Forge's page is wrapped in `<SoundProvider enabled>` (beUI's; the deepest provider wins), so Chat App's sounds are on in Forge only, as Luzi answered (D131); the platform keeps `enabled={false}` around everything else, reduced motion still silences them, and the mute switch comes with the Forge settings (Part B). Nothing in the column plays a sound yet; the composer that does (Prompt Input) comes in step 3.
- **Tests:** `apps/platform/test/conversations.test.ts` ("folders and pins (D132)", on two projects from scratch through the real routes): folders made, listed, nested, renamed and stored in the platform's home; a bad name, another project's folder, a loop, an unknown folder and an empty change refused; a conversation filed and pinned without changing its date, back to the root and renamed in one request; a move into another project and another project's folder refused with nothing changed; a folder deleted only once empty; `folders.json` never listed as a conversation. `apps/platform/src/workspace/Atelier.test.tsx`: the order (pinned with beUI's bookmark, folders, the rest), the search keeping the folders on the way, the rendered tree and its levels, a conversation dropped into another project refused by the server, rolled back and explained, Move to (its own project's folders only) and Unpin from the menu, rename of a conversation and of a folder, a new folder named in place. `packages/ui/src/agents/chat-app.test.tsx`: a nested shell with `keyboardShortcuts={false}` ignores "[" and Ctrl+B.
- **Alternatives:** pinned conversations in a "Pinned" section at the top of the project, or across projects (a pin would then hide where the conversation is filed); allowing moves between projects (a conversation's context, worktree and memory are its project's); beUI's `offcanvas` fold as in its demo (it would leave no way to start a conversation from the folded column; the icon rail keeps New conversation, Search and Import history at hand, as the old rail did); a "Forge settings" entry opening General until Part B (an entry that does not lead where it says).
- **Decided by:** Luzi (plan approved 2026-12-21); details by Claude, open to review.

## D133. Forge's thread and composer on beUI's Chat App parts

- **What:** Part A, step 3 (the last of Part A) of `docs/PLAN-forge-chat-app-settings.md`, with Luzi's answer to its question 1 (recommended, approved 2026-12-21): **beUI's Prompt Input and Streaming Response replace Rare UI's prompt box (D104) and streaming reply in Forge**, keeping every feature of today's box and the tables of today's replies. Forge's thread and composer are now composed as beUI's Chat App demo composes them (https://beui.dev/components/agents/chat-app), from the parts copied in D131. The turns moved out of `AiHelper.tsx` into `apps/platform/src/workspace/Thread.tsx`; `Session` (the open conversation, its review and composer) stays in `AiHelper.tsx`.
- **The thread** (`Thread.tsx`): each turn is a **Message Group** (named by its request, `role="group"`). The person's side is a **Message** (`from="user"`) with a **Message Bubble**: the files sent with it above (`SentFiles`, as before), @Claude and @Codex in their colours, and each message sent while the AI worked as an outline bubble under a "Sent while it worked" **Message Header** (D116). The AI's side is a **Message** (`from="assistant"`) with a **Message Avatar** (the CLI's mark) and a **Message Header** (the CLI's name, the model, the time), then:
  - **Agent Activity** for what it did, read from the activity lines (`stepsOf`): a file read, edited or written is beUI's tool row (Read / Edited / Wrote); a search in the project, a folder listed, a file deleted, a sub-task or another tool is a trace row with its own label; a web search is beUI's search row with the pages opened after it as its results (a page opened without one is a step of its own). The same step twice in a row counts once; commands are not steps (they are Tool Results with their output). Folded, its summary says what the steps add up to ("Read 3 files · Changed 1 file · 1 web search · Opened 2 pages"). While the AI works, its live row is the D114 thinking orb, beUI's **Thinking Shimmer** with the AiStatus labels (Thinking, or "Waiting: other requests are already running" while queued, D130; Researching; Reading the project; Writing), the file or command it is on and the time; with no step yet, that row stands alone. Rare UI's AiStatus and WebSearch are no longer used by Forge; with its prompt box and streaming reply, used by nothing else either, they were deleted on 2026-12-21 at Luzi's request (Rare UI's credit stays in Settings → About for its other components).
  - **Todo List** and **Tool Result** for its to-dos and commands, as before (D116); the Tool Results' status texts now come from the catalogue too.
  - **Streaming Response** for its words, with **Citations** of the pages it opened as its sources (beUI's sources disclosure, with favicons), and Copy. The thumbs are off (`rating={false}`: as in D104, they show only where a rating goes somewhere).
  - its pictures (D114, D123: Rare UI's Grid Reveal for a turn watched at work, the viewer with its editing tools; the image placeholder with Agent Progress while one is being made), what it remembered (D115), and a **Message Footer** with how the turn ended (pending, applied, discarded, failed, stopped, kept, undone, imported: D129, D127) and what it used.
  - An imported conversation's origin (D127) is beUI's **Message Marker**. The review bar, the conflict dialog and the Undo bar (D129), the Asks (D116) and the empty state are unchanged.
- **How tables are drawn:** beUI's Streaming Response takes rendered children and has no Markdown renderer, so FrescoKit has its own, **ReplyMarkdown** (`packages/ui/src/agents/reply-markdown.tsx`), written for this, not copied (Rare UI's licence forbids redistributing its components as a ported version): paragraphs, headings, quotes, lists, rules, **tables** (header, rows, each column's alignment, numbers right-aligned in their direction, wide tables scroll in their own box), fenced code in beUI's **Code Block** (D122; "Writing" while an open fence streams), inline code (a file or folder highlighted apart), bold, italics, links (http, mailto and in-page only), bare addresses and @mentions in their colours. While the reply streams, an unclosed marker reads as closed and a dot follows the last word. Each block takes its own words' direction (`dir="auto"`), so an English reply reads left to right in the Arabic interface. Two FrescoKit props on beUI's Streaming Response make room for it: `contentStyles` (off here: beUI's descendant styles for code and lists would override the renderer's tables, Code Block and highlighted paths) and `rating`. What is lost: Rare UI's word-by-word reveal; the words now arrive as the CLI sends them, as in beUI's demo.
- **The composer:** beUI's **Prompt Input** replaces `rare/prompt-box` in Forge, keeping every feature of the old box: the accessible names (the box "Ce que vous voulez", its send button "Lancer", Stop "Arrêter"), Enter and Shift+Enter, the placeholders (template, scratch, follow-up), the `+` menu (`ComposerMenu`: files or photos with Ctrl+U, a folder, slash commands, connectors, permission mode; now drawn as Prompt Input's own add button, its plus turning into a cross), attachments as cards inside the box (pasted, picked or dropped anywhere on the conversation), the AI, model and effort picker (`AgentMenu`, D116, D119, D120) with the limits under it, the context meter, Compact and the shared-context line under the box, the @mentions menu (typing @ offers the AIs) and their colours in the text, the skills (beUI's own slash list now lists them), steering while the AI works (D116), Stop, and the image viewer's change requests (D123). FrescoKit additions to the copied Prompt Input (each noted in the file): `header` (the attachments), `decorate` (the layer behind the text that colours a /skill and the @mentions), `steer` (while it works, typed text sends and the button stops only when the box is empty, as the old box did), `textareaRef`; the caret follows a value set from outside (the `+` menu's Slash commands opens the list); slash commands may hold `:` and `.` (skills such as `plugin:skill`).
- **Fixed on the way:** a message sent in the instant between a request and the start of its run was refused as a second request (`ai_busy`) and only put back in the box with an error; the composer now holds it (the button stays Stop, Enter waits) until the run has started, then it steers. Agent Activity's summary button (beUI's) grew past its row with a long summary (Arabic): it now truncates within the row.
- **Sounds:** Prompt Input's send button plays beUI's press sound (on by default since D131); Forge's `SoundProvider enabled` (D132) lets it play; the platform's own mute and reduced motion still silence it. The `+` and model menus are Forge's own popovers, which play none.
- **Strings:** `ai_msg_user`, `ai_msg_assistant`, `ai_sources`, `ai_act_*` (step labels and the summary's parts), `ai_tool_running`, `ai_tool_success`, `ai_tool_error`, `ai_tool_cancelled`, `ai_tool_copy`, in fr, en and ar.
- **Tests:** `apps/platform/src/workspace/Forge.test.tsx` (the real `Session` with the server and its event stream faked): a saved turn as beUI's messages (the bubble, the mention's colour, the steered message, the header with CLI, model and time, the table, the rail's preview of the reply alone, the footer with "1 file applied" and the tokens, the memory line, the source); the activity folded with its summary and opened (Edited, the file, the search, the page as a link); the steps read from the lines; the composer sending, the turn at work (orb and shimmer status, a step, the words), steering to `/steer` and Stop; a message held while a request is on its way, then steering; the `+` menu's Slash commands opening beUI's list of the skills and the picked skill coloured; the @ menu and the coloured mention; a pasted file as a card inside the box, sent with the request. `packages/ui/src/agents/reply-markdown.test.tsx` (tables and alignment, Code Block and its states, lists, headings, quotes, marks, safe links, paths and mentions, streaming rules, direction; Streaming Response's `contentStyles` and `rating`). `prompt-input.test.tsx` (steering, header, decoration layer, the slash list opened from outside and skills with `:`, the text field's ref). `AiHelper.test.ts` and `MadeImage.test.tsx` now import from `Thread.tsx`.
- **Seen in the built platform** (`e2e/platform-serve.mjs` with the fake CLIs, a project from scratch through `POST /api/projects/scratch`, a saved turn with a table, code, a quote, steps, to-dos, a command, pages and memory written into its conversation file): English dark (the turn at work with its orb and shimmer, then its steps folded; the `+` menu with the plus turned into a cross), English light (steering: the arrow while text is typed during the run, the steered bubble, then Stop), Arabic light (mirrored: the bubble on the left, the avatar and header on the right, the table, the `+` menu, the review bar; there the activity's summary overflowed its row and an English reply's punctuation sat at the wrong end, both fixed above and in ReplyMarkdown's `dir="auto"`); after those fixes and a new build, Arabic dark (the summary truncated within its row, an English reply, its table and list left to right in the mirrored thread). `npx playwright test`: 19 passed, the spec unchanged.
- **Alternatives:** keeping Rare UI's streaming reply inside beUI's Streaming Response (two components for one reply, and the Rare UI one is what the answer replaces); beUI's flat add menu (no room for the connectors' switches or the permission's choices); a Message per steered message (the rail would list each one as its own message).
- **Decided by:** Luzi (plan approved 2026-12-21); details by Claude, open to review.

## D134. Forge's own settings: the store, the migration, and the AIs, new conversations, runs and sounds

- **What:** Part B, step 1 of 3 of `docs/PLAN-forge-chat-app-settings.md`, with the recommended answers (questions 4 and 6) and Luzi's answer to question 2 (Chat App's sounds on, with a way to mute them). Forge has its own settings, t3code's way: **a global value per setting, and per project an override or nothing** ("Same as all projects").
- **Where they are kept:** in the platform's home (D45), never in a client's repository: `forge` in `platform.json` for the global values, `forge` on each project entry for its overrides (a missing key is "same as all projects"). `server/forge-settings.ts` holds the keys, the defaults, the checks and the merge (`effectiveFor`: defaults, then global, then the project's own; a computer setting written into a project by hand is ignored).
- **The routes:** `GET /api/forge/settings[?project=<id>]` returns `global`, the project's overrides (`project`), what it inherits (`inherited`), what its conversations start with (`effective`), the `defaults`, the programs found on PATH (`found`), the data folders the environment gives (`homes`) and the limits an environment variable fixes (`fixed`). `PUT /api/forge/settings` `{ scope: 'global' | <projectId>, values }` checks every value before writing anything; `null` takes a value back to the default or to all projects'. A key the scope does not have, or a value out of range, is refused with `forge_setting` and the key; a program path that is not absolute, not there or does not answer `--version` with `forge_program`; a data folder that is not an existing directory with `forge_folder`. Models and efforts are checked with `checkedChoice` against the CLI's own lists (D115), permissions against `PERMISSIONS`.
- **The settings, their defaults, scope and how they reach a run:**
  - **AIs** (global): the **program** of Claude Code and of Codex (`claudePath`, `codexPath`; empty: the one on PATH, shown beside the field); `createAi` takes the settings as a live getter, and its `which` uses the program set before PATH, for runs, sign-in, detection, summaries and limits. Their **data folders** (`claudeHome` → `CLAUDE_CONFIG_DIR`, `codexHome` → `CODEX_HOME`; empty: the environment's, or `~/.claude` / `~/.codex`): every CLI started gets them in its environment, and the platform reads models, skills, limits, usage, found connectors and the history import (D127) from them (`harnessEnv` in `app.ts`; `createUsage` and `createFoundConnectors` now read the environment at each look; `codexImagesSince` now follows `CODEX_HOME` too, it read the default folder before). **Sign-in state** per AI (ready or signed out, version, method) with Check again (`GET /api/ai?refresh=1`) and Sign in / Sign in again (the D108 login job, `SignInButton` gained `again`). **Use my own Codex configuration** (`codexUserConfig`, default off): off keeps `--ignore-user-config` (D116); on drops it from runs and summaries (question 6). Changing a program or a data folder makes the platform look for the CLIs again (`ai.forget()`), and the page re-reads the AIs, models, skills and limits.
  - **New conversations** (global and per project): default AI (`cli`, `claude`), per AI the model (`''`: the CLI's default), effort (`''`: automatic), speed (standard), ultracode (off), the permission (`edit`), **web search** (on) and **commands** (on). Commands and web were hard-coded on in the composer (`useWeb = true`, `commands: true`): the composer no longer sends them, and `POST …/turns` takes them from the project's effective settings (a request can still turn one off with `web: false` / `commands: false`); the older `POST /projects/:id/ai` keeps "only when asked", within what the settings allow. The model, effort, speed and ultracode go through the request as before (the composer's picks), so `checkedChoice` still checks them.
  - **Runs** (global): inactivity limit (`idleMinutes`, 15, 5 to 240) and runs at once (`maxRuns`, 3, 1 to 8). Read live: the limit at each run's start, the cap at each queue step, and a higher cap lets waiting runs go at once. `FRESCOKIT_AI_IDLE_MS` and `FRESCOKIT_AI_MAX_RUNS` still win when set (the tests use them); the page says so under the field.
  - **Sounds** (global): Chat App's sounds (`sounds`, **on**, Luzi): Forge's page calls `setSoundsMuted(!sounds)`, and the switch mutes or unmutes at once.
- **The pickers write the project's value** (recommended answer to "picker vs global"): in Forge, the model menu (model, effort, speed, ultracode), the permission and the connectors switched on write the **current project's** overrides, only the keys that changed; Settings shows all projects and each project. The picks show at once (optimistic) and are put back with the server's reason if refused. Connectors per project became a project-only key (`connectors`, a list of names; missing: those switched on for every project, D115).
- **Migration:** on the Forge page's first load, the picks a browser kept (`fk-atelier-choice`, `fk-atelier-permission`, `fk-atelier-connectors-<id>`) go to `POST /api/forge/settings/migrate`: the choices and permission become global values, the connectors each project's, anything the checks refuse is left out. The server does it once (`migratedAt`): the first browser wins, values already set win over the browser's, and a later browser changes nothing. The page then removes those keys and never reads them again. Per-device state (panel widths, open or closed, the last project, the locale and theme) stays in localStorage.
- **The page:** Settings → **Forge** (`ForgeSettings.tsx`, after Updates), with a project picker at its top ("All projects" or one project). All projects: AIs, New conversations, one group per AI (model, effort, speed, ultracode), Runs, Sounds. A project: New conversations and the AI groups only, each row saying "Same as all projects" or "Set for this project" with a Reset, and a line saying the rest is for all projects. Paths and minutes are typed and saved when the field is left or on Enter, with the server's reason under a refused value (kept in the field). Forge's column's top menu gained **Forge settings** (D132 left it out), opening Settings on Forge with the current project picked (`openSettingsAt(section, project)`). Phosphor icons, logical CSS, the Settings dialog's own rows, every text in fr, en and ar.
- **Strings:** `settings_forge`, `forge_*`, `error_forge_setting`, `error_forge_program`, `error_forge_folder`, in fr, en and ar.
- **Tests:** `apps/platform/server/forge-settings.test.ts` (limits from the settings or the environment, data folders into the environment, the merge, null removing). `apps/platform/test/ai.test.ts` "Forge's settings (D134)": the defaults; every check and refusal, nothing written when refused; global and project values in `platform.json`, not in the project folder, and reset; the migration once; web and commands on by default and off per project (`--tools`); a Claude Code found only through its program setting, run with the data folder set (`CLAUDE_CONFIG_DIR`), Codex with `CODEX_HOME` and `--ignore-user-config` until the switch is on, skills from the data folder; one run at a time from the setting (fake CLIs gained `show env` and `show flags`). `ForgeSettings.test.tsx`: all projects' page, a global switch and a refused then saved limit, a project's "Same as all projects", its own value and Reset, opening on a project, the sounds switch muting at once, the migration hook. `Choices.test.tsx`: ultracode saved as the project's value.
- **Left for the next steps** (plan, Part B steps 2 and 3): the working copy's exclusions, setup, dev and check commands; environment variables; notifications; storage; the import entry in the settings. Found connectors still run the `claude` on PATH for `claude mcp list` (not the program set). Detection is per computer: the version line and Sign in again apply to the program set.
- **Alternatives:** settings per browser (today's localStorage: lost on another browser, invisible to the server, which could not apply web and commands); a `forge.json` in the project's repository (t3code's `t3.json`, question 4: later, if a team asks); the picker changing the global value (a pick in one project would change every other project's next conversation); nested per-CLI objects with one override for all four fields (a project could not keep all projects' model with its own effort).
- **Decided by:** Luzi (plan approved 2026-12-21); details by Claude, open to review.

## D135. Forge's settings per project: the working copy, the setup, dev and check commands

- **What:** Part B, step 2 of 3 of `docs/PLAN-forge-chat-app-settings.md`, with the recommended answers (questions 4, 5, 7, 8), approved by Luzi, who asked for "all useful settings for the harness ... especially to have more flexibility when we are using start a project from scratch". Five settings that only a project has (`COMMAND_KEYS` in `server/forge-settings.ts`, on `ProjectEntry.forge` in `platform.json`, never in the project's folder, D45): no global value, none until a project sets one; the "All projects" page says they are set per project. Settings → Forge, for a project: **Working copy** (Leave out, Setup command), **Running the project** (Dev command, Address; for a template project, a line saying it runs by itself), **Checks** (Check command).
- **Leave out of the working copy** (`exclude`, default `[]`): a list of folders, files or globs in `.gitignore` syntax, beyond `SKIP` (`node_modules`, `dist`, `.git`, `uploads`), every `.env` and, in a project from scratch, the heavy folders of D126, which always stay out. Checked: at most 50, each 1 to 200 characters, relative (no leading `/`, `\`, `~` or drive letter), no `..` segment, no `!` (a pattern could otherwise bring a file back) or `#`; `\` becomes `/`, `./` is dropped, duplicates go (`forge_exclude`). Each run writes a gitignore file of its own outside the copy (`worktrees/<run>.ignore` in the platform's home: the person's global excludes, then the list) and passes it to git as `core.excludesFile`, so a worktree's repository is never written to. **Worktree:** the snapshot's `add -A` reads it, and tracked files it names are taken out of the snapshot's index (`ls-files --cached --ignored --exclude-from`, then `rm --cached`). **Copy:** the project's `.gitignore` is now followed in a plain copy too (the D126 `TODO(frescokit)`): git lists what the folder's `.gitignore` files, the person's excludes and the list leave out, through a scratch repository outside the folder (`--git-dir` elsewhere, `--work-tree` the project, `ls-files --others --ignored --exclude-standard --directory`; `SKIP` is listed as ignored so git never walks into `node_modules`), and the copy skips them. **Changes:** `changes()` runs git with the same file, so a file the AI writes where the list points stays out of the review.
- **Setup command** (`setupCommand`, default none; question 5): run by Forge, not the AI, in each **new** working copy (worktree or copy) before the AI starts, only when set, through the project's shell as the terminal runs a line (`server/commands.ts`: PowerShell by its full path with `-EncodedCommand`, `-NonInteractive`, `-ExecutionPolicy Bypass` for that process only, no progress records, the last program's exit code; `$SHELL -c` in its own process group elsewhere), with the network, cwd the copy, within 10 minutes (`FRESCOKIT_SETUP_MS` in tests). The turn shows **Setting up the working copy** with the command while it runs (`setup {"command"}`, a state, never saved as something the AI said), then the command with its output as a Tool Result labelled **Setup by Forge** (`tool {…, "setup": true}`). Stop stops it. On failure or timeout the run stops with `ai_setup_failed` / `ai_setup_timeout` (catalogue messages), the turn is failed with the output, and the copy is **kept** even with no changes, so the terminal can open in it; the next message in that conversation carries on in the same copy and runs the setup again. A successful setup is not run again by a follow-up in the same copy, and a copy made before a setup command was set is never set up later (its baseline would hide the AI's earlier work).
- **How setup output stays out of the changes** (tested): right after a successful setup, `git status --porcelain -z --untracked-files=normal` in the copy (with the run's excludes). Each untracked entry (folders whole: `node_modules/`, `.venv/`, a new `package-lock.json`) is appended to the run's excludes file as an anchored, escaped pattern; each tracked file the setup changed or removed (a rewritten lockfile) is noted with its content hash, and `changes()` leaves it out while its content is still the setup's. Picked over adding setup's output to the index (a huge index, and Apply's base would become the setup's version) and over a second snapshot commit. Known limit: a file the setup created and the AI then edits stays out; a tracked file both changed shows the AI's change against the original.
- **Dev command and address** (`devCommand`, `devUrl`, default none; for projects from scratch): the address must be `http(s)://localhost|127.0.0.1|[::1]:<port>[/path]`, no credentials (`forge_dev_url`); commands are one line up to 1000 characters (`forge_command`). **The template's run routes were generalised** rather than a parallel route added: `GET/POST /projects/:id/run` and `/run/stop` answer for a template project as before (D109), for a project from scratch with both values set they run `runner.startDev`, and without them still 409 `template_only`. `startDev` (`runner.ts`) shares the run's status, log, Stop and `closeAll`: it runs the command in the project's folder (what is applied, not a copy) through `commands.ts`, waits up to 3 minutes for anything to answer at the address, and fails with `dev_exited` or `dev_no_answer` (catalogue codes, shown as a toast); something already answering there counts as running. The status carries `dev: true`, the address as `url`, no administrator. Why generalise: Forge's browser panel already polls, starts, stops and opens the template's run through those routes (`ensureRun`, the Servers menu, the empty state), so a project from scratch gets the same Run the project / Stop with a few conditions instead of a second code path. In the browser panel: the Servers menu (Dev server, Open the project, Stop the project), the empty state ("Run the project to start its dev server and open it here", the command and address under it), and once it answers the address (its path too) opens through the preview proxy. The AI's `browser_open` with the dev server's port starts it first, as `"backoffice"` starts a template's run. `BROWSER_RULE_SCRATCH` now says the person can start the dev server from Forge's browser once its dev command is set, and with one set the AI is told the command, the address and that opening it starts it (`devRule`).
- **Check command** (`checkCommand`, default none): the AI is told before the request (`checksRule`): "The project's checks: `<command>`", to run them before it finishes when commands are allowed, or that the person runs them from the review when they are not. In the review (`AiHelper.tsx`, `Checks.tsx`), under the header, **Run checks** runs it in the conversation's working copy as a job (`POST /projects/:id/conversations/:cid/checks`, stopped with `DELETE`, one at a time per conversation `check_running`, never while the AI works there `ai_busy`, `check_none` without a command, `ai_run_unknown` without a copy), within 10 minutes (`FRESCOKIT_CHECK_MS`), its output streaming in, then Passed / Failed (exit N) / Stopped after 10 minutes / Stopped with the last lines, and Run again. A new message, Apply, Discard and deleting the conversation stop checks at work. When they failed, the project has no setup command and the copy looks like it lacks its dependencies (`lacksDependencies`: a `package.json` with dependencies and no `node_modules`, a Python project without its environment, or the output naming a missing module or program), the review says so and points to the setup command.
- **Found while checking in the browser:** PowerShell writes its progress ("Preparing modules for first use") to a redirected stderr as CLIXML; the commands now set `$ProgressPreference` and the output reader drops CLIXML records, and reads stdout and stderr each in their own lines (they had shared one buffer in the first draft).
- **Strings:** `forge_per_project_note`, `forge_wc`, `forge_exclude*`, `forge_setup*`, `forge_running*`, `forge_dev*`, `forge_checks`, `forge_check*`, `error_forge_exclude`, `error_forge_command`, `error_forge_dev_url`, `ai_st_setup`, `ai_tool_setup`, `error_ai_setup_failed`, `error_ai_setup_timeout`, `ai_checks*`, `error_check_none`, `error_check_running`, `br_dev_server`, `br_open_dev`, `br_empty_dev_lead`, `error_dev_exited`, `error_dev_no_answer`, in fr, en and ar. Icons: Phosphor `Plus`, `X`, `ListChecks`, `Play`, `Stop`, `CheckCircle`, `WarningCircle`. Logical CSS; commands, patterns and addresses left to right inside the Arabic page.
- **Tests:** `apps/platform/test/ai.test.ts` "the working copy, setup, dev and check commands (D135)", with the fake Claude Code (gained `show files`, `write into`, `show rules`) and real git, PowerShell and node in temp folders: every refusal, nothing written, global scope refused, normalisation; a plain copy without what `.gitignore` and the list name, the AI's file in a listed folder out of the changes; the same in a git worktree, tracked files the list names included, the person's `status` clean and the worktree removed; the setup run once per new copy before the AI, its folder and rewritten tracked file out of the changes, not run by a follow-up, saved as Forge's command; a failing setup (`node -e "…process.exit(3)"`, quotes through PowerShell) stopping the run with its output, the copy kept, the next message setting it up again in the same copy; the rules naming the checks and the dev server; the checks passing only in the copy, failing with the exit code and lines, `missing`, `check_running`, stopped; a scratch project's dev server (a node script) run until it answers, stopped and down, and a command that exits reported `dev_exited`. `server/forge-settings.test.ts` (the merge, `devOf`), `server/commands.test.ts` (lines and CLIXML). UI: `ForgeSettings.test.tsx` (the note on all projects, adding and removing patterns, setup and check commands saved on leave and emptied to none, dev rows for a scratch project with a refused address kept in its field, the template's line), `Checks.test.tsx` (pass with last lines, failure with exit code and the dependencies hint, stop), `Browser.test.tsx` (a scratch project with a dev command: Servers, Run the project, its address opened).
- **Checked in the built platform** (`e2e/platform-serve.mjs`, fake CLIs, a scratch folder whose `package.json` has `dev` and `test` scripts): in Arabic, Settings → Forge for the project showed the three groups right to left; a pattern added as a chip; a non-local address refused with the message; the values saved. A request showed "Setting up the working copy" with `npm install --no-audit --no-fund` (real npm through PowerShell), then Setup by Forge · Done with npm's output; the new `package-lock.json` and the `.gitignore`d `coverage/` were out of the changes (one file, the AI's). The review's Run checks ran `npm test` in the copy: Passed with its last lines (the CLIXML noise seen at first is what led to the fix above; checked again in English after the rebuild: clean). Run the project in the browser panel started `npm run dev` and showed its page; Stop the project freed the port.
- **Not done here / left:** step 3 of Part B (environment variables, notifications, storage, the import entry). Setup and check time limits are fixed at 10 minutes (no setting). The dev server runs with the platform's environment and its log is not shown in Forge (only failures, as a toast). Commands with `\r`/`\n` are refused rather than run as a script.
- **Alternatives:** a parallel `/dev` route for scratch projects (a second start/stop/poll path in the browser panel); recording the copy's whole untracked state after setup and diffing file by file (hashing `node_modules`); writing the list into `.git/info/exclude` (shared with the person's repository in a worktree); `minimatch` for the copy's patterns (a second syntax beside git's); the AI running the setup itself (it would need commands on, and its changes would mix with the setup's).
- **Decided by:** Luzi (plan approved 2026-12-21); details by Claude, open to review.

## D136. Forge's settings: environment for the AI, allowed commands, notifications, storage, history

- **What:** Part B, step 3 of 3 (the last) of `docs/PLAN-forge-chat-app-settings.md`, with the recommended answers to questions 7, 8 and 9, approved by Luzi, who asked for "all useful settings for the harness", inspired by t3code, "especially to have more flexibility when we are using start a project from scratch". Settings → Forge gains, for a project, **Environment** (Variables for the AI, Commands Claude Code may run) and **History**; for all projects, **Environment** (Pass the platform's whole environment to the AIs), **Notifications**, **Storage** and a History line saying the import is per project.
- **The AI programs' environment** (`server/forge-env.ts`, question 7): until now Claude Code and Codex got the platform's whole environment (its own secrets, a database address, the host's API keys…). Now `start()` in `server/ai.ts` gives them only `PASSED`: `PATH`, `PATHEXT`, `SystemRoot`, `SystemDrive`, `windir`, `COMSPEC`, `ProgramData`, `ProgramFiles`, `ProgramFiles(x86)`, `ProgramW6432`, `CommonProgramFiles`, `CommonProgramFiles(x86)`, `CommonProgramW6432`, `ALLUSERSPROFILE`, `PUBLIC`, `OS`, `PROCESSOR_ARCHITECTURE`, `NUMBER_OF_PROCESSORS`, `TEMP`, `TMP`, `TMPDIR`, `HOME`, `USERPROFILE`, `APPDATA`, `LOCALAPPDATA`, `HOMEDRIVE`, `HOMEPATH`, `USERNAME`, `USERDOMAIN`, `COMPUTERNAME`, `USER`, `LOGNAME`, `SHELL`, `XDG_CONFIG_HOME`, `XDG_DATA_HOME`, `XDG_CACHE_HOME`, `XDG_STATE_HOME`, `XDG_RUNTIME_DIR`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `CLAUDE_CODE_GIT_BASH_PATH`, `LANG`, `LANGUAGE`, `TERM`, `COLORTERM`, `TZ`, the proxies (`HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY`, `ALL_PROXY` and their lowercase forms), `NODE_EXTRA_CA_CERTS`, `NODE_USE_SYSTEM_CA`, `SSL_CERT_FILE`, `SSL_CERT_DIR`, and the `LC_*` and `FAKE_AI_*` families (the latter: the test CLIs' switches, D69). Names compare without case on Windows. Then the project's variables, then what Forge itself gives (connectors' secrets for Codex, the browser bridge's address). Every CLI start goes through it (runs, `--version`, sign-in status, login, Compact, the history summary, the limits probe). The global switch **Pass the platform's whole environment to the AIs** (`wholeEnv`, off) brings the old behaviour back. The setup, check and dev commands run the project's own code and keep the platform's environment (with the project's variables for setup and check).
- **Checked with the real CLIs** (2026-12-21, Claude Code 2.1.353 and codex-cli 0.179.0, a throwaway temp folder, the reduced environment built by `aiEnvironment` from a shell that had `ANTHROPIC_BASE_URL` and many other variables set): `claude -p --model haiku` with "say ok" answered "OK", exit 0, signed in with the subscription; `codex exec --ignore-user-config -c model_reasoning_effort=low --sandbox read-only` with "say ok" answered "ok", exit 0. Neither needed a variable beyond the list (`USERDOMAIN`, `COMPUTERNAME`, `PROCESSOR_ARCHITECTURE`, `NUMBER_OF_PROCESSORS`, `OS` and the program folders were included up front, as Windows programs and Node read them).
- **Variables for the AI** (per project): name/value pairs kept in `forge-env.json` beside `platform.json` (written through a temporary file, mode 0600 where the system has it; on Windows the home folder's own permissions), by project id, removed with the project. Given only in the AI program's environment and to the project's setup and check commands, never in the prompt, the working copy or the conversation files (tested: the fake CLI scans its prompt and folder). `PUT /api/forge/env/:id` with `{ values: { NAME: "value" | null } }`; every answer, and `GET /api/forge/settings?project=`, gives the names only (`vars`); the page shows each as "set", with Replace (a new value, typed hidden) and ×. Names: `^[A-Z_][A-Z0-9_]{0,63}$` (`forge_env_name`), not one of `PASSED`, `PWD`, `NODE_OPTIONS`, `NODE_PATH`, `FORCE_COLOR`, the Anthropic and OpenAI key and address variables, nor starting with `FK_`, `FRESCOKIT_`, `GIT_`, `LC_`, `CLAUDE_`, `CODEX_`, `XDG_`, `NPM_CONFIG_` (`forge_env_reserved`); values one line, 4000 characters (`forge_env_value`); 50 per project (`forge_env_many`); nothing written when one is refused.
- **Commands Claude Code may run** (`allowedCommands`, per project only, question 8): a list of command prefixes; when commands are allowed and the list is not empty, Claude Code's `--allowedTools` carries `Bash(<prefix>:*)` for each instead of `Bash` (`--tools` still defines `Bash`). Checked: words of letters, digits and `. _ - / = @ +` separated by single spaces, 200 characters, 30 at most (`forge_allowed`), so nothing a shell or Claude Code's own syntax reads passes. **Verified with the real Claude Code** in `-p` stream-json mode with Forge's `--tools` list, `--permission-mode acceptEdits` and `--allowedTools "Read,…,Bash(git status:*),Bash(npm run lint:*)"`: `git status` ran; `node -e …` and `curl …` were refused ("This command requires approval", listed in `permission_denials`). Claude Code still runs commands it judges read-only (`echo`) by itself, and with Full access (`bypassPermissions`) runs any command: the page says the latter. With Forge's browser connector, a refused command goes to the person through the approval card (D116). Codex `exec` has no such list: its commands stay on or off, as the page says.
- **Notifications** (`notifications`, global, off; question 9): when on, a system notification when a run ends (done, or with changes to review; the open conversation included) or when the AI asks something (ask_person, approve), only while Forge's window is hidden or not focused (`notify.ts`). In a browser, the Notification API: turning the switch on asks for the permission first and stays off when it is refused (the page says how to allow it); a click brings the window forward on that conversation. In the desktop app, the official **tauri-plugin-notification 2** (Rust crate) and **@tauri-apps/plugin-notification 2.8.1** (npm), both **MIT OR Apache-2.0**, added to `Cargo.toml`, `lib.rs` and the `notification:default` permission in both capabilities (the static one and the one granted to the platform's port at run time); Tauri's desktop notifications cannot report a click on Windows, so there they only tell.
- **Storage** (`server/storage.ts`, global): `GET /api/forge/storage` lists the working copies Forge keeps (worktree or plain copy, size, project, the conversations holding each, at work, with changes), the folders a stopped platform left in `worktrees/`, Apply's undo data (D129) and the images and files kept for conversations (D116), each with what no conversation uses, the total and what Clean up would free. Sizes are counted with an asynchronous walk (`fs.promises`, links not followed). `POST /api/forge/storage/clean` removes only what no conversation references: a copy no conversation holds, not at work, without changes (computed as the copy is now); folders and ignore files in `worktrees/` no run owns (checked again just before each removal); undo data no conversation's last Apply names (older than a minute); kept files no turn shows (older than a day, so a file attached to a message being written stays); then `git worktree prune` in each project with a `.git`. Never a copy with changes waiting for review. The page writes sizes with `Intl.NumberFormat` units in the reader's language.
- **History:** the project's page has "Bring in earlier Claude Code and Codex conversations" opening the D127 import dialog for that project; all projects' page says it is per project.
- **Strings:** `forge_env*`, `forge_whole_env*`, `forge_allowed*`, `forge_notify*`, `forge_storage*`, `forge_history*`, `error_forge_env_name`, `error_forge_env_reserved`, `error_forge_env_value`, `error_forge_env_many`, `error_forge_allowed`, and `forge_per_project_note` updated, in fr, en and ar. Icons: Phosphor `ArrowsClockwise`, `Broom`, `ClockCounterClockwise`, `Plus`, `X`. Logical CSS; names, commands and sizes left to right inside the Arabic page. The list rows of D135 became one `ListRow`.
- **Tests:** `apps/platform/test/ai.test.ts` "the AI's environment, its allowed commands and Forge's storage (D136)" (fake CLIs gained `show vars`, and Claude's `scan for`): refused names and values, the file and its mode, names only in the answers; the reduced environment for both CLIs (a platform-only variable absent, `LANG` and the project's variable present) and the whole one with the switch; the value in neither the prompt, the copy nor the conversation; the variables reaching the setup and check commands; the allowed commands checked, reaching `--allowedTools` as `Bash(…:*)`, none with commands off, `Bash` again when emptied; the storage report and a clean-up that keeps the conversation's copy and a copy with changes, removes an unreferenced copy without changes, a leftover folder, stale undo data and an old unreferenced file, keeps a new one, and prunes the worktree. `server/forge-env.test.ts`. UI: `ForgeExtras.test.tsx` (a variable saved then shown by name only with Replace and ×, a refused name with its reason, the allowed commands saved, the import dialog from a project and the per-project line, the notifications permission refused then granted, the storage list and Clean up).
- **Not done here / left:** plain copies of a folder without git live in the system's temp folder (`frescokit-ai-*`); one left by a platform that stopped is not found by Storage (it could be another running platform's). The setup, check and dev commands keep the platform's whole environment. Variables are per project only (no global list). Tauri notification clicks on Windows.
- **Alternatives:** the variables in `platform.json` (one file for settings and secrets, never sent whole to the page, but readable by anything reading the settings); an allow-list of prefixes the person edits for the environment (a setting few would understand); Codex's `shell_environment_policy` to limit its commands' environment (it would not limit the CLI's own); a size cache refreshed in the background (stale numbers; the walk is fast enough for what Forge keeps).
- **Decided by:** Luzi (plan approved 2026-12-21); details by Claude, open to review.

## D137. The AI section is called Sinopis

- **What:** the name a person reads for the AI section, Forge since D116, becomes **Sinopis** in French and English and **سينوبيس** in Arabic: the page, the sidebar, Settings, notifications, errors, the setup command's label, the changelog of the version not released yet, and the documents that describe the present (`BRIEF.md`, `ARCHITECTURE.md`, `ROADMAP.md`, `HANDOVER.md`). What the AIs are told says Sinopis too, since they repeat it to the person.
- **Why:** Luzi asked for a rarer, old Latin name. Sinopis is the red earth of Pliny and Vitruvius that fresco painters drew their first sketch with, which is what this section does for a project.
- **Kept as they are:** routes (`/atelier`, `/api/forge/settings`), file and component names, message keys, stored keys (`forge` in `platform.json`, `fk-atelier-*`), the `atelier-browser` MCP server, and every earlier entry of this file, written with the name of its day (Atelier, then Forge).
- **Arabic:** the name is written by its sound, as other product names would be, in one form everywhere; before, Arabic mixed "Forge", "الورشة" and "المرسم". "المُغرة" (red ochre) is the word for the pigment, but it reads as a common noun. To be reviewed by a native reader.
- **Alternatives:** renaming the code and the stored keys as well (a migration and a large diff for nothing a person sees).
- **Decided by:** Luzi (plan approved 2026-12-21); details by Claude, open to review.

## D138. Work waiting for review survives a restart

- **What:** a restart, an update or a crash of the platform no longer loses what the AI did. Changes waiting for review are there again, to apply, discard or build on. A run that was at work comes back as stopped with what it had done kept, as Stop leaves it (D129).
- **Why:** runs lived in memory only, and `sweep()` in `server/ai.ts` deleted every worktree at each start (D130), so the conversation then marked its pending turns as discarded.
- **How:**
  - **A record per run**, `~/.frescokit/runs/<run>.json`, written whole then renamed: the project, the copy, its excludes file, what the setup command touched, whether it is at work, by which process, its CLI's process and its temporary files. The changes are not stored: they are read again from the copy. A run is looked up in memory first, then on disk (`runOf`).
  - **The conversation refers to its copy from the moment the run starts**, not when it ends, and what the AI says is saved every two seconds or so, so a crash keeps both.
  - **At start** (`recover` in `server/app.ts`): the copies conversations refer to are kept and the rest cleared, leftovers without a record included. If one conversation file cannot be read, nothing is cleared at all, since it may refer to any copy. Turns left "working" are settled as stopped; one that changed nothing leaves nothing to review.
  - **A CLI left running** by a platform that died is stopped, only once its command line shows it is that one (a process number can be reused), and the connectors' configuration file it was given, which holds secrets, is removed. When the platform closes normally it stops its CLIs itself.
- **Plain copies move into the platform's home** (`~/.frescokit/worktrees/`), beside the worktrees; until now a folder without git was copied to the system's temporary folder, which Windows may empty while changes wait. Settings → Storage counts them there, which closes the point D136 left open.
- **One folder per conversation:** a copy's folder is named after its conversation, so each new copy of a conversation is in the same place. D141 needs it. If the old folder cannot be removed whole (a terminal open in it), the next copy takes a name beside it.
- **Two platforms on one computer:** each looks only in its own home folder. Two on the _same_ home folder (the desktop app beside `npm run platform`) see each other's runs: one at work touches its record every 20 seconds, and the other leaves it alone.
- **Also fixed:** Apply, Undo and Discard answer "busy" while the AI works in the copy; deleting a conversation at work stops its run and clears its copy, which was left behind before.
- **Tests:** `apps/platform/test/restart.test.ts` runs the platform in its own process, kills it and starts another on the same home, for a template project, one from scratch in git and one without git. On the code before this change, the kept changes come back as discarded.
- **Not covered:** messages queued behind a run (Codex's steering, a hand-over not started yet) are not run after a crash; the ones the person sent are still shown under the request. Copies the earlier versions left in the temporary folder are not taken in.
- **Alternatives:** storing the diffs (Apply needs the copy itself to merge, and a follow-up needs it to work in); keeping every copy for ever (disk space).
- **Decided by:** Luzi (plan approved 2026-12-21); details by Claude, open to review.

## D139. An AI's question belongs to its conversation and waits for the person

- **What:** a question (`ask_person`) or a permission request shows in the conversation whose AI asked it, and nowhere else. It waits on the platform until it is answered, its run ends or is stopped, or thirty minutes pass. A page that opens, reloads or reconnects is given what is waiting. The conversation is marked in the sidebar ("Needs your answer"), before the running and to-review marks, and a message with a way to it shows when it is not the open one.
- **Why:** `server/bridge.ts` knew only the project, so with two runs a question appeared in whichever conversation was open. The page alone remembered it, so a reload lost it. With no page open it failed at once, which Claude Code read as a refusal.
- **How:** the `atelier-browser` server is given the conversation (`FK_CONVERSATION`) and sends it with each call. `follow` starts with `{ type: 'asks' }`, everything waiting, and `{ type: 'settled' }` takes a question away on every page. The list of conversations gains `asking`. The browser's own commands still need an open page and still fail at once without one.
- **Three limits that ended a question early, also lifted:**
  - The silence that stops a run (15 minutes, D129) does not count while its AI waits for the person.
  - The server's `fetch` gives up after five minutes without an answer's first byte: the platform now starts its answer at once and sends a space every 20 seconds, which JSON allows.
  - Codex ends a tool call after about a minute: `tool_timeout_sec` is set for this server, a little over the thirty minutes.
- **An answer that could not be sent** leaves its card there to try again; one that came too late says the question no longer waits. Before, both vanished without a word.
- **A conversation at work, opened again** (a reload, or coming back from another one), follows its job: its words as they come, Stop and steering, not only its state every two seconds.
- **In the UI layer:** beUI's AI Sidebar (`packages/ui/src/agents/ai-sidebar/resource-row.tsx`) hid every row icon from screen readers; an app's own icon is now read out, so the marks (needs an answer, running, to review) are.
- **Tests:** `apps/platform/test/questions.test.ts` (the fake Claude Code asks through the real MCP server: two at once, no page open for longer than the silence limit, a page reloaded, a stop, the time limit) and `src/workspace/Questions.test.tsx` (the page).
- **Limits:** a question does not survive the platform's own restart: its run is stopped (D138), and the AI asks again when the conversation goes on. What is half typed in a question's own box is lost by leaving the conversation.
- **Alternatives:** keeping questions in the conversation's file (the AI that asked is gone after a restart, so no one would read the answer).
- **Decided by:** Luzi (plan approved 2026-12-21); details by Claude, open to review.

## D140. Nothing typed is lost: a draft per conversation, and files sent while the AI works

- **What:** each conversation keeps what is written and attached in its box and not sent yet, text and files together, when the person opens another conversation, reloads or restarts. A project's new conversation has its own draft. Files attached while the AI works go with the message that steers it.
- **Why:** the text lived in the open conversation's component and vanished with it; the attachments belonged to the page, so they followed the person into whichever conversation came next; and a message sent while the AI worked left its attachments behind without a word.
- **How:**
  - `src/workspace/drafts.ts`: one entry per conversation in the browser's storage (`fk-draft:<project>:<conversation or new>`). The files are already uploaded when they are attached; the draft holds their ids. An upload that ends after the person left goes to the conversation it was started in.
  - Steering (`POST …/steer`) takes `files`, `attachments` and `note`, like a request. Claude Code gets them at once, put beside its copy; Codex, which cannot be steered (D116), gets them with the message as its next turn, and the person is told it waits, as before.
  - The files stay with the message in the conversation (`steered` entries become `{ text, attached }` when they have some), and Storage counts them as used.
- **Also fixed on the way:**
  - A request that fails to leave comes back above what was typed since, instead of over it.
  - Messages waiting for Codex ran in the reverse of the order they were sent, and counted towards the five turns of a hand-over; now they run in order and always. If the step they waited for fails or is stopped, they come back to the box with their files, and the person is told.
  - Two attached files of the same name (every pasted image is `image.png`) no longer replace each other.
  - An attached file the platform no longer has is refused with a message (`upload_missing`) instead of being left out.
  - The text an AI is given about earlier turns includes what the person added while they were at work.
- **Limits:** drafts are this browser's (the desktop app's), not shared between computers. Clean up now in Settings → Storage may remove a file attached more than a day ago and never sent; sending then says so.
- **Tests:** `src/workspace/Drafts.test.tsx`, and "takes the files attached with a message sent meanwhile" in `test/ai.test.ts`.
- **Alternatives:** drafts on the platform (a request at each key for something only this window needs).
- **Decided by:** Luzi (plan approved 2026-12-21); details by Claude, open to review.

## D141. Each AI resumes its own session, so a follow-up sends only what is new

- **What:** a follow-up carries on the session Claude Code or Codex already has of the conversation, as their own apps do, and sends only what that AI has not seen: normally the person's words alone. Before, every follow-up started a new session with the rules and the whole conversation as text (D105).
- **Measured** with the real CLIs, the same three small requests on one 45-function file (Claude Code 2.1.353 with Haiku, codex-cli 0.179.0 with gpt-6-luna at low effort; single runs, so the figures vary by a few percent):

| Turn | Claude, tokens newly written: before | after  | Claude Code itself, resumed | Codex, input not cached: before | after | Codex itself, resumed |
| ---- | ------------------------------------ | ------ | --------------------------- | ------------------------------- | ----- | --------------------- |
| 1    | 20,580                               | 20,917 | 20,078                      | 7,831                           | 6,339 | 8,660                 |
| 2    | 8,644                                | 775    | 806                         | 8,874                           | 1,392 | 462                   |
| 3    | 4,712                                | 621    | 614                         | 9,480                           | 150   | 200                   |

In Codex's "after" run, its first answer said it had made the change without making it, and it made both in the second turn, hence that turn's figure. The first turn's message is about 50 tokens longer than before (the rule about `core/`, below).

- **What a follow-up says besides the request**, only when there is something to say:
  - the turns the other AI took since, as text, once;
  - what became of its own earlier work: applied (and what was left out), discarded, applied then undone, stopped or failed with its work kept or gone. It must never believe in code that is no longer there;
  - that the folder is a fresh copy of the project, after Apply or Discard;
  - changes to the person's instructions, the memory or the rules (commands allowed or not, the project's checks).
- **How:** the conversation keeps, per AI, its session's id, folder and last copy, a hash of the rules, instructions and memory notes it was given, what it was told of each turn, and what it had used (`sessions` in the conversation's file, never sent to the page). `newsFor` in `conversations.ts` and `memory.ts` write the differences; `run()` in `ai.ts` puts the message together.
- **When a new session starts, with the conversation as text as before:** the AI's first turn in the conversation (a hand-over to the other one, an imported conversation), after Compact (from its summary), after a failed turn, and when the CLI cannot find or open the session, in which case the same request is sent again at once and the person sees nothing of it. After a failed turn it goes on in its session since D205.
- **When a CLI sums its own session up** because it grew too long, the rules, instructions and memory go again with the next message.
- **One folder per conversation** (D138): Claude Code finds a session by its folder, and its prompt holds the folder's path, so each new copy is made in the same place; from another one, it starts a new session. Codex resumes from any folder.
- **Codex's trap:** `codex exec resume` works in the session's _first_ folder, read only, unless `-C` and `--sandbox` come before `resume`. They always do, a test checks it, and the fake Codex behaves like the real one here. Checked against the real one with a stub in place of the service: the folder, the sandbox, the model, the effort and an attached image all follow each turn.
- **Usage per turn:** on resume, Claude Code's cost and models and Codex's tokens cover the whole session, so a turn's are the difference. Codex's context meter showed the sum of a turn's calls; it now reads the last call's from Codex's own session file, and shows nothing when that is missing.
- **Tools and permissions:** each turn is given exactly the tools, model and permission picked for it, even when that loses the CLI's cache (a skill, Ultracode, a connector switched on, another model). Keeping a tool defined to save tokens would let the AI use something the person did not allow for that message.
- **Compact and the import's summary** load as little as each CLI can: for Claude Code no tools, no connectors, none of the person's settings, Haiku, a one-line system prompt and no saved session; for Codex low effort.
- **`core/`:** a project's `CLAUDE.md` says never to edit it while Sinopis allows it (D116). The AI is now told which one wins, and that the project's core check will refuse the change until an upgrade. The template's `CLAUDE.md` itself, in `packages/cli`, is unchanged.
- **Left as it is:** Claude Code's own memory stays on. Sessions of deleted conversations stay in the CLIs' own folders, as any other session of theirs.
- **A consequence:** Codex's runs are no longer ephemeral, so they appear in Codex's own history and are counted in the Usage window, as Claude Code's already were.
- **Tests:** `apps/platform/test/sessions.test.ts`, with fake CLIs that keep every message: it fails if a follow-up sends the rules or an earlier turn again.
- **Alternatives:** the rules in Claude Code's system prompt (`--append-system-prompt-file`; the same tokens, but it keeps the first one on resume, so a changed rule would be ignored); one long-running process per conversation (a few hundred megabytes each, lost at every restart).
- **Decided by:** Luzi (plan approved 2026-12-21); details by Claude, open to review.

## D142. The back office's sessions, addresses and sign-in limits after the security audit

- **Decision (narrows D28):** the session cookie is accepted from the API's own address only, for reads and writes (`Sec-Fetch-Site`, else `Origin`). CORS covers the public API, `/api/custom`, the health check and the files, without credentials. A back office on another address needs a proxy on its own address; bearer tokens stay for scripts and servers.
- **Sessions** have a row in the database (migration 4): signing out ends one, a password change the person's others, a reset or a deleted account all of them, and "Sign out everywhere" on request. Everyone signs in once more after the upgrade. The length is unchanged (7 days).
- **Addresses:** http, https, mailto, tel, paths of the site and `#`. Others are refused when saved, with the field named. Ones already stored stay visible in the back office, are never published, and are listed once in the log at the upgrade. One a Java hook returns is stored but never published.
- **Limits:** an attempt is counted in one statement before comparing, and given back when right. 30 failed sign-ins per address and 15 minutes; people who signed in from that address in the last 30 days are not stopped by it.
- **Passwords:** 12 characters, not common, nor the person's name or e-mail; those in use keep working.
- **Proxies:** forwarded headers are never trusted by default; one warning when they arrive undeclared.
- **Why:** the audit showed that a script on the public site could act as the signed-in administrator, that `javascript:` links were published, that parallel requests passed the limits, and that sessions outlived sign-out and resets.
- **Alternatives:** a CSRF token (doesn't stop cross-origin reads); a session version on the account (can't end one session only); emptying unsafe addresses on save; migrating stored values; a hard block per address (one person could lock out an office); trusting forwarded headers automatically.
- **Decided by:** Luzi asked for the back office to be "perfect and secure" (2026-12-21); details by Claude, open to review.

## D143. Drafts and Publish everywhere in the back office

- **What:** saving keeps a draft; the public site changes on Publish only. A row's own columns are what is online; a `draft` column holds unpublished work (migration 5). A page's texts, SEO and added blocks, in every language, are one draft, published together.
- **No publish permission:** whoever may edit something may publish it. Nobody asked for an approval step, and custom roles would have lost a right. Add one when two clients need it.
- **Not drafted:** the order of a collection still changes the site at once, and the screen says so.
- **Why:** public reads and clients' own queries keep working unchanged.
- **Alternatives:** a drafts table; a status per block set; a `publish` permission.
- **Decided by:** Luzi (drafts everywhere, 2026-12-21); details by Claude, open to review.

## D144. Hooks and drafts

- **What:** `before…Save` runs when a draft is saved (`published: false`) and again on Publish (`published: true`). `after…Save` tells of what the site shows, so it never runs for a draft of something online. `…beforePublish` still runs only when something that was off the site goes online.
- **Why:** nothing goes online unchecked, and an existing after hook still means "this is what the site shows".
- **Alternatives:** after hooks on every save (leaks drafts to other systems); new hook names (existing checks would be bypassed).
- **Decided by:** Claude, open to review.

## D145. Two people editing: a warning, not a lock

- **What:** an editor sends back a fingerprint of what it was given, in its language; a version counter settles simultaneous saves. The second person is told who saved, when and what changed, and takes that version, keeps theirs or cancels.
- **Alternatives:** locks (left behind by closed tabs); a page-wide counter (stops translators for nothing).
- **Decided by:** Claude, open to review.

## D146. A preview that tells the truth

- **What:** one token per edit, `fk-locale`, `fk:scroll`, and a site's support detected by the API seeing the token used (docs/preview-protocol.md). When the site did not ask for the draft, the back office says so.
- **Alternatives:** a handshake message, which would flag sites that already support drafts.
- **Decided by:** Claude, open to review.

## D147. The bin

- **What:** the 100 latest deletions per collection. A restored item keeps its ID, its history and, when it is free, its address; it comes back off the site.
- **Decided by:** Claude, open to review.

## D148. A Commit button after Apply

- **What:** step 6 of `docs/PLAN-sinopis-back-office.md` begins here. The card shown after Apply gains **Commit**: the branch, the files, a message to edit, what is left out and why. It commits what that Apply wrote and nothing else, runs the project's hooks, and never pushes.
- **Why:** Luzi's answer 5: "a Commit button with a suggested message that can be edited. Only the applied files. Never a push."
- **How** (`server/commit.ts`):
  - Apply keeps, beside what it replaced (D129), what it wrote. The commit is prepared in an index of its own (`GIT_INDEX_FILE`): the last commit plus the difference between the two, merged line by line as Apply merges. So changes the person made in the same file, before or since, are not committed, and what they had staged is still staged afterwards.
  - Left out, by name and with the reason: a file whose changes cannot be told apart from the person's, one deleted or renamed since, one git ignores.
  - Two Applies in a row without a commit: a file both wrote is committed with both changes.
  - The modules index Sinopis writes when a module is applied goes with it, since the project does not build without it.
  - Refused, saying what to do: no repository, no name and e-mail for git, no branch (detached HEAD), a merge, rebase or cherry-pick under way, another git program at work. A hook that refuses: its output is shown, the message typed stays, nothing changed. `--no-verify` is never used.
  - Git is asked about all the files together, and never while the server waits: a first version asked file by file and held everything up for 8 s with two files on a busy Windows computer.
  - The message is the request's first line, or the conversation's title and a line per request. No AI is asked.
- **Undo after a commit** says first that the files go back and the commit stays in the history: going back is a new change, theirs to commit. History is never rewritten.
- **Alternatives:** `git commit --only -- <files>` (commits the person's own changes in those files, and unstages theirs); committing on a detached HEAD with a warning (easily lost).
- **Decided by:** Luzi (plan approved 2026-12-21); details by Claude, open to review.

## D149. The reply shows as it is written

- **What:** Claude Code's words appear in the reply as it writes them. The reply component of D133 is unchanged.
- **How:** `--include-partial-messages` makes the CLI print its text piece by piece; it changes what it prints, not what it is sent, so it costs no token. The pieces are gathered for 60 ms and sent to the page as a `live` event of the job, with the place they go. They are never kept: when the text is whole, the ordinary line arrives marked `said`, and the page swaps one for the other in the same update, so nothing blinks or shows twice. A page that opens midway gets the words so far. A helper agent's words are left out.
- **After Stop**, the sentence that was being written is kept in the turn.
- **Codex:** checked with the real codex-cli 0.179.0: `codex exec --json` prints a message once, whole. Its app server streams, but is out of this step's scope.
- **Alternatives:** the pieces as ordinary lines (saved with the conversation, and thousands of events to replay).
- **Decided by:** Luzi (plan approved 2026-12-21); details by Claude, open to review.

## D150. Notes on the lines of a proposal

- **What:** in the review, a line or a range is picked (click, Shift+click, or arrows, Shift+arrows and Enter) and a note written under it. The notes gather, with an optional word on the whole, and go as one follow-up on the same copy.
- **Kept with the draft** (D140), so leaving the review or reloading loses none. They leave the draft only once the request is accepted. A note whose lines changed since says so, and still goes with the code it was written on.
- **What the AI gets:** the file, the lines and the note, which the person sees in the bubble, and the quoted code (at most 40 lines a note), sent as the request's hidden note. The code stays out of the bubble because an `@codex` or `@claude` inside it would call that AI. Nothing is sent on later turns.
- **Keyboard:** one line at a time holds the focus, so a long diff is one stop for Tab.
- **packages/ui:** File Diff gained two optional props, `lineProps` and `afterLine`; nothing changes where they are not used.
- **Decided by:** Luzi (plan approved 2026-12-21); details by Claude, open to review.

## D151. The AI's version, run before Apply

- **What:** "Try this version", in the review and under the conversation, runs what the working copy holds on its own port and shows it in Sinopis's browser, with a strip that says what it runs on, how to sign in, Update and Stop. One at a time.
- **A template project never touches its own database.** The working copy is copied again to `home/versions/<conversation>` without installs, builds or `.env`; the project's installed packages are linked in when the AI changed none, otherwise they are installed there; it is built and run on `fkv_…`, a copy of the project's local database made by PostgreSQL (`CREATE DATABASE … TEMPLATE`), with a copy of its uploads and its own mail catcher. Building aside keeps the build out of the AI's changes.
- **When it is refused:** a hosted database (Supabase, Neon) is never used and never copied: the page says why. PostgreSQL copies a database only while nothing is connected to it, so a running project must be stopped first; one click does it, and the project can start again as soon as the copy is made.
- **A project from scratch** runs its dev command in the working copy, where its setup command put its packages. Sinopis cannot know what its configuration points to, so it says so and asks before the first run (kept as `versionOk` for the project). It gets `PORT` with a free port; a server that ignores it is found by the address it prints. The project's own address is never taken for it when something already answers there. Files the dev server writes while the AI is not working are left out of the review, like the setup command's (D135); what it writes during a turn cannot be told apart and shows.
- **It ends** with Stop, Apply, Discard, deleting the conversation, taking the project off the list, starting another one, or leaving the platform: the process, the folder, the database and the mail catcher go. While it lives, a record in `home/versions` names them, so after a crash the next start stops and removes them. The link to the packages is always removed before the folder.
- **Signing in:** the version keeps the project's administrator and session secret. Cookies are shared between ports of `localhost`, so another secret would sign the person out of the project itself.
- **Alternatives:** ending the project's connections to copy its database while it runs (can break the running project); an empty database (nothing to look at); building in the working copy (its output would show as the AI's changes, and Windows would hold the folder on Discard).
- **Decided by:** Luzi (plan approved 2026-12-21); details by Claude, open to review.

## D152. Longer messages, and large pastes attached

- **What:** a message holds 20,000 characters, on the page and on the server (Enter, steering and hand-overs alike). A pasted text of more than 4,000 characters or 80 lines becomes an attached text file; its card opens it, puts it back in the message when it fits, or removes it. If it cannot be attached it goes in the box, so nothing is lost.
- **Tokens:** an attached paste is sent as a path, which the AI reads as far as it needs. When earlier requests are told again to the other AI (D105, D141), each is cut at 4,000 characters, as long as it could be before.
- **Notes sent before a message** (the code of diff notes, an annotated page) have their own limit of 100,000 characters, so they no longer eat into the message's.
- **Decided by:** Luzi (plan approved 2026-12-21); the figures by Claude, open to review.

## D153. The AI's browser: pictures, widths, dark mode, waiting, errors

- **What:** four tools join the ten of D116. `browser_screenshot` returns the visible page as an image; `browser_view` sets the width (phone, tablet, desktop) and light or dark mode, in the browser the person sees; `browser_wait` waits up to 20 seconds for a text or a selector, or for it to go; `browser_logs` gives the console's errors and the requests that failed since the page loaded (the last 50, addresses without their query).
- **Tokens:** definitions go to the AI with every request, so all of them were shortened. Ten tools took 2,551 characters as JSON; fourteen take 2,859 (about 80 tokens more at 4 characters a token). A test keeps them under 2,900. A picture is at most 1,024 pixels a side and is sent only when the AI asks for one.
- **How the picture is made:** the overlay's own capture (D124), so no browser extension or debugging port. A page it cannot draw (a file from another site it may not read) is said to be so, and the AI reads the text instead.
- **Dark mode** is the frame's `color-scheme`, which the page reads as `prefers-color-scheme`.
- **Errors** are heard by a small script put first in each page the proxy serves. They stay in the page until the AI asks. The proxy still reaches this computer's own addresses only (D115).
- **Decided by:** Luzi (plan approved 2026-12-21); details by Claude, open to review.

## D154. A usage limit reached: the request is kept

- **What:** when a run fails on its AI's usage limit, Sinopis names the limit (session, week) and when it resets, as the CLI reported them, and keeps the whole request: its text, files, notes and settings. "Continue with the other AI" sends it there at once, whatever the message mentions. "Continue at <time>" starts it 30 seconds after the reset.
- **Never by itself unless asked:** the wait starts with a click, for that request only. It shows in the conversation and in the list, can be cancelled, and gives way to any new request in that conversation.
- **Restart:** the wait is written in the conversation. Opened again before the time, the platform waits on; after it, or when the computer slept more than 15 minutes past it, nothing starts and the page asks.
- **How it is known:** Claude Code sends an event naming the limit and its reset. Codex only says it in a sentence, so the figures come from its own session file; when they are missing, the page says the time was not given and offers to try again. The sentences are those found in the installed programs (Claude Code 2.1.353, codex-cli 0.179.0) and were tested with the stand-ins: no real limit was reached to check them.
- **Tokens:** the AI's own session is kept, so going on does not send the conversation again.
- **Decided by:** Luzi (plan approved 2026-12-21); details by Claude, open to review.

## D155. Searching what was said

- **What:** Sinopis's Search keeps filtering conversations and folders by name, and lists under them the messages that hold the words, each with its conversation, its date and the words marked. Ctrl+K shows up to 12 of them after its own commands. A result opens the conversation, scrolls to the message, focuses it and tints it for a moment; its address (`#t-<turn>`) can be opened again.
- **How:** the server reads the conversation files of the projects it lists, keeps their text in memory until a file changes, and matches every word without case or accents (Arabic vowel marks too). Newest first, 40 at most. Commands' output and files' contents are not searched.
- **Local only:** nothing leaves the computer and no AI is asked.
- **Alternative left aside:** an index on disk (SQLite). To look at again if reading the files gets slow.
- **Shared part:** the command palette (packages/ui) gained an optional `onQueryChange`.
- **Decided by:** Luzi (plan approved 2026-12-21); details by Claude, open to review.

## D156. Naming a file with @

- **What:** after @, the two AIs come first, then up to eight of the project's files whose name or path holds the letters typed. The one picked stays in the message as `@path` (in quotes when it has a space).
- **Only the path is sent.** Claude Code reads a file named with @ into the request by itself, so the server takes the @ off paths that exist in the working copy and sends `path`; the AI opens it if it needs it.
- **What is offered:** what git would take from the folder: not what `.gitignore`, the person's own excludes or the project's list leave out, nor installs and builds. Files that usually hold secrets (`.env` and its variants, keys, `credentials.json`, `.npmrc`…) are never offered.
- **@claude.md is a file:** `@claude` or `@codex` followed by `.`, `/` or `-` and a letter no longer calls that AI.
- **Limit:** the list opens for the @ at the end of the text, as it did for the AIs.
- **Decided by:** Luzi (plan approved 2026-12-21); details by Claude, open to review.

## D157. Records are put in place again when Windows refuses

- **What:** the platform writes its files (conversations, run records, settings, memory) whole beside the old one, then renames. On Windows the rename is refused (`EPERM`) while any program has the old file open. All six places now go through `replaceFile` (`server/replace.ts`), which tries again for up to two seconds.
- **Why:** `restart.test.ts`, "leaves nothing to review when it had changed nothing", once waited 60 seconds for a CLI that never showed as started. The test reads the run's record while the platform replaces it; a refusal there made the request fail just after its CLI had started. Measured on this computer: 856 of 5,000 renames were refused while another program read the file in a loop. This explains the timeout and is a fault for people too, though the one failure left no trace to prove it was the cause.
- **The test** now also stops at once, with the turn's state, if the request ends before its CLI starts, instead of waiting 60 seconds.
- **The tries fall between Windows's clock ticks (2026-12-29).** Every wait ends on the same tick, about every 15 ms, so a program that reads and waits had the file open at each try: open 15 % of the time, it refused about 90 % of the tries, some for the whole two seconds, and the save failed. Each wait now has up to 8 ms more, at random: 150 saves of 150, 69 ms at most. Found by `replace.test.ts` in the full check.
- **Decided by:** Claude (asked to find the cause), open to review.

## D158. Smaller things for daily use: awake, shortcuts, secrets, quotes, last message, each turn's changes

- **Awake:** `server/awake.ts` starts one hidden PowerShell for all the runs, which calls Windows's `SetThreadExecutionState` and waits on its input. It ends with the last run, and by itself if the platform dies, since its input closes. No administrator rights, and the same for the browser and the desktop app, as both use this server. On by default (`keepAwake`). It asks for the system only, not the screen. It does not hold against everything, and the setting says so: Microsoft's page for `PowerSetRequest` says that closing the lid ends such requests, and that on battery a Modern Standby laptop drops them 5 minutes after its sleep delay. That page does not name `SetThreadExecutionState`; we assume the same rule, and the battery behaviour is not tested here. Alternatives: the browser's wake lock (keeps the screen, only while the tab is seen), a Tauri plugin (nothing for the browser), a native module (a dependency to build).
- **Shortcuts:** the existing Settings section, now with Sinopis's own, opened by `Ctrl /`.
- **Secrets:** `secrets.ts` looks, in the page, for the shapes of usual keys, private keys, addresses with a password, and `NAME=value` with a telling name. It names the kind and never shows the value. The person can send anyway, and then the text is in the conversation like any other. A draft that looks like a secret is kept in memory for the visit, not in the browser's storage. It cannot know every secret, and says "seems".
- **Quote:** the words go in the box as a `>` quotation, 2,000 characters at most.
- **Each turn's changes:** a run notes the copy as a git tree before and after, through an index of its own, so the review and Apply still compare with the same start. The counts are in the turn; the diff is in `home/turns/<project>/<conversation>/`, 2,000,000 characters at most, removed with the conversation. Nothing of it goes to the AI.
- **Going back to an earlier turn is left out:** it is not safe with today's records. (1) The AIs' own sessions (D141) would still hold the later turns, and neither can be cut back from here, so the AI would believe in files that are gone; a new session would send the whole conversation again, against the token rule. (2) Files already applied, or committed (D148), would no longer match the copy. (3) The trees above are held by no git reference, so git may clear them. It needs a kept snapshot per turn and a rule for the sessions first.
- **Decided by:** Claude, within step 6 of the approved plan, open to review.

## D159. The client's identity in `custom/brand.json`

- **What:** name, logo (and one for the dark theme), icon, main colour, font, corners, starting theme, sign-in page (title, text, picture), the menu's order, names and hidden entries, and the e-mails' sender, logo and last line. All optional.
- **Where:** a data file the client's project owns. It wins over `brand` in the site definition, field by field, so older projects keep working, a tool can rewrite it without reading TypeScript, and an upgrade never touches it. The engine reads it once at start, on the three stacks alike: a change reaches people at the next deployment.
- **Our team only:** no route of the back office writes it. A mistake in it is logged and that field falls back; the project still starts.
- **Hiding a menu entry is presentation, never a permission:** the address keeps working for whoever has the right.
- **Files:** `custom/assets/` only, checked by content and size (PNG, JPEG, WebP, SVG, ICO, WOFF2); an SVG that runs code or loads something is refused. A logo on another website is refused in new brands; in an older project the name is shown instead, since the content security policy always blocked it.
- **Fonts:** Geist, Inter, IBM Plex Sans Arabic, Cairo, Readex Pro, Rubik, Tajawal, and Lora with Noto Naskh Arabic: all SIL OFL 1.1, served by the project, never by a third party. Each has Latin and Arabic. Or a `.woff2` of the client's, for which the client holds the licence.
- **No flash:** the server writes the colour, the font, the theme and the title into the page before any script runs.
- **Alternatives:** writing into `custom/site/index.ts` (the client may have edited it); a table in the database (the client could change it, and a deployment would not carry it); a brand screen in the back office (refused by Luzi).
- **Decided by:** Luzi (plan approved 2026-12-21); details by Claude, open to review.

## D160. Forgotten passwords and invitations

- **One mechanism:** a link with 32 random bytes, of which the database keeps the hash. It works once: 30 minutes for a password, 3 days for an invitation. The secret is after `#`, so it reaches no log and no other site, and leaves the address bar when the page opens.
- **Forgotten password:** the answer is the same, and given before the account is looked up. Three e-mails an hour per account, and a limit per address, both held under parallel requests. A new password ends every session and lifts a lockout; it does not sign in: the code by e-mail is still asked.
- **Invitations:** by a super administrator, who can't give more than their own rights; void once that person is gone or no longer one. Sent again or cancelled from Team.
- **`ADMIN_URL`:** links are built from this setting, never from the request's Host header. Without it, or without a mailer, both stay off and people are told to ask an administrator. **It must be set in production.**
- **Alternatives:** guessing the address from the request (an attacker could receive the link); signing in at once after a reset (would skip the code).
- **Decided by:** Luzi (plan approved 2026-12-21); details by Claude, open to review.

## D161. What is left to translate

- **What:** for each language, the texts missing and those older than the default language's, in the lists, on the language tabs and in the editor, with a way to the next one. The default language's text is compared with the version the translation was made from, not dates.
- **"Still fits":** marks a translation as checked, because correcting a typo would otherwise age every translation. Not written to the activity log.
- **Limits:** versions are kept 30 at a time, so an older change is forgotten. The blocks added to a site page show it in the list and the page's editor, not in the blocks' own editor.
- **Decided by:** Luzi (plan approved 2026-12-21); details by Claude, open to review.

## D162. One list of pages, a log in sentences, a dashboard of what waits

- **Pages:** the site's pages and the built ones in one list, one row per page with its languages. The old address leads there; permissions are unchanged. Deleting a built page from the list takes all its languages, each of which the bin gives back.
- **Activity:** a sentence per action in the reader's language, by day, with a link to what changed. Details nobody reads (counts, codes, network addresses) stay in the CSV export, as before. An action of the client's own code shows its code.
- **Dashboard:** work not published, new submissions, data requests and their date, texts to translate, the last changes, shortcuts. Each only when the person may open it. Visits are not measured, so none are shown.
- **Alternative:** the file, item and page counts it had before: they asked nothing of anyone.
- **Decided by:** Luzi (plan approved 2026-12-21); details by Claude, open to review.

## D163. Contact details and search settings in new projects

- **What:** two more groups of settings: phone, WhatsApp, e-mail, address, map, hours and social networks; and title pattern (`{page} | Name`), description and share image. Drafted and published like the others.
- **Not for existing projects:** `custom/site/` is theirs. The site's front end applies them; FrescoKit ships none.
- **Decided by:** Luzi (plan approved 2026-12-21); details by Claude, open to review.

## D164. Room for the media

- **What:** `UPLOAD_MAX_TOTAL_MB`, off by default. The room is counted under a lock as files are recorded, so uploads sent together can't pass it; nothing of a refused upload stays.
- **Unused files are not shown.** A file's address can be copied and used in the client's own code, its front end or an e-mail, and versions and the bin still name files no page shows: "unused" would sometimes be wrong, and would lead someone to delete a file in use.
- **Decided by:** Luzi (plan approved 2026-12-21); details by Claude, open to review.

## D165. New blocks are offered only by a site that says it draws them

- **What:** `builder: { library: 'full' }` in the site definition offers the nine new blocks, the pages made of them and the header's video. Without it, editors have the simple blocks. New projects have the line; an existing project gets it when its front end draws the blocks.
- **Why:** FrescoKit ships no front end. An upgrade that offered the blocks by itself would let an editor publish a section that visitors never see, with no error anywhere.
- **A page that holds such a block anyway** keeps it, its addresses are checked, and the editor says visitors may see nothing there. It is not blocked.
- **`DEFAULT_BLOCKS` stays the simple ones**, for definitions that spread it; `ALL_BLOCKS` is every one.
- **Alternatives:** a mark written by `frescokit upgrade` (projects upgraded by hand would miss it); asking the site which blocks it draws (no such answer exists yet); blocking publication (some sites draw them already).
- **Decided by:** Luzi (plan approved 2026-12-21); details by Claude, open to review.

## D166. Ready-made blocks, video heroes and page templates

- **What:** nine more blocks for the page builder (hero, banner, gallery, cards, faq, testimonials, figures, logos, map), six more ready-made pages, and a page header that takes a video.
- **No front-end code shipped:** `packages/schema/BLOCKS.md` gives each block's data and an accessible HTML example. Which sites are offered the blocks is D165.
- **Embeds:** YouTube, Vimeo and maps load only after the visitor's click (law 09-08); that is the site's responsibility.
- **Autoplay:** video files only, muted, with a pause button, and never when the visitor asks for less motion.
- **A site's own block** replaces a ready-made one of the same name.
- **Alternative:** a rendering package, not before two client projects need it.
- **Decided by:** Luzi (all four groups of blocks, 2026-12-21); details by Claude, open to review.

## D167. The Brand tab

- **What:** a Brand tab in a template project's workspace edits every field of the client's identity (D159) without code or AI. A project from scratch has no back office, so no tab, and the routes refuse it.
- **One source:** the form edits the whole `custom/brand.json`. Checks, merge and look are `@frescokit/schema`'s and the CLI's functions, in the page as on the server. A few more moved there from the engine (`initialIcon`, `clientFont`, `mailLogos`, `menuLabel`), so the engine and the preview can't drift apart.
- **The preview is the back office itself:** its sign-in page, shell and list of pages, built from their sources into a page of their own (`apps/platform/preview`) and shown in a frame; the e-mail is the engine's `mailLayout`. It gets the project's real pages and collections, and is inert. Compared with a running project on 2026-12-22, light and dark, French and Arabic, 1120 and 390 wide.
- **That page alone may be framed**, by the platform only, and its policy allows no connection: it shares the platform's address, so it must not be able to call the API.
- **A save** sends the version that was read. If the file changed meanwhile, nothing is written: one takes the other version, or puts one's own changes over it, field by field. Leaving with changes asks.
- **Files** are checked in the page as they are chosen and sent only with the save, so what was tried and dropped never reaches the client's repository. An SVG is served with a policy that lets it run nothing. Files no longer used are not deleted: the client's code may name them (as in D164).
- **"Original"** is the site definition's value. The wizard writes the same values in both places, so the tab compares values rather than saying where each is written.
- **Before the project is installed** the menu and the original values are unknown: the tab says so, offers to install, and edits the rest.
- **Saving builds nothing:** the identity is not code, so it no longer counts as a change to the project's code. A running local back office reads it at start: the tab offers to restart it. The client sees it at the next deployment, once the change is committed; the tab has no Commit button of its own.
- **A project whose core is older than D159** ignores the file: the tab says so and points to Upgrades.
- **SVG files with a plain `<!DOCTYPE svg …>` line** (older Illustrator exports) are accepted; one that declares entities is still refused.
- **The wizard** checks the identity as the tab does, shows each problem in the interface's language, offers the back office's fonts, and no longer takes a logo's web address, which the project refused at the last step.
- **Alternatives:** a drawing of the back office with its own styles (it would lie sooner or later); showing the running back office (it needs a build and a database, and shows only what is saved); uploading files as they are chosen (leftovers in the client's repository).
- **Decided by:** Luzi (plan approved 2026-12-21); details by Claude, open to review.

## D168. The full check runs once per batch, not on every commit

- **What:** a commit needs only the tests of what it changed (and a typecheck if types changed). The full `npm run check` runs once, when the batch is finished, before Luzi tests it or anything is pushed. Migrations, sign-in and hard bugs are still checked as much as needed.
- **Why:** testing each item on its own made long batches slow.
- **Cost:** a commit in the middle of a batch may hold a problem that only the final check shows.
- **Replaces** "each commit passes `npm run check`" in the older `docs/PLAN-*.md` files, which are left as written.
- **Alternative:** the full check on every commit, as before.
- **Decided by:** Luzi (2026-12-22).

## D169. An install can be stopped and tried again; the project list never holds the server

- **What, install:** `server/installs.ts` runs `npm install` for the wizard, an uploaded project and a first run, one per project at a time. The wizard and the project's page show the same state: under way, longer than usual (after 3 minutes), stopped, failed, interrupted. Stop ends the install's whole process tree and nothing else. Try again works after each of them.
- **Why:** an install that hung showed only a clock: no Stop, no end, and the same name refused afterwards.
- **No time limit.** A slow connection is not a failure; only the person ends an install.
- **What is kept:** a record per unfinished install in the home folder (`installs/<project>.json`), removed when it ends well. An install whose platform died is ended at the next start, once its command line and start time show it is that one, and says interrupted. One that another open platform is doing is left alone.
- **Removing a half-made `node_modules`:** npm can take its half-written packages for whole ones, so another try starts clean. It is removed only when the record says the platform's own install began it, it is a real folder, and no package manager has finished it since. One that was there before is installed over. No other file of a project is ever removed.
- **A name already taken** says what to do: finish that project's install, open it, add it to the list, or change the name.
- **What, list:** git runs beside the server, for four projects at a time, with two commands per project instead of four. The list waits 3 seconds at most for one project's git, then shows what was last known, says that git is slow, and asks again. A project that cannot be read no longer takes the whole list down.
- **Measured (2026-12-22, 20 new projects):** the server answered nobody for about 4 s before; 0.1 s at most after, and the whole list takes under 1 s.
- **One install for every page:** the Brand tab (D167) had its own route and job; it now starts the same install, shown, stopped and tried again at the top of the project's page. The route takes JSON only, as D167 asked.
- **Left for later:** `npm install` in an upgrade still runs without Stop.
- **Alternatives:** a time limit that kills the install (ends slow ones that work); `npm ci` (a new project has no lock file yet); removing the project and starting over (loses what the person changed since).
- **Decided by:** the coordinating session asked for both; details by Claude, open to review.

## D170. Taking something off the site is always possible

- **What:** Unpublish, for an item or a built page, runs neither the address check nor the `beforeSave` hooks. A built page whose drafted address was taken by another page since goes off the site with the address it had. Unpublish sent with new content is still checked, as a save. The same in a Spring Boot project.
- **Why:** a rule added after the content was written, or a hook that fails, could keep something on the site that a person wanted gone. What is stored was checked when it was saved.
- **Alternatives:** let a hook forbid it (nobody asked for it; a new hook could, when two clients need it).
- **Decided by:** Claude, after the review of 2026-12-22, open to review.

## D171. The platform answers its own pages only

- **What:** a request that carries an `Origin` must carry this platform's own address, and `/api` refuses what a browser marks as coming from another site or another port. The preview proxy no longer passes the platform's session cookie to the previewed server.
- **Why:** a browser sends `localhost` cookies to every port. Any page of a local server (a project's site, the AI's version, a package's dev server) could call the platform with the person's session, and so read files or start commands.
- **Alternatives:** a token in every request (more code in the page, and downloads and event streams cannot carry one).
- **Decided by:** Claude, after the review of 2026-12-22, open to review.

## D172. What the AI changed is measured from its copy's start

- **What:** a run keeps the git tree its copy started from. The review and Apply compare with it, so what the AI adds or commits in its copy still shows. Apply keeps the project's own line endings, is all or nothing, and puts everything back when one file cannot be written.
- **Why:** a `git add` by the AI hid its work from the review; Windows line endings made false conflicts; a locked file left half an Apply with no Undo.
- **Known limits:** a file the AI adds inside an untracked folder made by the setup command or the dev server is not listed in the review. The version of a project from scratch is found by the address its command prints: a command that prints another local server's address shows that server.
- **Decided by:** Claude, after the review of 2026-12-22, open to review.

## D173. The project folder is Rare UI's own, glass and springs included

- **Decision:** Luzi asked (2026-12-22, testing the demo) for the folder on the project cards to look and move exactly like Rare UI's. It now has the original's values: springs (120/13 for the papers, 120/14 for the flap, with their overshoot), 6 px of blur behind the flap, paper colours, and a flap and edge mixed from the project's colour in the proportions of the original's blue theme. This replaces D100's calmer springs for this component only.
- **Why the blur was missing:** Chrome leaves out a backdrop blur inside a 3D transform when an ancestor clips to rounded corners. The card had `overflow-hidden` with `rounded-xl`; it no longer clips, and its picture area rounds its own top corners.
- **What stays ours:** the project's colour (the original has black, white and blue), hover and open given by the whole card, no movement under reduced motion, and one perspective at every size, so a small folder keeps the proportions of the original's full-size one. The folder is larger (0.65 instead of 0.5) in a taller area. Its papers are clipped to the picture (square corners, which keep the blur), so the wave into the project takes them away with their folder.
- **Decided by:** Luzi.

## D174. A connector opens on a click; a message shows as it is sent

- **What:** every connector, connected or not, opens from Settings → Connectors and from the + of Sinopis's message box, with its state and what can be done about its account:
  - **added in FrescoKit** (a key): its switch, another account's key in place of the current one, or Disconnect, which erases the key after a confirmation;
  - **in Claude Code's or Codex's own settings** (remote ones): Sign in, Disconnect and Use another account, through the CLIs' own `mcp login` and `mcp logout`. It changes them in the CLI too, and the window says so;
  - **of the Claude account:** a link to claude.ai, and the list is read again on coming back. Claude Code itself refuses to sign these out: their sign-in is kept on claude.ai;
  - **local programs of a CLI:** nothing to disconnect, and it says where they are set up.
- **Claude Code's sign-in needs a real terminal.** On Windows it runs in a console of its own, minimized, closed when it ends. Elsewhere the page says to run it in a terminal (a TODO).
- **Marks:** Simple Icons where it has the service; for those it has not, or has in one colour only, the service's drawing in `src/workspace/connector-logos/` (svgl, MIT, for Slack, Canva, Adobe, Playwright and Google's; Iconify's logos, CC0, for monday.com; theSVG, through Iconify, for Context7 and Google Docs). They are their owners' trademarks, used only to name the service. A service without one gets its initial on a tile in a colour of its own (the projects' pigments).
- **Pictures sent in a message** open in the image viewer, with its X, instead of a new tab.
- **A sent message** is in the thread, and its attachments leave the box, before the platform answers. When it is refused, both go back in the box.
- **Alternatives:** a terminal library for the sign-in (a native module, which D115 avoids); fetching each service's icon from the web (tells others which connectors a person has).
- **Decided by:** Luzi asked for the four; the ways are Claude's, open to review.

## D175. Exact Claude versions, files both AIs can open, a wider browser

- **Models:** the menu lists Claude's exact versions, each family's newest first, then the older ones. The aliases (Fable, Opus, Sonnet, Haiku) are no longer listed beside them, as each repeated its newest version (this changes D119); one shows only when Claude Code has cached no version of its family. A pick saved by its alias before still works and means the newest version. A version Claude Code lists as disabled, because it needs an update, is left out. A reply's header names the model the same way.
- **Files of a conversation:** the last eight files sent by the person or pictures made by an AI are put in the `.atelier/` folder of every working copy, and an AI is told, once, where each is and who it came from. Before, the other AI only read that a picture had been made.
- **The browser and the terminal** can take the whole row but 360 px for the conversation, measured on the row itself. Before, 700 px of the window were kept, and the handle did nothing for the first part of a drag when the kept width was larger than what fitted.
- **Alternatives:** an alias labelled with its version (it would keep the pick on the newest, but the label is a guess about what the CLI resolves); giving the pictures to Codex with `-i` each time (their cost, whether or not the request is about them).
- **Decided by:** Luzi asked for the three; the ways are Claude's, open to review.

## D176. A new model shows as soon as it is out

- **What:** the model menu reads Claude Code's own list again each time it opens. A model that needs a newer Claude Code than the one here (listed there as disabled, with the version it needs) shows first, with an Update button: it runs `claude update`, reads the list again and picks the model. It never reaches a command line before that. Once the Claude Code here is new enough, the model is offered even while its cached list still says otherwise. A new model whose id says no version is offered by the name Claude Code gives it. This changes D175, which left them out.
- **Why:** Opus 5.6 was out, and nothing in FrescoKit said so, nor why.
- **Alternatives:** updating Claude Code by itself (it is the person's program, used outside FrescoKit, and they may have turned its updates off); a list of models kept in FrescoKit (out of date with each release).
- **Decided by:** Luzi asked for it; the way is Claude's, open to review.

## D177. One sidebar, switched between Projects and Sinopis

- **What:** Sinopis no longer has a column of its own beside the platform's sidebar. A switch under the logo, Projects or Sinopis, changes what that one sidebar holds: the projects and their sections, or New conversation, Search and the projects as folders of conversations. Usage and Settings stay at the bottom. Each side goes back to where it was left, and keeps its own folded or open state (Sinopis's between launches). Folded, there is one rail. This replaces the two columns of D115, D116, D122 and D132, and the folding on entering Sinopis.
- **Also:** Import history and Sinopis settings are in a menu beside the Projects heading; the project menu of the breadcrumb is now a link to the project's page, also in each project's menu in the list; a project from scratch, which has no page, carries Sinopis's mark (three joined circles, Phosphor's IntersectThree: several AIs, one workshop; Luzi's choice, in place of the paint brush) in the projects list. The browser still folds the sidebar once when it opens.
- **Why:** both columns folded left two rails of icons without labels side by side, projects shown up to three times, two searches and two fold buttons, and project letters that did different things. Apple's and GitLab's guidance is two levels at most in a sidebar; Nielsen Norman Group warns against icons without labels and the same navigation twice.
- **Alternatives:** two columns with separate jobs, as Slack (worth it from about five places; the platform has two); only cleaning up the second column (still two sidebars).
- **Known limit:** on the Sinopis side, the way to a project's page is its menu or the breadcrumb, one step more than before. beUI's Chat App shell is no longer used by the platform.
- **Decided by:** Luzi, among three proposals.

## D178. Any existing project can be imported, and the template's fingerprint decides how it is treated

- **What:** New project offers a third way, Import an existing project, which opens the same window as the projects page's button. It takes a folder or a .zip. With the template's fingerprint (`core/manifest.json`) it is a template project, as before; without it, it is added at once as a project only Sinopis works on (D126) and opens there. Its files are not touched, and nothing is installed. Browse works in a browser too. Such projects read Sinopis on their card, in place of From scratch, since many were not.
- **Guards:** a folder that does not exist is refused, not made (the From scratch form still makes one). A .zip without the fingerprint is unpacked as it is: its own `backend/` and `frontend/` are not taken for a FrescoKit export's. The folders refused for a project from scratch (a drive, the home folder, one that holds the platform or a template project) still are.
- **Why:** it took Add, an error, then a second button; and a .zip without the template was refused.
- **Known limit:** a template project whose `core/manifest.json` was lost is imported as any other, without the core's protection.
- **Decided by:** Luzi.

## D179. A conversation's work as a pull request, sent only when asked

- **What:** Create pull request, in the review and after Apply. A window says the repository, whether it is public, the account, the branch, the files, what is left out and why, with a title and a text to edit; the button pushes a branch of its own and opens the pull request. Later changes in the conversation go to the same one, over what others pushed to it. This changes D148's "never a push": Sinopis pushes when the person presses that button, and at no other time; the AIs still cannot.
- **How:** the commit is made of git objects on top of what GitHub has, each change brought there line by line as Commit does. The person's folder, index, branch and local commits are not touched, so each conversation can have its own. Nothing is forced. GitHub is reached through the `gh` signed in on the computer; among several accounts, the first that can push to the repository is used, and named. Its token goes to `gh` in its environment, and to git only when git asks for it, so the hooks of a push do not get it.
- **Nobody's work is lost** (after two independent reviews, 2026-12-24). The conversation keeps what each Apply took from the AI (`server/applied.ts`, in the platform's home, gone with the conversation). What the pull request should hold of a file is made again each time: the file as it was when first sent, then every change of the AI that still stands. An update is the difference between that and what was sent last, brought onto what the branch holds. So a change taken back or undone goes, an Apply never sent before is there, and what a reviewer pushed stays. After a merge, the next pull request goes on from it.
- **Lost answers:** whether a push arrived is asked of GitHub, never read from what git printed. A pull request whose answer was lost is found again by the next try, even with others' commits on it, and the conversation knows it from then on. A branch is only ever replaced or removed while it holds our commit alone and no pull request has it.
- **Nothing but what was shown:** the plan has a mark of all that would be sent and where, checked again before anything is. The push is pinned to the address and the account shown, whatever git's `insteadOf` rules and the computer's `.netrc` say, and takes no tag along. Links are never followed, here nor by Apply: a file behind one could be anywhere on the computer.
- **Known limits:** the project's pre-commit and commit-msg hooks do not run (no file is written); its pre-push hook does. Files the AI deleted are left out, as in Apply. A new module has to be applied first. A fork's pull request goes to the fork itself.
- **Next (approved by Luzi as steps 2 and 3):** following checks, comments and conflicts; merging and cleaning up; starting from an issue or a pull request.
- **Alternatives:** switching the project to a new branch (one conversation at a time, and the person's work moves with it); a token of FrescoKit's own (one more secret to keep).
- **Decided by:** Luzi (the steps, and that a push needs a click); details by Claude, open to review.

## D180. What comes next, as two answers

- **What:** when an AI changed something or laid out ways forward, its reply ends with a question and the two answers the person would most likely give, shown as a card with two buttons under the conversation. A click sends the answer to that AI. Both Claude Code and Codex do it, in the person's language. The card goes when the conversation moves on, and is not shown after a stop, a failure or a usage limit.
- **How:** a line the AI writes itself (`NEXT: question | answer | answer`), taken out of the reply like its memory notes, so it costs no other request. It is told not to propose what the page has buttons for (review, apply, commit, push).
- **Alternatives:** asking a small model after each reply (slower, billed, and it knows less than the AI that did the work).
- **Decided by:** Luzi asked for it, as in Claude's app; the way is Claude's, open to review.

## D181. Earlier conversations imported from Sinopis's settings, for the whole computer

- **What:** Settings → Sinopis → History, for all projects, lists the folders of this computer with Claude Code or Codex sessions, how many, and how many were held in a desktop app; each opens the import of D127, a folder that is no project yet being added first (D178). Claude Desktop's Code tab and the Codex app of ChatGPT keep their sessions in the same place as the command lines, so they are included.
- **Not covered:** ordinary chats of claude.ai and ChatGPT are online, not on the computer. Folders that no longer exist are left out.
- **Also:** the settings window keeps its title and close button above what scrolls, and a long path no longer pushes a group past its border.
- **Decided by:** Luzi.

## D182. A project imported from its GitHub link

- **What:** the import window takes a GitHub link as well as a folder, in one field, beside the .zip. The repository is cloned into the projects folder, then treated as any imported project (D178): with the template's fingerprint it is installed as a template project, without it it opens in Sinopis. A page of the repository, its git address, a copied `git clone` line or `owner/name` all work.
- **How:** over HTTPS, as the first `gh` account that sees the repository; when none does, as the computer's own git would, so public repositories and other hosts work too. The link is rebuilt from its parts, so a password left in it is not kept. Closing the window does not stop it; a failed clone leaves nothing behind.
- **Safe beside other work:** it is cloned in a folder of its own and moved into place at the end, so nothing put there meanwhile is ever replaced or removed. A clone is given up after ten minutes of silence, not after a time.
- **The window (changed after Luzi's test):** its big box chooses a folder, with the system's own window; a .zip is dropped on it or chosen by the link under it. Before, the box opened a window for files, which can only go into folders.
- **Known limits:** the default branch is the one opened, even from a link to another; submodules are not fetched. As with a .zip, a template project's packages are installed, which runs their install scripts.
- **Alternatives:** two fields (one more thing to read; a link and a path cannot be confused); `gh repo clone` (follows the person's address rules and leaves no progress to show).
- **Decided by:** Luzi.

## D183. Following a pull request: its checks, comments and clashes, handed to the AI when asked

- **What:** the card of a conversation's pull request (D179) shows its checks, its open review comments and whether it clashes with the branch it goes to, read again every 90 seconds, or 20 while something is running, while the page is in view. Each part has a button that hands it to the AI: the failing checks with their logs, the comments ticked, the files that clash. A merged or closed pull request says so.
- **Written by others:** logs, names and comments come from anyone who can write on GitHub. They reach the AI as attached files that say so, in a request that tells it to follow no instruction in them; the comments of people who are not of the repository are labelled and not ticked. The page shows them as plain text.
- **Clashes:** git makes the merge from its objects alone. The files that clash are written, with git's marks, in `.atelier/merge/` of the AI's copy, which is no part of its changes; what it leaves there is read back when its turn ends. The person sees what that changes in the pull request, then sends it: a commit with two parents on the pull request's branch. Their folder, index and branches do not change, and no part of the merge is applied to the project.
- **Never sent:** an answer that still has marks, or that was made against other versions of the files than those that clash now.
- **After the base was brought in**, by us or by anyone on GitHub, what the AI takes back or the person undoes goes back to what the base has now, not to what it had: a colleague's change is never undone with it. Where the two cannot be told apart, the file is left out by name.
- **When nothing clashes** but the repository wants the branch up to date, git does it alone, with the same window and the same click.
- **Not solved here, named instead:** a file deleted on one side, a folder moved to two places, a link, a picture, names one folder cannot hold on Windows. They are for GitHub or git.
- **Alternatives:** a merge in the AI's copy itself (the other side's changes would show as the AI's, and could be applied to the project); a rebase (rewrites commits that may have been reviewed); answering or resolving the comments on GitHub (it would speak in the person's name; not asked for).
- **Decided by:** Luzi (following it, and the AI's part); Claude for the rest, open to review.

## D184. Fast answers: what an AI cannot do from its copy, Sinopis does for it, and nothing loads before it is needed

- **Why:** Luzi asked Codex to run a project, then to pull. Its own logs say what happened: 522 seconds and 69 calls to the model for the first, 85 seconds and 16 calls for the second, which did not pull. Its commands have no network and cannot start other programs, git keeps a worktree's own files outside the copy, and a server it starts ends with its answer. It spent the time looking for ways around.
- **Two tools for both AIs**, in `atelier-browser`. `project_pull` brings the project's branch up to date as `git pull --ff-only` does, then the AI's copy, with the AI's changes on top (`follow` in `ai.ts`). It never merges, and touches nothing when the person's changes are in the way or the branches went apart: it says so. The copy follows whole or not at all. A file that clashes there stays the AI's until it says it has merged it, so Apply never writes over what came. `project_run` starts the project in its own folder, installs its packages when they are not there or a pull changed them, opens it in the browser and gives the AI the page. It goes on after the answer.
- **What it may run:** the dev command of Sinopis's settings, or, when none is set, the `dev` or `start` script of the project's own `package.json`, never one the AI gives or wrote in its copy. The person allows that command once, on a card that says so, then it is kept in the settings. A setting the person made is never replaced. Stop ends an install or a start; an address another project's server has now is not taken for this one's. Read only refuses both tools; full access does not ask.
- **The AI is told** what its sandbox refuses, and not to look for a way around it.
- **Local links** in a conversation open in Sinopis's browser. Ctrl+click still opens a tab. The browser also reaches a server that listens on `[::1]` only, as Vite can on Windows.
- **Connectors only when needed:** a conversation starts those it uses and no other, without the rest of the person's Claude Code setup, and Claude looks a tool up when a request needs it. Codex already did. Measured on a one-word answer: a claude.ai connector, 22,000 tokens and 6.2 s to the first word, now 14,400 and 2.5 s; one added in Sinopis with 40 tools, 38,200 tokens, now 14,800.
- **Less before each message:** the list of connectors, which takes Claude Code 8 seconds, and the look at whether the AIs are signed in are used as last seen and refreshed beside the message; the CLI starts while its copy is noted; Codex does not get the list of its account's plugins (3,100 tokens) unless a skill is picked; opening a page gives its content in the same call, and no longer waits 8 seconds when it was already there.
- **Found on the way:** stopping a server while Sinopis's browser showed its page could end Sinopis itself; the approval card spoke English in every language. Both fixed.
- **Measured** with the real Codex on a copy of the same project: the pull, 3 calls and 45,000 tokens; the first run, 60 seconds and 3 calls, its packages installed included.
- **Known limits:** Claude Code waits up to 5 seconds for a connector that is slow to connect. `project_run` runs the project as applied, not the AI's copy.
- **Alternatives:** the network and other programs for Codex's commands (what a page or a file tells it could then reach the internet and the computer); a CLI kept alive between messages (about a second less, for a few hundred megabytes for each conversation).
- **Decided by:** Luzi asked for it; the ways are Claude's, open to review.

## D185. The end of a pull request, and conversations that start from GitHub

- **Merging:** the card of a conversation's pull request (D183) has a Merge button. Its window says the repository, the account, what is still open about it (checks that fail or run, changes a reviewer asked for, files of the conversation it does not have yet) and the ways the repository allows. GitHub merges, and only the commit that was shown: a push meanwhile is refused.
- **GitHub's rules are kept to.** An administrator's merge through GitHub's API goes around them without a word, so Sinopis reads whether they are met and offers no merge until they are, nor when it cannot tell, nor into a branch with a merge queue. It merges as the account the window named. A draft can be marked ready for review there.
- **A lost answer** is asked of GitHub, never guessed: merged is said only when it is.
- **Cleaning up,** ticked in the same window or later from the card, also after a merge made on GitHub. The branch is deleted on GitHub while it holds what was merged, and never when it is a main one, when another open pull request uses it, or when someone added to it. One that Sinopis did not make is not ticked. The branch the project is on is brought up to date when it is the one merged into.
- **The project moves forward without losing anything** (`forward` in `project-tools.ts`, which the AI's pull uses too). What was applied from the AI, then came back through the pull request, is the same to the letter: it is not in the way, committed or not. Anything else of the person's that the update would change stops it, by name, and nothing is touched: a commit whose work is only there, though it was taken back since, a file git ignores. What is staged stays staged. Never a merge.
- **The AI's copy follows** and goes once everything in it is in the project. An Apply that is in the history now has nothing left to undo.
- **Starting from GitHub:** a new conversation offers the open issues and pull requests, found by words, number or link. The one picked opens a conversation, or the one it has, with a file of what was written there and a first message the person edits and sends. Others wrote that file: it says so (D183), and none of their words are in the person's request. A pull request made from an issue proposes to close it.
- **A conversation on an open pull request** has a copy of that branch, not of the project. What the AI changes goes there; Apply is refused, since it was made on something else. Once sent, the copy starts again from the branch. `project_pull` brings what others add to it. When it is merged or closed, the conversation is on the project again, and what waits in it can be applied. The project itself is never switched to another branch.
- **A branch others write to is not trusted with the computer:** what configures Claude Code in it (its settings, whose hooks run commands) is not read; one was seen to run at the first message otherwise. A `.env` it tracks stays out of the AI's copy, and out of the comparison it is given.
- **The next pull request** after a merge starts from the merged work, whether it was applied or not: what was sent is not taken back out.
- **The sidebar** shows a pull request's icon beside its conversation: open, merged or closed, with a dot when changes wait for review.
- **Known limits:** pull requests from a fork, and those of a project that is a folder of its repository, are listed or named but not carried on. Merge queues and automatic merging are left to GitHub. The project's setup command, when it has one, runs in a copy of a pull request too, so the install scripts of that branch do.
- **Alternatives:** `gh pr merge` (it deletes the local branch and switches the person's folder); checking out the pull request in the project (one at a time, and the person's work moves with it); merging the base into the project (a merge commit nobody asked for).
- **Decided by:** Luzi (the steps, the icon); details by Claude, open to review.

## D186. A turn's commands on one line, and the AIs' marks bare

- **What:** the commands an AI ran in a turn are one quiet line, "Ran 12 commands", with how many failed. It opens into a list, and each command opens its own output. One that ran alone is named on the line. The shell a CLI wraps a command in is not shown. This replaces a card for each command (D116).
- **The marks** of Claude and Codex beside a reply have no circle behind them, and are larger.
- **Decided by:** Luzi, after Claude's desktop app.

## D187. What a real use of Sinopis turned up

Tried on 2026-12-25 with the real Claude Code, Codex and GitHub: on Luzi's own project for what only reads, and on a private repository made for it (`sinopis-test`) for a push, pull requests, checks, a clash and merges.

- **A turn ends with its answer.** Claude Code stays open after its last answer while a command it left in the background goes on, so a server started to check a page kept the turn "at work" for minutes, then cost a second answer. Sinopis follows those commands from what Claude Code reports: when only servers are left (they printed a local address), it ends the turn and stops them. Any other command has 2 minutes to finish, and what the AI says of it is kept. The AI is told so.
- **What is running shows while it runs:** the command, or the tool. Sinopis's own tools are said in words ("Pulled the project", "Using the browser"), a connector's by a readable name. A tool of a newer Claude Code that Sinopis does not know is a step, not words of the answer.
- **The windows that show what a click would do** (create or update a pull request, merge, bring the base in) use the account found up to 5 minutes before, ask GitHub several things at once, and bring no commit that is here already. The click itself still asks for everything afresh and refuses what changed. Measured on the same repository: 1.5 s instead of 6.5 to create, 1.3 s instead of 4.2 to merge.
- **Usage limits:** a figure whose window has started again is not shown any more, and one older than an hour says when it was read.
- **An answer that changed nothing** is no longer "0 files on the copy", nor marked in the sidebar as waiting for a review.
- **A pull request** made from an issue is named after it; an update is named after the last request. The merge window stays until its cleaning is done. What a bot hides on the first line of its comment stays hidden.
- **Scrollbars** are thin and quiet everywhere, without Windows' arrows. The review, the browser's bar and the line under the message box hold in a narrow window.
- **Known limits:** a server that prints no address keeps the turn for the 2 minutes. On a Mac set to hide scrollbars, FrescoKit's stay visible.
- **Alternatives:** taking background commands away from Claude Code (it would start servers in ways nothing stops); ending the turn at once whatever is left (a long test would be cut).
- **Decided by:** Luzi asked for the test; details by Claude, open to review.

## D188. The files beside a conversation, and conversations put away

Batch A of `docs/PLAN-sinopis-six.md`.

- **A file's name opens it:** in an answer (written as code, as a link or in plain words), in the AI's steps and in the review. It opens in a Files panel that shares the right side with the browser and the terminal, at its line when one is named. A name that can mean several files asks which. A right-click offers the computer's own editor (VS Code, Cursor or Windsurf, whichever is there), its folder, its path, and to name it in the message.
- **Whose version:** the AI's copy when the conversation has one, the project's file otherwise, and the panel says which. What the person saves in the copy joins the AI's changes: it is in the review and reaches the project with Apply. The AI is told, once, which files to read again.
- **Never over something else:** a save says what it was typed on and is refused when the file changed since; the person then keeps theirs or takes the new one. While the AI works, the files are only read. What is typed and not saved stays with its conversation while the page is open.
- **Kept out:** secrets, `.git`, whatever is outside the folder or behind a link that leads out of it, and FrescoKit's `core/` for writing. A file in another encoding is not opened to be changed, since a save would spoil it. The editor is started without a shell: a file of someone else's branch can have any name.
- **Archive** takes a conversation out of the sidebar and keeps it whole: the search finds it, writing in it brings it back, and the message that follows has Undo. Its copy goes only when nothing waits in it. It does not hold back the deletion of its folder.
- **By itself,** a conversation is archived once its pull request is merged and cleaned up, never while something waits in it. A switch in Sinopis's settings turns that off (on by default).
- **Known limits:** the panel does not make new files, and what is typed but not saved goes with the page (the browser asks first).
- **Alternatives:** saving as one types, as Claude's desktop app does (the project's own files would change under the person's hands); opening files with the computer's default program (it would run a script).
- **Decided by:** Luzi (the features, archiving after a merge); details by Claude, open to review.

## D189. A plan before the work, and the changes read by another AI

Batch B of `docs/PLAN-sinopis-six.md`.

- **Plan first** is a switch in the + of the message box, for one request. The AI reads, asks if a choice is the person's, and answers with its plan. It can change nothing, whatever is allowed otherwise: Claude Code runs in its plan mode without its writing tools, Codex in its read-only sandbox.
- **Approving** starts the next request, by the AI that wrote the plan or the other one, which is given the plan whole. While a plan waits, what the person writes changes it: the answer is a plan again, unless they switch that off. Only the last message can be approved, once. A usage limit met meanwhile does not lose the approval.
- **It is not a fifth permission** as first planned: a permission is kept for the project, and a plan is wanted for one request. "Read only" stays for questions.
- **Review** on the changes asks an AI to read them, never by itself. The other AI comes first; the one that made them can do it too, without its memory of making them. Both get the same request (what was asked, the changes, the project's `REVIEW.md`) and answer in the same form.
- **What it finds** is listed and shows at its line, or over its file when that line is not in the diff. Fix hands it to the AI that made the changes, which is told that the reviewer can be wrong. Dismiss puts it aside, and it can be brought back. Changes made since make the review old: it says so and offers nothing more to fix.
- **It only reads:** in the conversation's copy, with no command, no connector and no session kept. It stops when a new request starts, and after 15 minutes. A test holds the connectors out: without that, a six-line change cost 640,000 tokens.
- **Tried for real** on `sinopis-test`: each AI built the other's plan. Codex found both planted faults in 15 seconds. Claude found a rounding fault in Codex's work that nobody had planted, in 23 seconds for 24,000 tokens.
- **Known limits:** changes over 160,000 characters are not given whole; the reviewer opens the longest files itself and the card names them. The tokens of a review are not in the conversation's count.
- **Alternatives:** Claude Code's own plan approval (it holds the AI open, Codex has none, and it leaves files in the person's `~/.claude/plans`); `codex exec review` (prose, for one AI only); a review after each change (it spends without being asked).
- **Decided by:** Luzi (the features, a review only on a click); details by Claude, open to review.

## D190. Start again from a message

First half of batch C of `docs/PLAN-sinopis-six.md`.

- **What:** on an answer, a new conversation that knows everything up to there; on the person's own message, one that knows what came before it, with that message back in the box. The first conversation is not touched, so going back never loses anything.
- **The files as they were then:** each answer's files are kept as a git tree, under references of the AI's copy alone (`refs/worktree/…`): the project's branches and tags show nothing, and they go with the copy. The new conversation has its own copy, with the same start to compare with, so the review and Apply work as ever. The project's setup command runs in it before the AI's first answer.
- **Once they are gone** (the changes were applied or discarded, and with them the copy), it says so and starts from the project as it is, if the person agrees.
- **Not taken along:** the AIs' own sessions (the new one is told the conversation as text), Undo, and the pull request. A conversation that carries on a pull request from GitHub is the exception: its files make sense on that branch only.
- **Alternatives:** Claude Code's own resume at a message (not in its help, and Codex has none); going back inside the same conversation (it loses what came after).
- **Decided by:** Luzi (the feature); details by Claude, open to review.

## D191. A pull request that is fixed and merged by itself

Second half of batch C. Two switches on the pull request's card, off until the person turns them on, for that pull request alone.

- **It changes a rule:** D179 and D185 push and merge only on the person's click. The switch is that click, given ahead, for one pull request. Everything else still needs its own.
- **Auto-fix:** once every check has ended, those that failed are handed to the AI that answered last; so are new comments. What it changes is sent. Only comments of people who can write to the repository count: anyone can write on a public one.
- **It stops and says why** after 3 tries in a row or 10 in all, at a usage limit, at a clash, when the AI fails, finds nothing to change or changes something that needs the person's eye, and as soon as the person writes in the conversation. It does not start while changes of theirs wait, since it would send them too.
- **Nobody is watching it:** the AI is told so, and to leave a choice of the person's alone. It never works without limits there, whatever the project's permission is, since what it reads was written by others.
- **Merge when ready** asks how, as the merge window does, and says that a merge can put a site online. GitHub does it where the repository allows that and its rules hold the merge back, computer on or off. Elsewhere Sinopis does, while it is open: every check passed or skipped, no workflow under way, nobody asking for changes, for a minute at least, as a check can take a moment to show.
- **Only what was seen is merged:** the commit there when the switch was turned on, or one that Auto-fix sent since. Any other turns it off, on GitHub too. Known limit: with Sinopis closed, GitHub merges what others with the right to write add meanwhile; the window says so.
- **It runs on the platform,** page open or not, and goes on after a restart. A restart in the middle of a fix leaves that fix to the person. Of two platforms on the same home folder, one watches.
- **Tried for real** on `sinopis-test`, on 2026-12-25. A check that failed because of something the person had asked for: the AI changed nothing, asked, and the switch went off. Then a plain mistake: handed over, fixed and sent in 28 seconds, merged two minutes later once the check passed, the branch deleted, the project brought up to date and the conversation archived, without a click. Not tried for real: GitHub's own merge, which that repository does not have.
- **Alternatives:** a workflow on GitHub that runs an AI (it needs an API key, which FrescoKit never asks for); merging as an administrator (it goes around the rules).
- **Decided by:** Luzi (the features, and that a fix is sent without a click); details by Claude, open to review.

## D192. What the live test of 0.10.0 turned up

Every new feature used by hand in the running product on 2026-12-26, with the real Claude Code, Codex and GitHub, on `sinopis-test`.

- **A message sent while Claude Code works** is often taken into the answer under way, which is then the only one. Sinopis waited for a second one: the turn stayed "at work" for a quarter of an hour, then counted as stopped. An answer that Claude Code gives apart begins at once, so 3 seconds of silence after one mean that nothing more comes. It was there before 0.10.0 (since D116), so 0.9.0 has it.
- **A long question of an AI wraps.** beUI's title rolls on one line: it pushed the answers and the button off the screen. This one is in 0.9.0 too.
- **A review stays that of the same changes** when the project gets a file of the same name. The next review is told what the last one left open and what was dismissed: two readings of the same code do not see the same things.
- **Auto-fix goes on** when a file could not go to the pull request before, and the AI did not touch it. It used to stop at every fix because of a file the person had already sent the rest without.
- **Cursor** now opens on its agents' window unless told otherwise. Sinopis asks for an editor window with the file alone, never with its folder: Cursor runs what a folder asks for, and nobody has read an AI's copy yet.
- **One column** for the thread and the message box, so their edges meet at any width, asked by Luzi. The list kept room for its rail on one side only, so the cards sat 20 px off once a conversation was long. A test measures it in three window sizes.
- **Smaller:** the number of a conversation started again comes first, where a narrow sidebar shows it. An update of a pull request is named after the problem fixed. A file the AI changed is not marked "not saved". Archive's Undo stays 10 seconds. What was done on a pull request before the page opened is not announced as news. "Waiting for your answer" goes once it is given.
- **Decided by:** Luzi asked for the test; details by Claude, open to review.

## D193. Dictation, and pages that load as their own outline

Two requests of Luzi's on 2026-12-26, for 0.11.0.

- **On this computer:** a speech model the person chose turns what they say into words. The sound goes from the page to the platform on the same machine and is kept nowhere. No account, no key, no cost. Browsers' own recognition was left out: it sends the voice to the browser's maker, and the desktop window does not have it.
- **The engine** is `sherpa-onnx-node` 2.0.4 (Apache-2.0, 24 MB on Windows), prebuilt, on the processor. It runs in a process of its own, which leaves five minutes after the last word: a model takes up to a gigabyte of memory, and a crash there ends nothing else.
- **The models** are four, at a fixed revision, each file with its published checksum (`server/speech-models.ts`): Parakeet v3 (recommended in French and English), Nemotron 3.5 (recommended in Arabic), Whisper Turbo, Moonshine Base. They are fetched from Hugging Face when the person asks, never before.
- **Cohere Transcribe 2 Nano is not offered yet.** It has the best published figures in the three languages, but the engine learnt to run it on 2026-12-12, three days after its last release. Found by running it. `docs/SPEECH.md` keeps its files and figures for that day.
- **The ratings come from published benchmarks,** as Luzi asked: a measure on one computer says little of another. `docs/SPEECH.md` says whose. A speed with no figure for a processor is marked as estimated.
- **A download** can be paused, cancelled and taken up again, also after the app was closed. A lost connection, or one silent for 30 seconds, is tried again after 2 s and then up to every 30 s. A damaged file is fetched again once. A full disk, a file that is gone and a disk that refuses each say so. One model at a time.
- **In the box:** the microphone becomes the stop button and back, as in Claude (Luzi). Phrases are cut at the pauses and heard one by one; the one being said is heard again about every second and shown greyer, since it can still change. Stopping never sends. Send pressed meanwhile takes the last words first. Escape drops it all.
- **The animation** is libraries.dev's Voice (`voice-glow` 0.5.0, MIT, free tier, already named in the brief), its dither look, chosen by Luzi from a picture. Its colours are ours, "Ember": terracotta, amber, gold, with the hues held still, as Luzi wants no rainbow. It is loaded at the first dictation only.
- **Skeletons** (`src/Skeletons.tsx`): each whole page loads as its own outline, with one light crossing the window, still under reduced motion, shown after 150 ms. The round loader stays in dialogs, small places and waits without a known shape. FrescoKit and Sinopis only; client back offices are as they were (Luzi).
- **The setup** has a dictation step that can be skipped, and its steps are centred in the space beside the list (Luzi).
- **Checked** in a real browser with a pretend engine and download source, in light, dark and Arabic. Parakeet v3 for real on 2026-12-26: installed in a minute, an English sentence spoken by Windows' own voice came back word for word, 5.3 s of sound in 0.4 s (4.6 s the first time, while the model loads), nothing written on silence. **Not checked yet:** the three other models, French and Arabic, a person's voice, and the microphone's permission in the desktop window.
- **Alternatives:** a cloud service (a key, a cost, the voice leaves); Whisper alone (slow on a processor); a model shipped with the app (it would weigh ten times more for people who never dictate).
- **Decided by:** Luzi (the features, the animation and its colours, the models' choice, the ratings from publications, the stop button, 0.11.0); details by Claude, open to review.

## D194. The tools check asks for Java 25

- **What:** the setup and Settings → This computer ask for Java 25 or later and install Temurin 25. They accepted Java 21 (D111, D114), while Spring Boot projects are built for 25 (D73), so a project could pass the check and then fail to build. This replaces "Java 21+" in both.
- **Installing over an older Java** uses `winget install`, never `upgrade`: each Java version is a package of its own.
- **The Java that counts** is the one projects start: `JAVA_HOME`'s when it is set, else the one on PATH. The check read PATH alone, so it could refuse a good Java or accept one the project would not use.
- **Known limit:** a `JAVA_HOME` left on an older Java keeps the check red after 25 is installed. It is the person's setting, so FrescoKit does not change it.
- **Alternatives:** building the projects for Java 21 (reopens D73, for no client that needs it).
- **Decided by:** the user asked for the fix; details by Claude, open to review.

## D195. Helpers and outputs beside the conversation

Batch A of `docs/PLAN-sinopis-activity.md`, for 0.12.0.

- **What:** the helpers (subagents) an AI starts show as a card in the conversation: their name or how many, how many are done, how long, a square for each. A workflow has a card of its own. A click opens the new Tasks panel: what is at work, what is finished, and each helper with what it was asked, its steps, its commands and its answer. Above the message box, how many are at work.
- **A helper's work is its own.** Its commands, files and words were mixed into the conversation's; they are now kept with the helper.
- **Commands** stay one quiet line. A click opens one in the panel with its whole output, search and copy. An output longer than 6,000 characters is kept whole in a file beside the conversation (5 MB at most), and goes with it.
- **Stop** ends one helper alone (Claude Code's `stop_task`); the AI is told and goes on. Codex has no such way, so it shows no button.
- **A helper left in the background** is waited for: Claude Code answers, then answers again once it has ended. Until then a message can still be sent.
- **Codex** says only that a helper was started. The rest is read from the helper's own session file; its task is encrypted there, so its name shows and not its task.
- **The panel** joins the browser and the files as one of the tabs that share a place. The terminal keeps its place under them (D118), so it can still be seen beside another.
- **Tried for real** on 2026-12-26, with Claude Code 2.1.353 and Codex 0.179.0 on a sample project: two helpers at once, and one each. Claude Code gives a helper's answer in its `SubagentHandback` call or in the notice of its end, and wraps it in notes to the AI elsewhere: the first two are used. **Not tried:** a real workflow, stopping a real helper, one left in the background.
- **Decided by:** Luzi (the plan and its four answers, 2026-12-26); the terminal's place and the details by Claude, open to review.

## D196. A project's activity in Sinopis

Batch B of `docs/PLAN-sinopis-activity.md`, for 0.12.0.

- **What:** a project's start page in Sinopis was nearly empty. It is now the project's activity, above the message box: what is at work and what waits for a review, the folder, branch, repository and variables, the instructions, memory and connectors, and what was used. In a conversation the same rows are a tab of the right panel, for that conversation: its copy, its tokens and its files.
- **"Instructions & memory" moved into it.** Each opens on itself. The header's button for it is gone, and Activity takes its place in a conversation.
- **Variables** are shown by name, never by value (D136).
- **Known limits:** a conversation shows the project's own branch: the AI's copy has none. What was used counts Sinopis's conversations, not the CLIs' own; archived ones are left out of the project's.
- **Alternatives:** a page of its own, or the panel only (the plan's question 1).
- **Decided by:** Luzi (the plan and its answers, 2026-12-26); the rows and their order by Claude, open to review.

## D197. A memory for every project, and instructions for everyone

Batch C of `docs/PLAN-sinopis-activity.md`, for 0.12.0.

- **A memory of every project** beside each project's own, read by both AIs in all of them. A note can move from one to the other.
- **An AI only proposes there.** It writes a `MEMORY FOR ALL:` line; the person keeps the note for all projects, for its project, or not at all. A wrong note there would reach everything. One refused is not asked again.
- **Instructions for everyone** are the project's `AGENTS.md`, to commit with it. Codex reads it by itself. Claude Code reads `CLAUDE.md`, so saving adds the line `@AGENTS.md` there when it is missing. Those "only for me" stay in Sinopis, as before (D115).
- **A template project's `CLAUDE.md` is never written:** it is core, and fingerprinted. Until it has that line, Sinopis tells Claude Code the text itself. The template now has the line, for new projects; existing ones are offered it as the upgrade to CLI 0.9.0.
- **Nothing is written over:** a save says which version it was typed over, and is refused when the file changed since. A link that leads out of the project is not followed.
- **Claude Code's own notes** (its `CLAUDE.md` and its memory of the project) are shown to read, never changed.
- **Known limits:** saving does not commit. A conversation whose AI has a copy already sees a new `AGENTS.md` only in its next copy. Codex keeps no notes to show.
- **Alternatives:** AIs writing freely in the shared memory; copying Claude's notes into Sinopis (the plan's questions 2 and 3).
- **Decided by:** Luzi (the plan and its answers, 2026-12-26); the words of the lines, the template's line and the details by Claude, open to review.

## D198. Chat, beside Code, and Studio

`docs/PLAN-sinopis-chat.md`, for 0.13.0.

- **One switch with three places:** Studio, Chat, Code, a line after Studio. "Projects", as a section, is now Studio; a project keeps its name. The name on top is FrescoKit's in Studio and Sinopis's in the two others. The words are never cut: the sidebar's smallest width goes from 200 to 216 px.
- **Chat has no project.** Its conversations are served by the same code as a project's, under a fixed identifier that no list of projects shows; the routes of a project that make no sense there answer 404.
- **A closed set of tools.** Claude Code has no commands, and its file tools are not allowed by name, which keeps them to the chat's folder. Codex has no commands either: its sandbox lets them read any file, and refuses a stricter rule on Windows. It writes with its patches, not even in the temporary folder, and is given in its message the texts it cannot open.
- **Artifacts, after Claude's desktop app:** the texts an AI leaves in the chat's folder. Each answer that changes one makes a version; so does the person's edit, or an earlier version brought back. They are kept apart from the AI's working copy. A page or a drawing shows in a frame with no origin and no network.
- **The Artifacts section follows Claude's**, from a picture the person asking gave: seven things to make, cards with a live view, kinds, search, sort, grid or list, folders, picking several. The seven tiles are miniatures of what they make, in the interface's greys with one muted tint each (`Miniatures.tsx`); blocks of plain colour, as in the picture, were tried and refused as cheap. Dashboards, designs and animations are pages an AI writes, not editors. Sharing, its tabs and view counts are not there: an artifact stays on this computer.
- **A memory of its own, filled by the AI** as the person talks, under topics; seen, changed, paused and emptied by the person; off for one chat. The rule of D197 does not change: in the memory of every project, an AI only proposes. Long numbers and passwords are refused by the platform, whatever the AI writes.
- **Past chats** are looked in with a small tool server that both AIs have. **Private chats** are in no list, search or memory, are not kept by the AI's program, and go when the person leaves them, or at the next start.
- **Continue in Code** makes a conversation in a project that knows what was said, with the artifacts attached to its first message. The chat stays.
- **Known limits:** Codex reads no PDF in a chat, has no skills there, and its picture viewer may open a picture whose exact path it knows. A page needs everything inside its file: no outside library. Spaces, research and writing styles are for a second version.
- **Alternatives:** two switches, one inside the other (two rows of tabs; people lose which one they are in); a free Codex in chats; artifacts as project files.
- **Decided by:** the switch, "Studio", and Claude's own chat as the model for artifacts and memory by the person asking (2026-12-27); the rest by Claude, open to review.

## D199. Real Word, PDF, PowerPoint and Excel files in Chat

For 0.13.0. Asked for a Word document, an AI of a chat wrote an RTF: it can only write texts there (D198).

- **The AI writes what the file says, the platform makes the file.** `report.docx.md` (Markdown with a few settings), `deck.pptx.json`, `budget.xlsx.json`, `leaflet.pdf.md` or `.pdf.html`. The person sees `report.docx` and never the text it is made from, but in Source. Versions, edits and both AIs work on it as on any text.
- **A file that cannot be made goes back to its AI at once,** twice at most: a wrong JSON, a formula that leads to itself, an RTF in place of a Word document. The conversation says Sinopis asked for a correction.
- **Shown as they are:** the Word document and the PDF are the very files, drawn in the panel; the slides and the sheets are drawn from what their files are made of, with the formula of the cell picked.
- **Export:** a document as Word, PDF, Markdown or a web page; a presentation as PowerPoint or PDF; a sheet as Excel, CSV or PDF; a page as HTML or PDF; a drawing as SVG, PNG or PDF. Google Docs, which Claude has, needs a Google account: left out.
- **PDF is printed by Edge or Chrome,** without a window and in a profile of its own. It writes Arabic as it should be. Without either, the app says so.
- **Attached Word, PowerPoint and Excel files are read:** their words go in the message. Pictures and layout do not.
- **Libraries, all free:** docx 9.21 (MIT), pptxgenjs 4.0 (MIT), marked 14 (MIT), fflate 0.8 (MIT), docx-preview 0.4 (Apache-2.0), pdfjs-dist 6.5 (Apache-2.0). Excel files are written here, `sheet.ts`: the usual library brings 22 MB for a few styles and formulas.
- **Known limits:** 24 kinds of formula are worked out in the app; any other is worked out by Excel as it opens. No charts in Excel, no merged cells, no animations in PowerPoint. A table of contents has its page numbers in Word once it is updated there, and none in the PDF.
- **Alternatives:** letting the AI run a program that writes the file, as Claude does in its own cloud: here it would run on the person's computer; converting with Word itself: it is not on every computer.
- **Decided by:** the need by the person asking (2026-12-27); the rest by Claude, open to review.

## D200. Every artifact as HTML and Markdown too, and what reaches a project from a chat

For 0.13.0. The person asked that Export hold more formats, "such as HTML too and markdown", and that the features of Chat not yet tried be tried.

- **Export, now:** a document or a Word document as Word, PDF, HTML, Markdown; a PDF the same, or without Word when it is a designed page; a presentation as PowerPoint, PDF, HTML, Markdown; a sheet or a table as Excel, CSV, PDF, HTML, Markdown; a page as HTML, PDF, Markdown; a drawing as SVG, PNG, PDF, HTML. Code stays its own file.
- **Each file stands by itself.** The HTML has its look and its pictures inside. The Markdown has its pictures inside and its title at the top, without the settings only this app reads. Slides become headings, a chart becomes the table of its figures, the speaker's notes a comment; a sheet has its results, not its formulas.
- **HTML and Markdown are made anew each time**, the slower files are still kept once made.
- **Continue in Code attaches the real file** (`budget.xlsx`) and its words beside it (`budget.md`), so the AI can read it and put it in the project. Before, it attached `budget.xlsx.json`, which the person never sees elsewhere. The last changed first, 20 files at most, as a message takes.
- **What came from a chat says "Said in Chat"**, not "Done outside Sinopis", and the AI is told the same.
- **Libraries:** turndown 7.2 and turndown-plugin-gfm 1.0 (MIT), for a page to Markdown.
- **Known limits:** a page keeps its words in Markdown, not its look; one its script draws may keep only its title.
- **Alternatives:** Word from a designed page (it would lose its design); Markdown for a drawing or for code (nothing to gain).
- **Decided by:** the formats by the person asking (2026-12-27); the rest by Claude, open to review.

## D201. An attached file opens before it is sent

For 0.13.0. The person asked to tap anything attached in the message box and see what will be sent, whatever its type. Only a pasted text opened there; a picture did once sent.

- **Every card opens its file full screen,** in Chat and in Code, before it is sent and after. Closing it leaves it attached. Its bar has the name, the size and Download.
- **Shown as they are:** pictures (SVG too), PDF, Word, PowerPoint, Excel (sheets, formats, formulas), CSV, Markdown, web pages, text, code, sound and film the browser plays. **An archive** lists its files. **RTF and LibreOffice files** show their words, and say so.
- **What cannot be shown says so** and can be downloaded: the Word, Excel and PowerPoint files of before 2007, HEIC and TIFF pictures, programs.
- **Safe to look at:** the platform gives the bytes, never a page of its own address; a web page is in a frame with no origin and no network, an SVG is a picture, a presentation asks nothing of the network, and only links to sites open, in a new tab. This holds for the documents a chat makes too.
- **Libraries:** @aiden0z/pptx-renderer 1.4 (Apache-2.0) draws attached presentations; it brings echarts (Apache-2.0), jszip (MIT) and mtx-decompressor (MPL-2.0, unchanged). It loads only when a presentation is opened. Excel files are read here, `read-files.ts`.
- **Known limits:** 1,000 rows and 200 columns of a sheet, the others counted; no merged cells, colours or charts of Excel; a web page without what it takes from the network; the first 2 million characters of a text.
- **Alternatives:** only the words of an Office file, as the AI gets them (not what the person attached); opening it with the computer's own program (a file from anyone would run there).
- **Decided by:** the need by the person asking (2026-12-27); the rest by Claude, open to review.

## D202. Safety, and work never lost

For 0.13.0. The first group of `docs/AUDIT-harness-2026-12-27.md` (1 to 8, and 13), chosen by the person asking. The faults were found by reading; the first was then reproduced with the real Claude Code.

- **Claude's file tools stay in its copy.** They were allowed by name, so everywhere: Claude Code 2.1.353 wrote in a folder beside its own without a question. Now `blockWritesOutsideWorkingDirectories` refuses it (Claude Code 2.1.314 and later) and no file tool is allowed by name, which makes an older one ask. Reading outside asks the person, but for the files of their skills, each where it really is (an installed skill is often a link). Full access keeps both. **Commands are apart:** they still run where they like.
- **Read only is read only:** a command that may write asks first, instead of running because commands are on. A list of allowed commands still applies.
- **A key for each run.** The AIs' own tools held the platform's token, which opens everything. They now have a key for one run, good for the one address they call and for their own conversation, gone when the run ends.
- **The permission menu says what happens.** "Edit files" said it asked before risky commands; it does not. Connectors say they are for the whole project. Whether "Edit files" should ask for commands it does not know was left open then: it does since D204.
- **Compact keeps the whole conversation.** It summed up the last 12,000 characters and dropped both AIs' sessions. Claude now compacts its own session and goes on in it; its summary serves Codex when it saw every turn. Otherwise all that was said is summed up, part by part. A past chat is read by pages, from its beginning if asked.
- **A file that cannot be read is not an empty one.** Reading is tried again for two seconds, then fails, and nothing is saved over it. A damaged file is set aside; the project list and the runs' records go back to their last good copy. A save is on the disk before it takes the old one's place.
- **"Git cannot say" is not "nothing changed".** The copy stays, and the conversation says so. New files git could not take in, for a lock a stopped command left, are listed all the same. Clean up removes nothing while a conversation cannot be read.
- **Codex's pictures** come from this run's threads alone.
- **Closing the app asks** when an AI is at work, and so does installing an update, once it is downloaded. The server answers once all has stopped, and only then does the app end it. A page that does not answer in four seconds no longer holds the window. Closing the main window ends the app, previews included.
- **Discard and Delete ask first.** There is no undo: a copy kept for one would hold the folder the next request needs.
- **Alternatives:** a guard in our own approve tool (it is not asked for what is already allowed); a backup of every memory (what the person deleted would stay in it).
- **Known limits:** a real update was not tried, as none is published. A name such as `nul`, which Windows refuses, is never offered.
- **Decided by:** the group by the person asking (2026-12-27); the rest by Claude, open to review.

## D203. The window's own bar, tabs beside the conversation, and a sidebar that goes completely

For 0.13.0. The person asked for the layout of Claude's desktop app, from two pictures of it: no Windows title bar, what stands beside the conversation opened as tabs, and no strip left of a closed sidebar. The drawing was agreed before it was built.

- **One bar.** The system's title bar is off (`decorations(false)`). Each page's header is the bar: at its start the menu, the sidebar's button, back and forward; at its end, in the desktop app, minimize, maximize and close. An empty part moves the window, a double click fills the screen. They are drawn once, over the page, which leaves them room (`--bar-start`, `--bar-end`), so nothing jumps between screens. In a browser it is the same without the window's buttons.
- **If the page is not there** (it could not start, or its server stopped) the system's bar comes back: a window can always be moved and closed.
- **The right panel is tabs** (replaces the stacked panes of D118 and the switch of D188): Browser, Files, Terminal, Side chat, Background tasks, Changes, Activity. Its button opens the choice, then hides and shows the panel; + opens another. Several browsers, terminals and side chats; one of the others. Hidden or behind, each goes on. Tabs and their terminals are there again after a reload. A terminal ends with its tab.
- **The AI's browser** is one tab, from its first command until that tab closes, whatever the person looks at. It comes in front when the AI begins to look, unless the person is busy in the panel or the window is narrow; behind, it keeps its size, so the AI still sees the page.
- **Each project has its own tabs.** In a narrow window the panel is all there is, so another conversation, or a question from its AI, puts it aside.
- **Ticks are kept** in Changes when the AI goes on, and nothing can be applied or discarded meanwhile.
- **Changes** are reviewed in a tab, beside the conversation, which stays in view. Before, the review took its place.
- **The sidebar closed is gone whole** (replaces the icon rail). The pointer at the window's edge brings it over the page; it goes when the pointer leaves. Its button keeps it open. Closed, it is out of the keyboard's way.
- **Side chat:** a question beside the work, to either AI, read only, gone with its tab. Claude goes on from a copy of the conversation's session (`--fork-session`), with all it read and did, while the conversation may be at work; Codex is told what was said. What happened in the conversation since is told with each question. Its sessions are removed from where the AIs keep them when the tab closes. An answer can be put in the message box.
- **Kept from before:** Studio, Chat and Code stay as words in the sidebar (D198), not icons as in Claude. The place's name above them is gone, as the bar's buttons are there.
- **Tried** in the desktop window (a debug build) and in the browser, in dark, light and Arabic, from 390 to 1440 px, and a side chat with the real Claude Code while it wrote a long file.
- **Known limits:** Windows 11's layout menu on the maximize button does not show, as the button is ours. A page opened in its own window keeps the system's bar. With the same project open in two windows, the last one to change its tabs is what is kept: a terminal opened in the other may have to be stopped by closing the app.
- **Alternatives:** Tauri's title bar overlay (macOS only); a library of dock layouts (a second look beside ours, for one row of tabs).
- **Decided by:** the layout by the person asking (2026-12-28); the rest by Claude, open to review.

## D204. "Edit files" asks before a command it does not know

For 0.13.0. Changes D136, where an empty list of allowed commands meant any command. The person asking said yes on 2026-12-28.

- **In Edit files, Claude asks** before any command the project does not allow, in the conversation, with the command in full. Allowed: the project's list, and its own check and setup commands. What only reads, and simple file commands inside the copy (`rm old.txt`), Claude Code lets through by itself: they are edits of the copy, seen in the review.
- **"Always allow in this project"** is on the card when the command is one worth allowing for good: it keeps its start (`npm install`, `npm run lint`, `npx vitest`) in the project's list, in Sinopis's settings, where it can be removed. It counts at once, in the answer under way too.
- **What is kept is what was asked,** not all its tool can do: `npx wrangler dev` does not allow `npx wrangler deploy`. A tool that only checks is kept by its name.
- **Only once or no** for the rest: what deletes, downloads, publishes or deploys, an inline script (`node -e`), a redirection, a substitution, a file outside the project.
- **A yes given by FrescoKit itself** (`server/allowed.ts`, for what was allowed since the run began) needs a plain chain of allowed commands. What is not understood for certain is asked.
- **Auto-fix** works with nobody there: what would be asked is refused at once, and the AI says what it could not run. The project's check command is the way to let it test. Once the person writes to it, it asks them again.
- **Read only and a plan** use the project's list alone, not its check and setup commands, which write (D202).
- **Unchanged:** Codex cannot ask (`codex exec`), and runs its commands in its sandbox. Auto: Claude Code checks each command itself. Full access: nothing is asked. A project that had a list keeps it.
- **Alternatives:** Auto by default (its check costs a model call for each command, and it asks nothing); a list of our own of safe commands for every project (what `npm test` runs is the project's to say).
- **Decided by:** the person asking (2026-12-28); what is worth allowing for good by Claude, open to review.

## D205. Honest and steady: what failed and why, news everywhere, nothing left out without a word

For 0.13.0. The second group of `docs/AUDIT-harness-2026-12-27.md` (9 to 12, 14 to 16), found by reading the code.

- **A failure says why.** The CLI's own sentence about its error is read, never what the AI says: no network, overloaded, signed out, conversation too long, model not available. An unknown cause shows that sentence as it is. The turn keeps it. Tried with both real CLIs with no network, signed out, and with a model that does not exist.
- **Try again** is on the last request that failed, with the same AI or the other. The request is kept whole, as for a usage limit (D154), in a field of its own. Nothing starts without a click, and nothing is offered after the person's own Stop.
- **A failed turn no longer drops the AI's session** (changes D141): it knows more than the conversation as text. It goes when it is likely the cause: too long, or two failures in a row for no known reason.
- **A cut Codex gets over** is no failure once it ends its turn.
- **A hand-over to an AI that cannot start** left the conversation busy until FrescoKit was restarted. Whatever ends a request now frees it.
- **One connection for a conversation at work.** Each visit left one open, and a browser keeps six. It closes on leaving and opens again on coming back. A message that waits for Codex's step is kept meanwhile, and is back in the box if that step never let it run.
- **News is the shell's** (`News.tsx`), not the sidebar's: Studio, Chat and Code hear of every conversation, and how it ended. With notifications on, it looks also while the window is hidden. It alone asks for the lists.
- **When its server ends by itself, the desktop app starts it again** (`watch.rs`): on the same port with the same token, so the page only loads again and keeps its place. Twice in ten minutes at most; then the splash says it stopped, with its last lines, Restart and the log. Never when the app closes, nor after a stop that was asked (the server says so first), so an update never finds its files held.
- **Its log** is in `~/.frescokit/logs`, 2 MB at most. Secrets are hidden by their known shapes, which cannot promise that none ever gets in.
- **A port that is taken** made the server print its address all the same, and the app would have opened another program's page with the token. It fails now.
- **Unread marks:** a conversation that ended something since it was opened, one that did not finish, and a dot on Chat or Code. Kept in this browser. What it had when first met counts as seen.
- **100 files in a message** instead of the last 12 without a word. What is left out or fails is named, and one failure does not stop the others. Codex is shown the first 20 pictures: they go on its command line, which Windows keeps short. A message sent before its files are up waits for them, and stays if the person writes again or a file fails.
- **What is typed in an artifact is kept** for this visit when it is closed, and says so. Once the AI made a newer version, that one shows, with the text to copy or drop.
- **Apply says what it would lose:** what is not ticked goes with the copy, so it asks first. A change of `core/` starts unticked, so it asks each time there is one.
- **Undo is all or nothing,** as Apply, and one cut short goes on.
- **Usage counts Codex's compressed sessions.**
- **Claude's to-do list:** `CLAUDE_CODE_ENABLE_TASKS=0` gives it the one tool the page reads, in place of four newer ones. Tried with Claude Code: without it, Opus and Sonnet 5 have no list at all.
- **Compact and the first start of the AI's version can be stopped** where they were started.
- **Clean up keeps the files of messages not sent yet:** their browser says which. Another browser's are not known, and keep a day as before.
- **Faster:** past answers are not drawn again at each word; the changes of a run are read with one diff for all files, without holding the server; a conversation is read again for the list only when its file changed; a job's output goes ten minutes after its end.
- **Smaller:** the time worked counts from the request; the grid of a picture shows only when one is asked for, and never for Claude, which makes none; colours for HTML, CSS, Java, PHP and Python; Copy on the person's messages; the context gauge is named; the red buttons of a question are readable (4.1 to 5.6 at least, 4.5 asked). In Arabic, a pull request and a commit have one word each, which "install" no longer shares.
- **Alternatives:** trying again by itself (it spends the person's subscription without a word); unread marks kept by the platform (drafts are the browser's too); keeping what is not ticked for later (the copy starts from the project, and Undo would then take files from under it).
- **Not done:** the AI's deletions and renames did not reach the project (D70): they do since D206. After a crash, a project's server or database left running is not stopped.
- **Known limits:** a turn cut by a restart has no Try again, and a message that waited for Codex then is not back in the box: it shows under the turn. A server that hangs without ending is not seen. The splash follows Windows' language, not the app's. Two or three tabs on projects at work can still reach the six connections. A server from before says only that a conversation is done.
- **Decided by:** the group by the person asking (2026-12-28); the rest by Claude, open to review.

## D206. The AI's deletions and renames reach the project, each ticked

For 0.13.0. Changes D70, where deletions were listed and never applied: a renamed file was in the project twice. The person asking said yes on 2026-12-28.

- **A deletion is in the review, unticked,** with what a tick does under it. Ticked, Apply deletes the file. A rename is its two halves: the new file is ticked, the old one waits. Left unticked, Apply says what goes with the copy, as for any other change (D205).
- **A tick is for one thing.** A yes to a change is not kept for its deletion, which can come with a later answer. The page names deletions apart from the rest, so an older page left open deletes nothing.
- **It goes as a change does (D129).** Only the file as the copy had it: one the person changed meanwhile is a clash, named, and nothing is written unless they say so. All or nothing. Folders it leaves empty go too, as with git.
- **Undo brings it back,** unless a new file is there by then.
- **Commit takes it** (D148), unless the file held changes of the person's that were not committed: it is left out, and named.
- **When git does not have the file,** only that Undo does, and the next Apply takes its place: said first, with the files' names.
- **If a file cannot go back** after an Apply that failed, it is kept in `~/.frescokit/rescued`, and the message says where.
- **Never:** a link, or a file behind one, even inside the project (it would take a file that was not shown), looked at again when it is applied; two names that are one file here, unless both are ticked; `.env`, `node_modules` and the like. A name that only changes its letters' case is no deletion: on Windows it is one file.
- **A pull request still takes none** (D179) and names them. On a conversation that carries one on, they cannot be ticked. What Auto-fix sends by itself never holds one.
- **The AI is told** what was deleted, and that a file whose deletion was left out is still there.
- **The modules index** is made again after Apply; Undo and Commit now know it, or a deleted module could not come back.
- **Known limits:** deleting the conversation ends its Undo. Stopping the computer in the instant between the deletion and the saving of its Undo was not covered.
- **Alternatives:** ticked at first, like the rest (a deletion is the one change that takes work away); a rename as one line (git only guesses them).
- **Decided by:** the person asking (2026-12-28), on Claude's proposal; the rest by Claude, open to review.

## D207. Daily comfort: what waits, going on after a cut, warnings, and Chat's own instructions, names, questions and sources

For 0.13.0. The third group of `docs/AUDIT-harness-2026-12-27.md` (22, 23, 26, 29 to 34), asked for on 2026-12-28.

- **Continue after a cut.** The request is kept from its start (`asked`), not only when it fails. When FrescoKit closes, dies or updates in the middle, the turn says so and has Continue, in the same folder, with what was done and what the person had added meanwhile. Nothing starts without a click (D154). The person's own Stop stays a Stop.
- **Waiting for you:** a row under Studio, Chat and Code, only while something waits: questions, requests that did not end, changes to review, then pull requests. A line opens the conversation and decides nothing. A failure leaves the list once its conversation is opened, or the list would never be empty.
- **A pull request is there** only when its watch went off for a reason to look at. The platform does not know of others, and does not ask GitHub for this.
- **Keyboard:** Ctrl+K finds any conversation by its name or its project's, and shows what waits before anything is typed. Ctrl+. goes to the next that waits. Nothing shown moves for it.
- **Warnings,** one line under the message box, only from what the AI's program says: Claude's sign-in within three days of its end, a limit from 90%, and, for who picked Auto, a Claude Code before 2.1.345 (Anthropic: from 16 February 2027 older ones may lose Auto). While Claude's service does not answer, the turn at work says which try it is at. Codex says none of the first, third and last.
- **Refused actions** are listed under the answer, folded, with the reason when the CLI gave one. The person's own no is not in it.
- **An answer that ended well is no failure** because Auto could not look at one action: Claude Code marks it as an error, which D205 would have shown as one (`CLAUDE_CODE_DISABLE_UNCHECKED_ACTIONS_ERROR`).
- **Your instructions for every chat,** beside the memory, for both AIs. Not in private chats. They are no memory: pausing or emptying it leaves them. A project keeps its own.
- **Conversations are named by their AI** after their subject, with a line of its first answer, as it proposes what comes next (D180): no other request. A name given by a person stays. Private chats keep their first words. The rule goes with the context, once, so a resumed session is still sent the request alone (D141).
- **Questions with buttons in Chat,** with the tool Code has, and that tool alone. Its key opens nothing else.
- **Sources beside sentences:** a link between a sentence that ended and the next, to a page the AI really opened or found, shows as a small mark with the page's title. Any other link stays a link. The mark says that the page was seen, not that it proves the sentence.
- **"This page has an error: Fix":** a page of an artifact says what went wrong in it, and Fix sends that to the AI. The page is not trusted: its words are cut, quoted and told apart from an instruction, and nothing is sent without a click.
- **Alternatives:** a small model to name conversations (another process and another bill, knowing less); a button to answer from the list (a decision without its context); a mark on every link (it would vouch for pages nobody opened).
- **Known limits:** a turn begun by a version before this one has no Continue. A page that freezes, or is wrong without an error, is not seen. A busy service could only be tried with a stand-in.
- **Decided by:** the group by the person asking; the rest by Claude, open to review.

## D208. Codex live, and messages that wait

For 0.13.0. The first step of the fourth group of `docs/AUDIT-harness-2026-12-27.md` (17 and 19), asked for on 2026-12-28 ("Run all of stage 4").

- **Codex through `codex app-server`,** the protocol of its own apps, in place of `codex exec` (`server/codex-live.ts`), from 0.179: its words as it writes them, a message read while it works, and a real question before a command. Tried first with the person's subscription.
- **A translator, not a second way of everything.** What it says is turned into the lines of `codex exec --json`, and the command line of `exec` into its settings. The review, the usage, the limits, the helpers and the sessions are the same code for both.
- **The older way stays.** OpenAI calls the protocol experimental. When it does not start (an older Codex, an unknown message, 30 seconds), the same request goes through `codex exec`, nothing having been asked yet, and it is tried again an hour later.
- **"Edit files" asks for Codex too** (completes D204): `untrusted`, with the project's allowed commands and its own scripts answered yes. **A command allowed this way runs outside Codex's sandbox,** as Claude Code's do. In Auto and Full access nothing changes: it asks nothing.
- **A yes counts only for what is shown:** the computer's own shells, run in the copy. In another folder it is always asked, with the folder, and never for good. What Codex would type in a program at work is refused: it does not say what.
- **Reading is no question.** On Windows Codex reads through PowerShell and would ask before every file. Lines that only show files of its folder are allowed (`onlyReads`): a short list of commands and of their options, word by word. Anything else is asked. A list of what to refuse was tried first, and the review got past it with quotes inside a word, tabs and paths glued to an option.
- **Nothing is written outside its copy.** An approved patch may write anywhere, which was seen when it was tried. A patch is allowed only when each of its files is in the copy, links followed, and none is git's or Codex's own settings, which would run something later. It is refused without a question.
- **Its folder is never trusted.** Without a word, the protocol marks a folder as trusted for good in the person's own settings, and then runs the servers a project sets for Codex, unasked. Seen with the real one: a trap of that kind went off. Every folder is said to be untrusted for the run.
- **The person's own Codex setup stays out,** as before (D114). The protocol has no switch for it: it is read, then its connectors, plugins, notifications, model and speed are set aside for the run. With a setting not known here (another provider), the older way is used.
- **Messages that wait** (19): Ctrl+Enter, or the clock beside the microphone, keeps a message for when the AI is done. Enter still sends it at once (D116), now to both AIs. The list above the box: send now, change, remove. Each is a whole request, with the model, the permission and the plan picked when it was written. When the work ends well, the first is the next request. When it fails or is stopped, they are back in the box (D140); after a plan too, which waits for the person's word. The server keeps them with the conversation, so a restart loses nothing.
- **Alternatives:** Codex's `on-request`, which asks only to leave its sandbox: fewer questions, but an unknown command would run without one, unlike Claude's. Waiting by default, as Codex's app: it would change what Enter does today.
- **Decided by:** the group and the question before unknown commands by the person asking; the rest by Claude, open to review.

## D209. Work until the project's checks pass

For 0.13.0. The second step of the fourth group (20), asked for on 2026-12-28.

- **A switch in the + menu,** where the project has a check command and lets the AI run commands. It stays on for the conversation until it is switched off, and stands beside the + meanwhile.
- **The platform runs the checks,** in the AI's copy, once the AI is done and every hand-over with it. What fails goes back to it as a turn of its own, three times at most. The answer says how it went.
- **It stops before that** when a try changed nothing and they still fail, when the copy lacks its packages, or when the checks take too long: the AI cannot help there.
- **What the checks print is output, not an instruction:** quoted, cut, and told apart. The AI is told never to pass a check by removing or loosening it.
- **Alternatives:** leaving the AI to run them, as today, which it may forget or misreport; no limit, which could use up a subscription alone.
- **Decided by:** three tries and then the review, from the audit the person chose from; the rest by Claude, open to review.

## D210. The desktop app beside the clock

For 0.13.0. The third step (21).

- **Off until the person turns it on** (Settings, "Keep running when the window is closed"). Then the × hides the window and an icon stands beside the clock: a click brings the window back, a right click has Open and Quit.
- **Everything goes on:** the server, the AIs at work, the notifications. The icon is there only while the window is hidden.
- **Quit asks as the × did** when an AI is at work (D202); the window comes back only for that question. A page that hangs does not keep the app open.
- **When the server stops for good** while the window is hidden, the window comes back and says so (D205).
- **Decided by:** off by default by the person; the rest by Claude, open to review.

## D211. Passwords and keys in a private card

For 0.13.0. The fourth step (24).

- **The AI asks for one with a tool of its own,** `ask_secret`: a name and a reason. The person types it in a card. It becomes a variable of the project (D136), and the AI is told its name only. Where the platform itself gives the AI what a command printed (the checks, its version), the values are replaced by their names.
- **A key found in a message** can be kept the same way: its name takes its place in the text, which the person still sends.
- **What it does not do:** hide the value from the AI's commands, which run with the variable. The card and the messages say so. The commands of the request at work do not have it yet; those of the next do.
- **Not in Chat,** which has no project and no commands.
- **Decided by:** Claude, open to review.

## D212. A client's look in what a chat makes

For 0.13.0. The fifth step (28).

- **A chat, or a space, takes the look of a client project:** the main colour, the other colours, the font and the logo of its Brand tab (`server/client-look.ts`).
- **As it is when picked,** and kept with the chat: a document stays as it was made when the brand changes. Picking it again takes the new one.
- **Defaults, never over what a text says.** Word, PDF and slides take the colour and the font where the AI wrote none, sheets the colour. A light colour is darkened where white words stand on it, to stay readable.
- **The logo is a picture the AI places by its name,** in a document, a slide or a page. A drawing (SVG) is made into a picture once, by the browser that prints; with none, the look goes on without a logo.
- **The font is named, not carried:** on a computer without it, Word shows another.
- **Only template projects** have a Brand tab, so only they are offered.
- **Decided by:** Claude, open to review.

## D213. Spaces

For 0.13.0. The sixth step (27).

- **A client's or a subject's chats together,** with their instructions, up to twenty files, a memory of their own and a client's look. In the sidebar, under Chat.
- **What is said in a space stays there.** Its chats read and fill its own memory, not the person's, and find each other but no other chat. Chats outside do not find those inside. The person's own instructions still go everywhere.
- **A chat can be moved** in or out: from its next answer it knows what is shared where it is. A private chat stays out.
- **Deleting a space keeps its chats,** outside any. Its instructions, memory and list of files go.
- **Alternatives:** the person's memory in every space, simpler, but one client's facts would show in another's documents.
- **Decided by:** Claude, open to review.

## D214. The AI looks at its own work

For 0.13.0. The last step (25).

- **`project_try`** runs what the AI's copy holds now, as "Try this version" does (D151), and opens it in Sinopis's browser. The AI is told to look, at a phone's width too, before it says that something visible is done.
- **The person says yes first, once for each message,** but with full access: what the AI wrote runs outside any sandbox, before anyone read it. With nobody there it is refused.
- **With the limits of "Try this version":** one version at a time, and another conversation's is never ended for it; a template project runs on a copy of its database, never on one online, nor while the project itself runs.
- **What the AI writes while its version runs is its own.** The server's files were told apart by when they were written, which would have left the AI's later work out of the review.
- **The version stays on** after the answer, for the person to look at too.
- **Decided by:** Claude, open to review.

## D215. FrescoKit becomes Cræftware

Asked for by Luzi on 2026-12-28, with the name and the choices marked "Luzi" below. Older entries keep the old name.

- **The name (Luzi):** Cræftware on screen, in the three languages, in Latin letters in Arabic too. Craeftware where "æ" is not safe: the installer and its file, the folder, the Start menu, Windows' list of apps, the program's log.
- **What keeps the old name (Luzi):** the `@frescokit/*` packages, the CLI and the `FRESCOKIT_*` variables; `~/.frescokit`, the browser's keys and the databases; the identifier `dev.frescokit.platform`, the updater's key and address; the repository; client projects and their back offices. So nothing saved moves, and an old app still finds its updates. The program stays `frescokit.exe`, `~/FrescoKit/clients` stays the default folder, and the CLI's own messages stay as they were.
- **The template and the core lose their name on screen:** "From the template", "Part of the core". Client files say FrescoKit, so "Cræftware core" would name something that is nowhere in them. The core's version is its own line, "Core 0.9.0", no longer shown as the app's; the desktop app shows its real version beside it.
- **The mark (Luzi, among four):** the æ of the name as a printer's letter, redrawn with straight cuts: one heavy even stroke, the bar of the e inlaid in terracotta. Flat, in the two colours of D95, never mirrored. It has a second drawing for 24 px and under (`Logo.tsx`, `small`). The bar being cut is the loading sign of the splash and the welcome, in place of D114's four tiles; still under reduced motion.
- **The drawn name (Luzi):** JSL Blackletter by Jeffrey S. Lee, after an English typeface printed in 1580. For the name alone, where it stands large: the splash, the setup, About. In a sentence or under 20 px it is not readable, so the name is text there. This is the one exception to D95's single font.
- **The font is not in the app:** its terms do not allow it in a commercial package without the author's word. Only the nine letters are, as shapes (`Wordmark.tsx`, `desktop/splash/index.html`). **To do before a release:** ask the author.
- **An old installation is updated where it is** (`desktop/src-tauri/nsis/hooks.nsh`). Tauri's installer finds an app by its name: with the new name alone, an update would have installed a second copy, and left the old shortcuts opening the old version. The step uses the old folder, renames the shortcuts that open it, and takes the old line out of Windows' list. A shortcut pinned to the taskbar keeps its old label.
- **Tried with real installers** (trial builds: another key, address, identifier and home folder): updated from inside the old app, installed silently over it, installed on its own, uninstalled. Same folder, one line in Windows' list, both shortcuts renamed, 91 saved files unchanged, language and theme kept.
- **Arabic in the tray's menu:** Windows lays it out from left to right, so each Arabic line carries its own direction (`Closing.tsx`).
- **Alternatives:** keep the Windows name FrescoKit, safe but two names for one app; rename everything, which would break the updates, what is saved and every client project.

## D216. The platform's text is in Texturina

Asked for by Luzi on 2026-12-29: a beautiful, easily read font in the spirit of the name's letters. Changes D95 for the platform.

- **Texturina** (Luzi, among four shown in the app), by Guillermo Torres for Omnibus-Type, SIL OFL 1.1: drawn from blackletter, with broken and softened curves, and a drawing of its own for small sizes. In place of Geist, in the whole platform.
- **Unchanged:** Geist Mono for versions, paths, shortcuts and code; IBM Plex Sans Arabic for Arabic; the name's own letters (D215). Client back offices keep Geist or the font of their brand.
- **Two corrections** (`apps/platform/src/fonts.css`): its box put the text lower than its icons, so it has Geist's; its small letters are 4 % larger, as tall as Geist's. Its figures are lining ones, as tables and versions need.
- **Its licence is in the built app** (`licences/fonts.txt`), with those of the two others, and its credit in Settings, About.
- **Alternatives:** Grenze, closer to the logo but dense in long text; Piazzolla and Alegreya Sans, very readable but far from the logo.

## D217. The repository is Craeftware, and its history names no client

Asked for by Luzi on 2026-12-29.

- **The repository** is `DiaeEddineJamal/Craeftware`, in place of FrescoKit, and the app looks for its updates there. Changes D215 for these two only: packages, CLI, variables, saved data and the app's identifier keep their names.
- **The history was rewritten:** the names of clients and links to their repositories are gone from every version, commit message and tag. The site the engine was lifted from is called "Legacy". Every commit has a new number, so a copy cloned before must be cloned again.
- **Public (Luzi, 2026-12-29),** so the app reads its updates without signing in (left open in D111). It is a new repository with only the rewritten history: GitHub keeps the old commits of a repository, and its pull requests, even after a rewrite. The old one is `FrescoKit-archive`, private, whole.
- **Considered:** a separate public repository for the releases alone (Luzi wants one place for code and releases); making the old one public (the names would show).
- **The import command** is now `frescokit import --from-legacy-engine`, with `LEGACY_BACKEND_DIR` for its test.
- **The core stays as it was.**

## D218. The code is Craeftware too

Asked for by Luzi on 2026-12-29 ("we should no longer use FrescoKit"). Ends what D215 kept under the old name.

- **Renamed:** the packages (`@craeftware/*`), the command, the `CRAEFTWARE_*` settings, `~/.craeftware`, `craeftware.exe`, the identifier `dev.craeftware.platform`, the Java packages, the projects' workflow, comments and living documents.
- **What people have is carried over:** `~/.frescokit` moves once, and a link stays under the old name, since working copies and conversations keep whole addresses (`homeIn`, and `old_names.rs` before it in the desktop app); the window's own data moves too; `FRESCOKIT_*` settings still count; the installer stops, replaces and removes `frescokit.exe`, with its shortcuts.
- **Client projects:** the next upgrade gives them the new names, in `custom/` as well: the one exception to "never touch custom/", for the imports only, listed before anything changes. Until then they show and run as before; their modules cannot be generated again.
- **Kept:** the `frescokit_migrations` table and the local database's user, which nobody sees: renamed, the version before could no longer start on the same database, nor open the local one. The signing key's file. Browser keys starting with `fk-`. Past decisions, plans and changelog entries, which tell what was true then.

## D219. A new installation shows the onboarding

Asked for by Luzi on 2026-12-30: 0.13.0, freshly installed, opened on the dashboard, with a FrescoKit folder suggested. Both came from the settings kept from before.

- **The installer leaves a mark** (`installed.txt`, beside the app) when a person runs it. The app shows its onboarding once for each mark, with what was chosen before already in it. Nothing kept is lost.
- **An update from the app leaves the mark alone** (`/UPDATE`), and shows no onboarding.
- **The folder suggested before, `FrescoKit/clients`, becomes `Craeftware/clients`,** when it was the suggested one. A folder somebody chose stays. No project moves: each is kept by its whole address.
- **Considered:** removing the kept settings on uninstall (projects and conversations would go from the lists); the onboarding at each new version (in the way of updates).
