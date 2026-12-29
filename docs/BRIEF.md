# Cræftware — build brief for Claude Code

Paste this whole file into Claude Code at the start of the project, or save it in the repo as `docs/BRIEF.md` and tell Claude Code to read it first. It records every decision we've made so far. Where it says **Decided**, don't reopen it without asking me.

---

## 0. How to work with me

- I'm Luzi, a software engineer. I build client projects end to end: a front end, a back end and a back office.
- Before writing code for any phase, show me a short plan (files, packages, order of work) and wait for my OK.
- Work in small, reviewable commits. Each commit must pass the typecheck and the tests.
- **Never push, publish a package or delete anything without asking me first.**
- When something here is unclear or contradicts itself, ask. Don't guess on architecture.
- Don't over-engineer. **Rule: nothing goes into Cræftware until two real client projects have needed it.** Build the simplest thing that works, and write a `// TODO(frescokit):` note for anything you deliberately leave for later.
- Keep `docs/` up to date as you go: `ARCHITECTURE.md`, `DECISIONS.md` (one entry per decision, with the reason) and `ROADMAP.md`.

---

## 1. What Cræftware is

**Name:** Cræftware, since D215 (2026-12-29). Written Craeftware where "æ" is not safe: file names, the installer, the Start menu, web addresses. "Cræft" is the Old English spelling of "craft": skill. **FrescoKit**, the first name, stays the name of the code: the repo, the npm scope (`@frescokit/*`), the CLI, and the core inside client projects.

**Repo:** `github.com/DiaeEddineJamal/Craeftware`, private, on my personal account (not the work account `djamal-g9`).

**The problem:** each client project (the car brand, Legacy, festival-type sites, banks) has the same shape: a public front end, a back end and a back office. Clients need different features (content, leads, media, payments, test drives, ticketing, a page builder…), but I keep rebuilding the same plumbing from scratch every time.

**What Cræftware does:** it's an internal platform, a control panel for building client applications. It's the app-side counterpart of our DevOps engineer's infrastructure platform. **He owns where it runs; Cræftware owns what runs.**

1. Create a client project.
2. Pick the front-end stack: Next.js, React or plain HTML.
3. Pick the back-end stack: Express, Nest or Spring Boot.
4. Switch on modules: content, leads, media, payments (CMI), page builder, and so on.
5. Drop in the designer's brand tokens (colours, fonts, logo). The back office takes on the client's look automatically.
6. Cræftware generates a working project. The back end and back office come with those modules already wired in. Only the front end's design is built by hand.

**Who it's for:** me first, then my team. It must be fully usable **without any AI subscription** (see §6).

**Why it's worth it:**
- Day one of a project already has the boring 80% done, so the time goes on what's special for that client.
- Every client gets the best, most secure version of each module, not a rushed rewrite.
- A fix or improvement to a module is made once and can reach every client.
- Every custom feature built for one client can become a module for the next one.

**Ownership:** the code Cræftware generates must be a normal repo, built and run with normal tools. If Cræftware disappeared tomorrow, every client app must still build and deploy. Big clients won't accept lock-in.

---

## 2. Architecture

### 2.1 Modules are described once, as a spec

- Each module is described once, in a stack-neutral **spec**: its data (fields), its endpoints, its permissions, its back-office screens and its rules.
- **Generators** turn a spec into code for each back-end stack. The same leads module can come out as Express, Nest or Spring Boot code.
- The back office talks only to the API contract the spec defines. It doesn't care which stack is behind it, so **one back office works with every back-end stack**.
- Express and Nest are both Node and should share as much as possible: validation, the database layer and the field model. Spring Boot is the genuinely separate build.
- **Stack order (Decided):**
  1. Express. It already exists in production (the Legacy engine, §7), so it's the reference implementation.
  2. Nest.
  3. Spring Boot. Look at JHipster before writing that generator from scratch.

  Don't start a new stack until the previous one runs a real client.
- **One test suite per module, written against the spec, not the code.** The same tests run against the Express, Nest and Spring Boot versions. If all pass, they behave the same.

### 2.2 Core vs custom: the anti-drift rule (the most important part)

The biggest risk is generated code drifting. If I hand-edit a generated module for one client, I can no longer upgrade it. So every module is split in two:

- **Core.** The platform owns it, and nobody hand-edits it: not me, not the team, not Claude Code. It's replaced as a whole on upgrade.
- **Custom.** The client project owns it, and the platform never overwrites it.
- The core exposes **hooks** (`beforeLeadSave`, `afterPayment`, `beforePublish`, …). Client quirks go into those hooks, in the custom folder.

Enforce it in three layers:
1. **Location.** The core lives in its own folder or package.
2. **Fingerprint.** The platform writes a hash of every core file into a manifest. A pre-commit hook and a CI check fail if a core file's hash changed, with the message: "This file belongs to FrescoKit core. Put your change in `custom/` using a hook, or upgrade the module in FrescoKit."
3. **Instructions.** Every generated project gets a `CLAUDE.md` that says: "Never edit `core/`. Use the hooks in `custom/`. If the core truly needs a change, it's a module upgrade done in FrescoKit, for every client."

If a change really needs the core, it's a **module upgrade** done in Cræftware, never a local edit.

### 2.3 Versioning

- Each module is a versioned package with semver and an upgrade note (`UPGRADE.md`: what changed, what to check).
- A client project lists the module versions it uses, like a normal `package.json`.
- Upgrading means bumping a version and running the spec tests.
- The platform shows which client is on which version: "the car brand is on leads v2, the festival is on v3". Before an upgrade it shows a **diff of what will change**.

### 2.4 Module builder and custom code

- Fixed modules would box us in. Clients regularly ask for things none of my past projects had (test drives for the car brand, a dealer network, ticketing…).
- The platform has a **module builder** for defining a new module in the UI: fields, relations, who can see it, and its back-office screen. It's saved as a spec and generated for the client's stack.
- There's also a **custom code slot** for logic no form can capture, such as CMI payment callbacks.
- A module first built for one client can be promoted to a shared module once a second client needs it.

### 2.5 Deployment

- Output: a Docker image per client, the same image shape for every client. Each client gets its own container and its own Postgres. Modules, languages, payment keys and the rest come from config (environment variables).
- **Integration with the DevOps engineer's platform is out of scope for now.** It's a later feature. Just make sure every generated project has a clean `Dockerfile`, a `.env.example` and a documented health check.

### 2.6 Importing existing projects

Importing an existing project into the template: later, not now. Folders Cræftware did not create can be added as projects from scratch, which only Sinopis works on, with no template features (D126).

---

## 3. Modules

### Core platform modules: always on, can't be switched off
- **Auth:** email + password, two-step sign-in with a code sent by email (OTP), account lockout after repeated failures, password change.
- **Roles and permissions:** superadmin / admin / editor, with permission keys per page, collection, setting, media and submissions. Only a superadmin manages the team and roles.
- **Activity log:** every write and every sign-in attempt, filterable, exportable to CSV, superadmin only.
- **Security baseline:** HTML sanitising, upload type checks (the content must match the declared type), helmet headers, rate limits on public forms, a honeypot, generic error messages with a reference ID, and no default secrets (refuse to start with a weak `JWT_SECRET`).
- **Privacy, under Moroccan law 09-08 and the CNDP:** a consent box on every form, automatic deletion of old leads and submissions after a configurable period, and a button to export or erase one person's data. Leads are personal data, so this is built in once and every client is covered.
- **Languages and right-to-left:** see §5.
- **Dependency scanning** on every build.

### Content modules (lifted from Legacy, §7)
- **Pages:** schema-driven pages split into sections, each section can be shown or hidden, live desktop/mobile preview, version history with restore, reset to the design content, Ctrl+S to save.
- **Collections:** add, duplicate, publish or keep as draft, drag-and-drop ordering, delete, and reference fields between collections.
- **Settings:** site, SEO, favicon, brand colours, contact details, header/menu and footer.
- **Media library:** images, MP4/WebM video, PDF, alt text, crop focus point. **Storage goes behind an adapter** (local disk in development, S3 or R2 in production), not hard-coded to disk the way Legacy is.
- **Form submissions:** status, CSV export, deletion.
- **Page builder (Drupal-style):** editors add custom blocks to existing pages (under the header, after a given section, or at the end) and build new pages from blocks by drag and drop. They choose where links to those pages appear: the main menu, a footer column, or a "see also" band on another page. There are templates for new pages, and a **form block** whose answers land in submissions. **Every back-office block must have a matching front-end component**, so the designer delivers a **block library**, not just page designs.

### Business modules (build once two clients need them)
- **Leads:** capture, status, assignment, export.
- **Payments:** CMI first. Legacy's payment screens are UI only, so this is new work.
- Test drive / booking, pre-order, ticketing, dealer network: these start as client-specific custom modules and get promoted later.

---

## 4. The platform UI (Cræftware itself)

### 4.1 Layout: a dashboard home plus a workspace per project
- **Home dashboard:** every client as a card showing its stack, active modules, module versions, last deploy and health.
- **Project workspace:** opening a project turns the screen into a workspace.
  - **Centre: a canvas** where each module is a block (leads, payments, test drives, …). Drag a module in and it connects to the others, like a small map of the app.
  - **Side panel:** click a block to see its fields, settings, version and hooks.
  - **Code tab:** the generated code, with a folder tree and the Monaco editor for light edits (core files read-only, §2.2), plus an **"Open in VS Code"** button for real work. *(2026-12-19, D101: the header exports the project as a .zip; Open in VS Code is in the command palette.)*
  - **Upgrades view:** the diff and the upgrade note before bumping a module.
- **New client flow:** a step-by-step wizard for name, front-end stack, back-end stack, modules, brand tokens, languages, then generate.
- **Command palette (Ctrl+K):** e.g. "add leads module to the car brand". Every action must be reachable from it.

### 4.2 Design direction (Decided)
- The feel of **Linear or Vercel's dashboard**: calm, tight, lots of white space, almost no colour.
- One neutral grey scale, **one** accent colour, **one** font (Inter or Geist; Texturina in the platform since D216). Tailwind CSS. *(2026-12-19, D96–D99: the shell, settings dialog, step-list wizard and skeletons; Rare UI allowed with its credit.)* *(2026-12-19, D95: Geist, with Geist Mono for metadata only; terracotta as the platform's accent.)*
- **Dark mode from day one.**
- The block canvas is the only place allowed to be a bit playful.
- Use the **design system checklist** (designsystemchecklist.com) to plan the platform's own tokens and components.
- **No generic "AI-built" look.** Restyle every library component with our own tokens. Nothing should look like default shadcn.

### 4.3 Motion rules (from Emil Kowalski, "You don't need animations")
- Cræftware is a tool used all day, so **motion is rare and fast**.
- **Never animate anything triggered from the keyboard.** The Ctrl+K palette opens instantly.
- UI animations stay **under 300 ms**. A tooltip waits a moment before opening; once one is open, the next ones open instantly.
- Delightful animation only for rare moments: the AI working, a project being generated, entering a project.
- Respect `prefers-reduced-motion` everywhere.

### 4.4 Icons (Decided)
- **Phosphor Icons** (`@phosphor-icons/react`, MIT). Use a light or regular weight in navigation and bold or fill for active states.
- **Not Lucide.** Legacy's back office uses `lucide-react`, so swap it out while lifting the code.

### 4.5 UI libraries: what to use where (Decided)

**Free tiers only. No paid Pro components, ever.** Before adding any component, check that it installs through the free command without a Pro key or licence, and record its licence in `DECISIONS.md`. If a component turns out to be paid, use the fallback.

| Layer | Library | Use it for |
|---|---|---|
| **Structure (base)** | **ReUI** (reui.io, MIT, shadcn ecosystem, installs with the shadcn CLI) | App shell: sidebar, tabs, resizable panels, command. Folder **tree**, **data grid** and filters (client lists, leads), **timeline** (deploy and upgrade history), **stepper** (new-client wizard), **file upload**, code block, kanban if needed. ReUI's paid dashboard blocks are **not** used. |
| **Motion layer** | **beUI** (beui.dev, free MIT library only, shadcn CLI) | Everything touched often that should feel alive: animated tabs, dropdown menu, tooltip, popover, collapsible, animated toast stack, morphing modal, adaptive stepper, avatar group, animated badge. **AI components:** file diff, tool approval, approval card, agent activity, streaming response, prompt input, context meter, todo list. **Charts:** status bar, sparkline, heat calendar for client health. Skip the playful ones (bookshelf, card dealer, prediction market, seat map, shader backgrounds). |
| **AI moments only** | **libraries.dev** (all MIT) | **Voice glow** around the AI input for any voice feature. Don't use Voice ring. **Thinking orbs** is the **single loader** used everywhere. **Border beam** marks a card or block that's generating or deploying. **Image generation** shows while a project or module generates (needs the `three` peer dependency). **Distortion waves** only for the one transition from the dashboard into a project. **Bot avatars** optionally give the assistant a face. **Liquid metal** on one primary button at most (Deploy). Skip Gooey and the three on-device models (Magnetic UI, Voice position, Mood recognition), which need a paid plan for commercial use. |
| **Details** | **Bencho** (bencho.dev): **only these 8 free MIT blocks** | Search, Action node (canvas module blocks), Palette (client brand colours), Label input, Checklist, Context meter, Slide to confirm (before deploying), Toast stack. Everything else on Bencho is Pro or unconfirmed, so don't use it. |
| **Canvas and diffs** | **beautifului** (beautifului.dev; check its MIT licence before use) | Flowchart canvas, code block with unified diff (module upgrade preview), approval components. |
| **Fallbacks** (only if ReUI or beUI lacks something or it isn't free) | cmdk (command palette), react-resizable-panels, react-arborist (large file trees), **Monaco** (code view), Radix primitives (dropdowns, tabs) | Restyle them with our tokens. |

**Not used:**
- coss ui. It's good, but it duplicates ReUI, and we keep one base.
- Rare UI. It's decorative and its licence isn't stated.
- transitions.dev. Its licence isn't stated, so use it only as a reference for timings.
- Lucide.

**Links (open each one and check its licence before installing):**

- **ReUI:** https://reui.io/components
- **beUI:** https://beui.dev/. Components: https://beui.dev/components/motion, AI agents: https://beui.dev/components/agents, blocks: https://beui.dev/components/blocks, charts: https://beui.dev/charts, agent/MCP guide: https://beui.dev/docs/ai-agents
- **libraries.dev:**
  - Voice glow: https://libraries.dev/voice
  - Thinking orbs: https://libraries.dev/orbs.html
  - Border beam: https://libraries.dev/beam.html
  - Image generation: https://libraries.dev/image
  - Distortion waves: https://libraries.dev/waves
  - Bot avatars: https://libraries.dev/bots.html
  - Liquid metal: https://libraries.dev/metal.html
- **Bencho, the 8 free blocks only:**
  - https://bencho.dev/blocks/seek
  - https://bencho.dev/blocks/action-node
  - https://bencho.dev/blocks/palette
  - https://bencho.dev/blocks/label-input
  - https://bencho.dev/blocks/checklist
  - https://bencho.dev/blocks/context-meter
  - https://bencho.dev/blocks/slide-confirm
  - https://bencho.dev/blocks/toast-stack
- **beautifului:** https://beautifului.dev
- **Phosphor Icons:** https://phosphoricons.com
- **Fallbacks:**
  - cmdk: https://github.com/pacocoursey/cmdk
  - react-resizable-panels: https://github.com/bvaughn/react-resizable-panels
  - react-arborist: https://github.com/brimdata/react-arborist
  - Monaco: https://github.com/microsoft/monaco-editor
  - Radix: https://www.radix-ui.com
- **Guidance:**
  - ui-skills: https://ui-skills.com
  - Design system checklist: https://designsystemchecklist.com
  - Emil Kowalski's article: https://emilkowal.ski/ui/you-dont-need-animations
- **Not used:**
  - coss ui: https://coss.com/ui
  - Rare UI: https://rareui.com
  - transitions.dev (reference only): https://transitions.dev

**Agent guidance to install:** ui-skills (ui-skills.com) for UI-quality rules. Add its rules, Emil's motion rules (§4.3) and this section to FrescoKit's `CLAUDE.md`, so every UI you build follows them.

---

## 5. Languages and right-to-left (must be perfect)

Clients run **French, English and Arabic**. This is built in from day one, never bolted on later.

- A site declares its locales once: code, label and direction. Arabic is `rtl`.
- **Localized fields:** a field can be marked `localized`, and its value is stored per language as `{ fr, en, ar }`. A site-wide option localizes every text, textarea and rich-text field by default. Images and links are shared across languages unless marked otherwise.
- The public API resolves content to the requested language (`?locale=` or `Accept-Language`). When a translation is missing it falls back to the default language, so a half-translated site never shows an empty block.
- Page-builder blocks follow the same rule. Custom pages are per language, with their own routes.
- **The back office:** language tabs on localized fields, and each tab's input uses its language's direction (`dir="rtl"` for Arabic). The back-office UI itself is translatable (start with French and English).
- **The front end:** `<html lang dir>` set per locale. Use **CSS logical properties** everywhere (`margin-inline-start`, `text-align: start`), never left/right. Text alignment options are start / center / end / justify. Check that icons, arrows and carousels mirror in RTL.
- Form validation messages exist in all three languages.
- Slugs: decide how Arabic titles become URLs (transliteration or a fallback) and record it in `DECISIONS.md`.

---

## 6. AI: optional, never required (hybrid)

- The whole platform works with **no AI at all**: modules, the builder and the generators are plain code anyone can use.
- AI is an extra button. When Cræftware starts, it **detects whether Claude Code or the Codex CLI is installed and signed in on the user's machine**, using the subscription that's already there, **no API keys**. If one is found, it offers "Help me write this" (for example "build a dealer module in Nest"), calls the CLI in **headless mode** and shows the result as a diff for approval (beUI file diff / tool approval). If neither is found, the button doesn't show.
- Each person uses their own subscription. Cræftware never shares one account's subscription with others.
- AI-generated code follows the same core/custom rules (§2.2), and the generated `CLAUDE.md` is what keeps Claude Code out of `core/`.

---

## 7. Reference projects

Clone these into a `reference/` folder **outside** the FrescoKit repo and treat them as **read-only**. Never edit, commit or push in `reference/`. You read them and write FrescoKit code fresh in the new repo.

### Legacy: the starting point for the engine (I have permission to reuse this code)
- `Legacy-BackEnd`: Express + PostgreSQL (`pg`) API, port 4100.
- `Legacy-BackOffice`: Next.js 15 admin, port 3201.
- `Legacy-Front`: Next.js 15 public site, port 3200.

**Why Legacy is the base:** its `packages/cms` (`@legacy/cms`) describes every page, collection and setting as **fields**, and that one schema drives three things: the API validates with it, the back office **builds its forms from it automatically**, and the site renders from it. That's the spec idea already working in production, for content.

**Lift the generic engine, leave Legacy behind:**
- From `packages/cms/src/`:
  - `types.ts`: the field model (`text, textarea, richtext, url, date, color, number, boolean, image, video, link, select, group, list, reference`) and the `f.*` helpers.
  - `util.ts`: `slugify`, `withDefaults`.
  - `custom-pages.ts`: the page builder. Its mechanics are generic (sections, layouts, placements, routes, form blocks, zones), but its **block library, colours, hero styles, templates and reserved routes are Legacy's design and must become site-provided config** with neutral defaults.
- From `Legacy-BackEnd/src/`:
  - `server.ts`: the routes for auth, public, pages, collections, settings, media, submissions, users, roles and logs.
  - `rbac.ts`, `audit.ts`, `otp.ts`, `lockout.ts`, `sanitize.ts`, `uploads.ts`, `submissions.ts`, `forms.ts`, `custom-pages.ts`, `page-blocks.ts`, `db.ts`, `setup.ts`, `mailer.ts`, `config.ts`.
  - Database tables: admins, roles, settings, pages, entries, media, submissions, revisions, audit_logs, plus the custom-page and lockout tables.
- From `Legacy-BackOffice`:
  - The generic `FieldEditor`, `DocEditor`, `MediaLibrary`, `RichText` (Tiptap), the page `builder/` (Builder, Inspector, LiveCanvas, BlockView), and the screens for pages, collections, settings, media, submissions, users/roles and logs.
  - **Rebuild these screens on our UI stack (§4)**, not on Legacy's CSS.
- **Leave behind:** Legacy's own pages and collections (`pages/*.ts`, `collections/*.ts`), `assets.ts`, Legacy colours, texts and logo, the Legacy OTP email branding, and the hard-coded search labels and submission types in `server.ts`. Those become site config.

**Weak spots to fix while lifting:**
1. `@legacy/cms` is **copied by hand into all three repos** (the README says a schema change must be made in all three). That's the drift problem. In FrescoKit it's **one versioned package** every part installs.
2. The generic engine and Legacy's content live in the same package. Split them into **engine** (FrescoKit) and **site definition** (the client project). Replace global `PAGES / COLLECTIONS / SETTINGS` with a `defineSite({ pages, collections, settings, locales, builder, forms, brand })` that the engine receives.
3. Fields don't know about languages. Add localized fields and RTL (§5).
4. `server.ts` is one ~770-line file. Split it into route modules with hooks.
5. Uploads go to the server's own disk. Add a storage adapter.
6. Payments are UI only. CMI becomes a real module.
7. The API's error and UI messages are French-only and hard-coded. Make them translatable.
8. `lucide-react` becomes Phosphor.

**The test that FrescoKit works:** rebuild Legacy on top of FrescoKit as client number one. If Legacy behaves exactly the same with no Legacy code in the core, the engine is generic. Then build a second, different kind of project (a festival or car-brand site) without touching the core.

### GMP: ideas only, **do not copy any code**
- `GMP` is a Jira-style platform I customised, built on **Plane (AGPL-3.0)** with Django/Python and React.
- AGPL code copied into FrescoKit could make FrescoKit, and possibly the client code it generates, AGPL too. It's also a different stack.
- Use it **only as a feature reference** for how enterprise modules should behave: permission schemes, notification schemes, workflows, activity history. Write everything fresh.

### Production sites for context (front ends only)
- **car-brand.example:** a car brand. Models, news, showrooms, financing, test-drive booking, pre-orders.
- **neobank.example:** a neobank. Feature pages, pricing plans, French/English/Arabic.
- **festival.example:** a festival. Artist lineup, stages, ticketing, huge traffic spikes when tickets open.

These clients care about security, performance and audits, not just features.

---

## 8. Roadmap

Work engine first, then the platform UI. If the dashboard and canvas are built before real modules exist, every block on them is fake and gets redesigned later.

0. **Setup:** monorepo with npm workspaces (`packages/*`, `apps/*`, `examples/*`), TypeScript, lint, tests, CI typecheck, `docs/`, and FrescoKit's own `CLAUDE.md` (§4.5, §4.3, §2.2 rules).
1. **Engine extraction:** `@frescokit/schema` (fields, `defineSite`, i18n, page-builder core with site-provided blocks) and `@frescokit/api` (the Express engine as `createApi(site, options)`), with localized fields and RTL. Plus a small `examples/starter` site in French, English and Arabic, and a smoke test against a real Postgres.
2. **Validation:** rebuild Legacy on FrescoKit as client number one. Same behaviour, no Legacy code in the core.
3. **Back office package:** `@frescokit/admin`, the generic back office rebuilt on our UI stack, themed from the client's brand tokens, with language tabs and RTL.
4. **Core/custom enforcement:** hooks, the fingerprint manifest, the pre-commit and CI check, and the generated `CLAUDE.md`.
5. **Platform UI:** the home dashboard, the new-client wizard, the project workspace (canvas, side panel, code tab with Monaco), the Ctrl+K palette and the upgrades diff.
6. **Module builder and custom code slots.**
7. **Generators:** Nest, then Spring Boot (look at JHipster first). Spec tests run against every stack.
8. **Optional AI:** detect Claude Code / Codex CLI and use headless mode.
9. **Later:** DevOps platform hand-off, importing existing projects.

**Start with phase 0 and phase 1 only.** Show me the plan first.
