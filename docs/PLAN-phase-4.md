# Plan: phase 4 (the back office on the brief's libraries, then core / custom)

Status: **in progress** (questions answered 2026-12-18, D36–D42). Part A done: steps 1–5, 7 and 8; step 6 replaced by keeping beUI lists (D37, Luzi 2026-12-18). Part B next.

Based on FrescoKit at `fd1df34` (phase 3 pushed, CI green).

Phase 4 has two parts:

- **Part A (first, from your review of D35):** the back office's components come from the libraries of BRIEF §4.5 (beUI, ReUI, Bencho, libraries.dev, beautifului), not from stock shadcn. Dark mode moves to `#191919`.
- **Part B (the roadmap's phase 4, BRIEF §2.2):** client projects split into a `core/` FrescoKit owns and a `custom/` the client owns, hooks for client quirks, a fingerprint manifest checked before every commit and in CI, and a generated `CLAUDE.md`.

---

## 1. What the investigation found

### The libraries, checked in their registries on 2026-12-18

- **ReUI** (MIT) has **no basic components of its own.** Its 82 free UI items are higher-level: data grid, filters, tree, sortable, stepper, timeline, date selector, colour picker, number and phone fields, scrollspy, autocomplete, code block, badge, alert, rating, kanban, event calendar, gantt.
  - They are built on **stock shadcn primitives**: the data grid needs shadcn's button, checkbox, dropdown menu, input, popover, select and skeleton; the colour picker needs popover, button and dropdown; the date selector needs calendar, button, tabs and scroll area.
  - The "sidebar, tabs, resizable, command" that BRIEF §4.5 lists under ReUI are stock shadcn components, which ReUI's site shows.
  - Its 1,952 blocks include 79 paid ones (not used).
- **beUI** (MIT, © 2026 Saurabh Chauhan) **does have the basic components**: button, input, select, combobox, multi-select, checkbox, radio, switch, tabs, tooltip, popover, dropdown and context menus, drawer, bottom sheet, two modals, alert, toast stack, command palette, sidebar, breadcrumb, table, file tree, date-range and colour pickers, range slider, pagination, accordion, avatar group, animated badge, loader, copy button, code block, file diff.
  - They are built on `motion` (Framer Motion's successor), with **no accessibility library underneath** (no Radix or Base UI).
  - **88 of its 245 items import Lucide**, which our rules forbid.
  - It has **no** textarea, dialog for confirmations, side sheet, label, separator, skeleton, keyboard key or scroll area.
- **Bencho**'s 8 free blocks (search, action node, palette, label input, checklist, context meter, slide to confirm, toast stack) are copy-paste only.
- **libraries.dev**'s thinking orbs is already the loader.
- **beautifului** (MIT) is copy-paste only. It has a code block with a unified diff, useful for comparing history versions.

So **"no shadcn" means beUI for every basic component, with ReUI's components rewired onto beUI's.** We own the copied source, so that's possible, but it's real work, and the accessibility Radix gave us for free becomes ours to check (§2, question 1).

### Hooks: what clients need

- Legacy's own backend has almost no client-specific logic. Its only rule (newsletter de-duplication) is already a site setting (`uniqueBy`).
- The clients the brief names need more: the car brand (test drives, pre-orders), the festival (ticketing) and the banks (leads into a CRM). Typical needs are telling a team about a new submission, sending it to another system, refusing or adjusting a save, and adding the client's own API routes.
- That gives a small first set of hooks (§4), not a framework.

### The client projects today

- `clients/legacy` and `examples/starter` live in this monorepo and use the packages as workspace links. Neither is a standalone repo a client could own.
- BRIEF §1: "If FrescoKit disappeared tomorrow, every client app must still build and deploy." So a generated project must contain or fetch the engine without FrescoKit's monorepo.

---

## 2. Questions (answered 2026-12-18: every recommendation taken, D37–D42)

1. **Basic components with no Radix underneath.**
   - **Recommended:** beUI's components everywhere. Ours, a few lines each, where beUI has nothing: label, textarea, separator, keyboard key, skeleton, scroll area. **Radix stays only as the brief's listed fallback**, inside a component, where a beUI one fails the axe or keyboard tests (for example the focus trap of a confirmation dialog). No stock shadcn component remains, and no `shadcn` package. Its CLI is still how beUI and ReUI items are installed (`npx`, not a dependency).
   - **Alternative:** beUI only, and accept whatever accessibility gaps it has.
2. **How a client project gets the engine.**
   - **Recommended:** **vendored packages.** `core/vendor/` holds the built `@frescokit/*` packages as `.tgz` files, and `package.json` points at them (`file:core/vendor/…`). The project builds with nothing but npm, offline from FrescoKit; an upgrade replaces those files.
   - **Alternatives:** a private npm registry (GitHub Packages: every client build needs a token, and publishing needs your OK each time), or a git dependency on this repo (ties every client to our repo staying up).
3. **What is core and what is custom.** **Recommended:**
   - **`core/`:** the vendored packages, the server entry, the Dockerfile, `check.mjs` and `manifest.json`.
   - **Generated outside `core/`** (they have to live there) and fingerprinted as core: `CLAUDE.md`, the CI workflow, the pre-commit hook.
   - **`custom/`:** the site definition, `hooks.ts`, `routes.ts`, the client's assets.
   - **The client's:** `package.json` scripts, `.env`.
4. **The first set of hooks** (§4). **Recommended:**
   - `before` / `after` for saving an entry, a page and a settings group, and for a submission;
   - `beforePublish` (entries and new pages);
   - `afterDelete`;
   - the client's own API routes under `/api/custom/`.

   No screens of the client's own in the back office yet: that's the module builder's job (phase 6).

5. **Proving it on two clients.** **Recommended:** a test generates a project from the **starter** and one from **Legacy's** site definition into temporary folders, installs them from their vendored packages, builds them, runs their server, and checks that editing a core file makes the check fail. `clients/legacy` stays as it is for the comparison tests. **Alternative:** move Legacy into its own repo, outside this one and never pushed to the agency.
6. **The pre-commit check.** **Recommended:** a plain git hook in `.githooks/`, switched on by the project's `prepare` script (`git config core.hooksPath .githooks`), so there's no extra dependency like husky. CI runs the same `core/check.mjs`.

---

## 3. Part A: the back office on the brief's libraries

### Replacement list (to approve)

| Today (stock shadcn / Radix)                           | Becomes                                                                               | From                   |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------- | ---------------------- |
| Button                                                 | `button-base` (variants restyled with our tokens)                                     | beUI                   |
| Input, password input                                  | `input`, `password-reveal`                                                            | beUI                   |
| Textarea, label, separator, kbd, skeleton, scroll area | ours (plain elements, our tokens)                                                     | FrescoKit              |
| Select (fields, filters)                               | `select`                                                                              | beUI                   |
| Reference picker (combobox)                            | `combobox`, `multi-select`                                                            | beUI                   |
| Checkbox, radio, switch                                | `checkbox`, `radio`, `switch`                                                         | beUI                   |
| Tabs with panels (privacy, team, inspector)            | `tabs`                                                                                | beUI                   |
| Segmented switches (language, status, view)            | `expandable-tabs` or `tabs` styled as a segmented control                             | beUI                   |
| Tooltip                                                | `tooltip` (first one waits, the next open at once)                                    | beUI                   |
| Popover, dropdown menu, user menu                      | `popover`, `dropdown-menu`                                                            | beUI                   |
| Dialog (pickers, user, new page)                       | `center-morph-modal`                                                                  | beUI                   |
| Confirmation (delete, erase, reset)                    | `center-morph-modal`; **Bencho `slide-confirm`** for erasing a person's data          | beUI, Bencho           |
| Side sheet (history, media details)                    | `drawer`                                                                              | beUI                   |
| Toasts                                                 | `animated-toast-stack`                                                                | beUI                   |
| Ctrl+K palette                                         | `command-palette`, opening without animation (BRIEF §4.3)                             | beUI                   |
| Sidebar                                                | `animated-sidebar`                                                                    | beUI                   |
| Breadcrumb                                             | `breadcrumb`                                                                          | beUI                   |
| Badge                                                  | `badge`                                                                               | ReUI                   |
| Alerts (warnings, notes)                               | `alert`                                                                               | ReUI                   |
| Collections, submissions, activity log, users          | `data-grid` with `filters`: sort, column visibility, drag rows to reorder collections | ReUI (rewired to beUI) |
| Sortable lists (list fields, builder columns)          | `sortable` (already dnd-kit)                                                          | ReUI                   |
| Section menu of long pages                             | `scrollspy`                                                                           | ReUI                   |
| Date fields                                            | `date-selector`                                                                       | ReUI (rewired to beUI) |
| Colour fields                                          | `color-picker`; Bencho `palette` for the brand swatches                               | ReUI, Bencho           |
| Number fields, phone fields                            | `number-field`, `phone-input`                                                         | ReUI                   |
| New-page wizard (title, address, template)             | `stepper`                                                                             | ReUI                   |
| File upload                                            | `use-file-upload`                                                                     | ReUI                   |
| Media folders (later)                                  | `file-tree`                                                                           | beUI                   |
| Inline-edit labels (custom page title)                 | `label-input`                                                                         | Bencho                 |
| Search fields                                          | `seek`                                                                                | Bencho                 |
| History: compare two versions                          | unified diff                                                                          | beautifului            |
| Loader                                                 | thinking orbs (kept)                                                                  | libraries.dev          |

### Rules for every swapped component

- **Icons:** Lucide imports are swapped for Phosphor in the copied source. The lint rule keeps refusing `lucide-react`.
- **Motion (BRIEF §4.3):**
  - durations of 200 ms or less;
  - no morph, bounce or spring on anything opened from the keyboard;
  - every component checked with `prefers-reduced-motion`;
  - playful variants (gooey, bounce, magnetic) are not used.
- **RTL:** logical classes only (the lint rule), arrow keys mirrored, checked in Arabic in the end-to-end tests.
- **Accessibility:** the end-to-end axe check stays at zero serious problems, plus keyboard tests for menus, dialogs (focus trap, Escape) and the palette. A component that fails gets fixed in our copy, or the Radix fallback (question 1).
- **Licences:** each library's licence and version goes in D34 as it's installed; the `shadcn` package and `shadcn/tailwind.css` are removed.

### Dark mode on `#191919`

- The dark page background becomes `#191919` (OKLCH 0.213, a pure grey).
- The surfaces and borders around it move up so they still read: sidebar and cards about 0.235, muted 0.255, hover 0.285, borders 0.31 and 0.37.
- Text stays as it is.
- The brand accent's contrast check (`theme/brand.ts`) measures against `#191919` instead of today's near-black.
- The axe check covers it in a dark-mode pass.

---

## 4. Part B: core / custom

### Hooks (`@frescokit/api`)

```ts
// custom/hooks.ts in a client project
import { defineHooks, HookError } from '@frescokit/api';

export default defineHooks({
  'submission.afterSave': async ({ type, submission, site }) => {
    if (type === 'test-drive') await notifyDealer(submission);
  },
  'entry.beforeSave': async ({ collection, data, user }) => {
    if (collection === 'models' && !data.price)
      throw new HookError({ fr: 'Prix requis.', en: 'Price required.', ar: 'السعر مطلوب.' });
    return data;
  },
});
```

- `createApi(site, { hooks, routes })`.
- **`before…` hooks** may change what is saved or refuse it with a `HookError`, whose message is given in the site's languages and sent as a normal translated error.
- **`after…` hooks** run once the data is stored. A failure is logged with a reference and never undoes the save.
- **Every hook is timed out (5 s)** and written to the activity log when it refuses.
- **`routes(router, ctx)`** mounts the client's own endpoints under `/api/custom/`, with the engine's auth guards and `need()` available.
- **Docs:** `docs/hooks.md` lists every hook, its arguments and what it may return.

### A client project

```
my-client/
  core/                  FrescoKit's: replaced as a whole by an upgrade, fingerprinted
    vendor/              @frescokit/schema, api, admin as .tgz (built)
    server.ts            loads custom/site, custom/hooks, custom/routes
    Dockerfile
    check.mjs            the fingerprint check, no dependencies
    manifest.json        FrescoKit version, sha256 of every core file
  custom/                the client's: never overwritten
    site/  hooks.ts  routes.ts  assets/
  CLAUDE.md              generated, fingerprinted: "never edit core/, use the hooks in custom/"
  .github/workflows/frescokit.yml   generated, fingerprinted: install, build, check, tests
  .githooks/pre-commit   generated, fingerprinted: node core/check.mjs
  package.json  .env.example
```

- **`core/check.mjs`** compares each file listed in `manifest.json` with its hash.
  - On a change it fails with the brief's message: "This file belongs to FrescoKit core. Put your change in `custom/` using a hook, or upgrade the module in FrescoKit."
  - It also fails if a core file is missing, or an unlisted file appears in `core/`.
- **`@frescokit/cli`** (`frescokit` command, in this repo):
  - `create <folder> --from <starter|path to a site>`: generates a project, packs the vendored packages, writes the manifest, and runs `git init`.
  - `upgrade`: shows the diff of what will change in `core/` with the packages' `UPGRADE.md` notes, then replaces `core/` and the generated files and rewrites the manifest.
  - `check`: the same check as the project's own.
- **Versioning (BRIEF §2.3):** each package gets an `UPGRADE.md`, and `manifest.json` records the FrescoKit version and each package's version.

---

## 5. Order of work (small commits, each passes `npm run check` and `npm run e2e`)

**Part A: the back office**

1. `docs`: the licences as they come (D34); D36–D42 are recorded.
2. `feat(admin)`: dark mode on `#191919`, surfaces and borders, the accent check.
3. `feat(admin)`: beUI basics. Button, input, select, checkbox, radio, switch, tabs and tooltip replace the stock ones; Lucide swapped to Phosphor; motion within the rules.
4. `feat(admin)`: overlays. Dialogs, confirmation (with Bencho's slide to confirm for erasing), drawer, popover, menus, toasts, Ctrl+K palette.
5. `feat(admin)`: shell. beUI sidebar and breadcrumb, our small parts, the segmented switches.
6. ~~`feat(admin)`: lists on ReUI's data grid and filters~~ Dropped (D37): ReUI's grid reinstalls stock shadcn; the lists stay on beUI.
7. `feat(admin)`: fields. ReUI date selector, colour picker, number and phone fields; Bencho palette and label input; ReUI scrollspy and stepper; beautifului diff in history.
8. `chore(admin)`: remove the stock shadcn components, the `shadcn` package and its CSS; end-to-end and axe checks in light, dark and Arabic.

**Part B: core / custom**

9. `feat(api)`: hooks and custom routes, with tests (refuse with a translated message, change a save, after-hooks that fail, the timeout, routes behind auth).
10. `docs`: `hooks.md`, `UPGRADE.md` per package.
11. `feat(cli)`: `@frescokit/cli`, with `create` from the starter (core, custom, vendored packages, manifest, CLAUDE.md, CI workflow, git hook).
12. `feat(cli)`: `check` and the project's own `core/check.mjs`.
13. `feat(cli)`: `upgrade`, with the diff of core and the upgrade notes.
14. `test(cli)`: generate the starter and Legacy into temporary folders, install offline from the vendored packages, build, start, and make sure a changed core file fails the check (question 5).
15. `docs`: DECISIONS, ARCHITECTURE, ROADMAP.

---

## 6. Not in phase 4

- The platform UI (dashboard, new-client wizard, canvas, upgrades view): phase 5. The CLI is what it will call.
- Back-office screens of a client's own, and the module builder: phase 6.
- Nest and Spring Boot generators: phase 7.
- Publishing packages to a registry (question 2's alternative; never without your OK).
