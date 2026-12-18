# Plan: phase 3 (`@frescokit/admin`, the generic back office)

Status: **done 2026-12-18** (steps 1–20), answers D27–D33, choices made while building D34–D35. Step 21's removal of `clients/legacy/backoffice` waits for Luzi's OK (D33).

Based on FrescoKit at `6c83360` (phase 2 done) and Legacy's back office at `d4b876e` (read-only in `C:\Users\Luziv\reference\`, and patched locally in `clients/legacy/backoffice`).

**The goal (BRIEF §3, §4, §5, §8):** one back office that any FrescoKit client installs. It builds its screens from the site definition the API sends, takes the client's brand colour and logo, edits every language with the right text direction, and looks like FrescoKit (§4.2), not like Legacy. Legacy and the starter both run on it by the end of the phase, so it's proven on two real sites (the "two clients" rule).

---

## 1. What the investigation found

### The API already describes everything the back office needs

`GET /api/admin/schema` returns the whole site definition: languages, pages with their sections and fields, collections, settings, forms, brand, the permission list, and the page builder (blocks, categories, layouts, backgrounds, spacing, hero styles, text styles, templates, hero and SEO fields). So the back office can be **one build for every client**, configured at runtime from the API. No client code goes into it, and it doesn't care which back-end stack answers (BRIEF §2.1).

Every screen has its routes already (70 routes today): auth and OTP, dashboard stats, pages (draft, reset, revisions), settings, collections (reorder, duplicate), media, submissions (status, correction, CSV), custom pages and page blocks (targets, route check, preview, duplicate, translations), team, roles, activity log (facets, CSV), and privacy (person search, export, erase, requests register, processing register).

### What Legacy's back office does, which the new one must match

About 4,200 lines (Next.js 15, hand-written CSS, Lucide). The parity checklist for the end of the phase:

- **Sign-in:** e-mail and password, e-mailed code, lockout messages, session expiry back to the sign-in page, profile and password.
- **Dashboard:** counts, recent submissions, shortcuts.
- **Pages and settings:** forms built from the fields; sections that can be hidden; Ctrl+S; a warning before leaving unsaved; history with restore; reset to the design content; a live preview of the unsaved page (desktop and mobile).
- **Collections:** list, add, duplicate, publish or draft, drag to reorder, delete, references to other collections.
- **Media:** upload, images, videos and PDFs, alt text, focus point.
- **Submissions:** by type, status, detail, CSV export, delete.
- **Page builder:** new pages from templates, routes with a check, where the links appear (menu, footer, "see also"), blocks added to existing pages, drag and drop, an inspector built from each block's fields, a live canvas inside the client's own site.
- **Team:** users, roles and their permissions, the activity log with filters and CSV. Superadmin only.

### What FrescoKit adds on top of Legacy

- **Languages (BRIEF §5):** a language tab on every localized field, each input in its language's direction (`dir="rtl"` for Arabic). Saves send `?locale=` (D17). Custom pages exist once per language, linked as translations (D7).
- **Privacy (D21):** the screens for the routes built in phase 2. A consent proof on each submission, corrections, the person search with export and erase, the requests register with due dates, the processing register, and the sensitive-field and notice warnings in the builder.
- **Brand:** `brand.colors` and `brand.logo` theme the back office (§3).

### The live builder canvas needs the client's site

Legacy's builder shows the page being edited inside Legacy's own site, in an iframe. The two talk through about a dozen `legacy:*` messages (ready, zones, state, select, edit, drag, drop, add block, add section, act, key, page link) and a scroll message for the preview. Legacy's site has an `EditCanvas` component that answers them.

So a generic builder needs:

1. **A documented preview protocol:** the same messages, renamed `fk:*`, with the site's preview addresses and origin rules written down once.
2. **A fallback canvas** for a site that has no front end yet, or doesn't speak the protocol: the starter today. It's a plain outline of sections and blocks (icon, label, a line of text), still drag and drop.

Legacy's patched site copy only needs its message prefix renamed.

### Sessions

The API accepts only a bearer token. Legacy's back office keeps it in `localStorage`, where any script injected into the page can read it. If the back office is served from the same address as the API (§2, question 1), the API can instead set an **httpOnly cookie** that scripts can't read, protected against cross-site requests (`SameSite=Strict` plus an `Origin` check). Bearer tokens stay for other clients (scripts, the platform later).

---

## 2. Questions (answered 2026-12-18: every recommendation taken, D27–D33)

1. **How a client runs the back office.**
   - **Recommended:** `@frescokit/admin` is a React app built with **Vite** into static files. The client's API serves them at `/admin`. One build works for every client and every back-end stack (Nest and Spring Boot only have to serve the same files). There's no extra container, it's the same address as the API (so cookie sessions work, question 2), and nothing is rendered on a server, which a back office behind a sign-in doesn't need.
   - **Alternative:** a Next.js 16 (latest) app in each client project, with one catch-all page that mounts the package. That's one more container per client and a build per client, for no gain behind a sign-in.
   - Either way the screens are the same React code, so switching later is cheap. Next.js stays the likely choice for the platform UI (phase 5), which has its own needs.
2. **Sign-in session.**
   - **Recommended:** an httpOnly, `SameSite=Strict` cookie set by the API, plus an `Origin` check on writes. Scripts can't read it, so a cross-site-scripting bug can't steal a session.
   - **Alternative:** keep Legacy's bearer token in `localStorage`.
3. **Languages of the back office's own interface** (its menus and buttons; content always gets fr/en/ar tabs).
   - **Recommended:** French, English and Arabic now, with the whole interface mirrored in Arabic. `CLAUDE.md` says all three from day one, the API's messages already exist in all three, and logical CSS makes the mirroring nearly free. The Arabic texts need a check by a native speaker.
   - **Alternative:** French and English now, Arabic later, as BRIEF §5 suggests.
4. **The builder canvas.** **Recommended:** the `fk:*` preview protocol, documented in `docs/`, plus the outline canvas as a fallback; Legacy's site copy is renamed to speak it.
5. **Font.**
   - **Recommended:** **Inter** for the interface, with **IBM Plex Sans Arabic** (OFL) for Arabic text. Neither Inter nor Geist has Arabic letters, so an Arabic font is needed either way. Inter covers more languages than Geist.
   - **Alternative:** Geist, with the same Arabic font.
6. **End-to-end tests.**
   - **Recommended:** Playwright, using the Edge already installed on this PC (no browser download) and Chromium in CI. It covers sign-in, editing in each language, RTL, the builder, and the privacy screens, against the starter and Legacy.
   - **Alternative:** component tests only (Vitest and Testing Library).
7. **Legacy's patched back office copy** (`clients/legacy/backoffice`). **Recommended:** keep it until the new back office passes the Legacy checklist (§1), then delete it in the last commit, which I'll ask you about before doing.

---

## 3. Design (BRIEF §4.2–§4.5)

- **Look:** Linear or Vercel's dashboard. One neutral grey scale, one accent colour, one font, Tailwind CSS v4, dark mode from day one. Every library component is restyled with our tokens; nothing looks like default shadcn.
- **Brand theming:**
  - The accent is the client's `brand.colors.primary` (Legacy: navy `#314371`; starter: `#2563eb`). Its foreground is computed to reach WCAG AA contrast.
  - A lighter or darker variant is derived for dark mode.
  - If no variant reaches AA, the neutral accent is used and the brand colour only marks the logo area.
  - `brand.logo` goes in the sidebar.
- **Tokens:** CSS variables, written once in `packages/admin/src/theme/`: greys, accent, the semantic colours (success, warning, danger), radius, spacing, type scale and motion durations. They are checked against the design system checklist (designsystemchecklist.com).
- **Icons:** Phosphor only. Regular weight in navigation, fill for the active item. Block icons come from the site definition (Phosphor names, as Legacy's already are).
- **Motion (§4.3):**
  - Under 300 ms.
  - Nothing animates on a keyboard action: Ctrl+K opens instantly.
  - The first tooltip waits; the next ones open at once.
  - `prefers-reduced-motion` is respected.
  - Delight only on entering the builder and while a page is being published.
- **RTL:**
  - Logical classes only (`ms-`, `pe-`, `start-`, `text-start`).
  - A lint rule fails the build on `ml-`, `mr-`, `pl-`, `pr-`, `left-`, `right-`, `text-left` and `text-right`.
  - Arrows and chevrons are mirrored in RTL.
- **Accessibility:** keyboard reachable everywhere, visible focus, labelled fields, an axe check in the end-to-end tests.

### UI libraries (BRIEF §4.5)

Checked live on 2026-12-18 (licence files, npm, the registries). Everything below is free; each licence goes in `DECISIONS.md` (D34) as it's installed.

| Library                                                                             | Licence          | Free?                                                                                                                     | How it installs                                                                               | Use in phase 3                                                                                                                                                                                                                                                                  |
| ----------------------------------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **ReUI**                                                                            | MIT (Keenthemes) | Core components yes. **App Shell blocks and the other Pro blocks are paid** (a direct request returns 401 without a key). | shadcn CLI, `@reui/<name>` from its registry; each item exists in a Radix and a Base UI build | Base: sidebar (stock shadcn, since ReUI's App Shell is Pro), tabs, command, resizable, dialog, sheet, data grid (TanStack Table with sorting, column visibility and row drag), filters, tree, sortable, file upload (a hook), date selector, color picker, badge, sonner toasts |
| **beUI**                                                                            | MIT              | Public library yes; beUI Pro blocks are paid and not used                                                                 | shadcn CLI, `@beui/<name>`                                                                    | Motion only where it helps: animated tabs, tooltip, toast stack. Needs `motion` 12                                                                                                                                                                                              |
| **Radix**                                                                           | MIT              | yes                                                                                                                       | npm                                                                                           | Dropdown, popover, collapsible: Radix keeps them accessible, and beUI's versions use their own primitives                                                                                                                                                                       |
| **Phosphor** `@phosphor-icons/react` 2.1                                            | MIT              | yes                                                                                                                       | npm                                                                                           | All icons                                                                                                                                                                                                                                                                       |
| **Tiptap** 3.35 (core, starter-kit with link and underline, text-align, text-style) | MIT              | yes; collaboration, AI, comments, history, import/export and UI Components are paid and not used                          | npm, every `@tiptap/*` at the same exact version                                              | Rich text, with its built-in text direction (`rtl` for Arabic)                                                                                                                                                                                                                  |
| **dnd-kit** core 6.3 and sortable 10                                                | MIT              | yes                                                                                                                       | npm (ReUI's sortable and data grid use it)                                                    | Lists, collection order, builder drag and drop. The `@dnd-kit/react` line is pre-1.0, so not used                                                                                                                                                                               |
| **thinking-orbs** 0.3 (libraries.dev)                                               | MIT              | yes; libraries.dev Pro is paid and not used                                                                               | npm, no dependencies, no three.js                                                             | The single loader (BRIEF §4.5), 20 px; static under reduced motion                                                                                                                                                                                                              |
| **Playwright** 1.66                                                                 | Apache-2.0       | yes                                                                                                                       | npm; uses the installed Edge locally                                                          | End-to-end tests (question 6)                                                                                                                                                                                                                                                   |
| **Vitest** 5, **Testing Library** 16, **happy-dom** 21                              | MIT              | yes                                                                                                                       | npm                                                                                           | Component tests                                                                                                                                                                                                                                                                 |

**What we have to fix ourselves:**

- **Lucide in beUI:** beUI's dropdown menu, collapsible, toast stack, stepper, animated badge and file diff import Lucide. Copied components are ours, so their icons are swapped to Phosphor on install. A lint rule forbids importing `lucide-react` anywhere.
- **ReUI's icon placeholder:** ReUI components use an icon placeholder. We set it to Phosphor, or edit the copied source.
- **Radix or Base UI:** shadcn now defaults to Base UI. We use the **Radix** builds (`radix-nova`), because the brief names Radix and it is the mature one. This is recorded in D34.
- **Keyboard drag in RTL:** dnd-kit doesn't document RTL. The arrow keys are swapped when the page is RTL.
- **Not used in phase 3:**
  - **Bencho's 8 free blocks** are copy-paste only, and its licence page didn't load in full. If one is used later, its licence text is confirmed first.
  - **beautifului** is MIT but copy-paste only, with no package or version. Its diff and canvas parts are for phase 5.
  - **border-beam** has no reduced-motion handling, and **beUI's charts** aren't needed here.

---

## 4. Package layout

```
packages/admin/                @frescokit/admin
  src/
    app/          router, shell (sidebar, header, Ctrl+K), session, permission guards
    api/          typed client for /api/admin and /api/auth (cookie or bearer)
    i18n/         fr / en / ar catalogues for the interface; label resolution for the site's labels
    theme/        tokens, brand theming, dark mode
    ui/           our restyled components (from ReUI / beUI / Radix)
    fields/       one editor per field type (15), language tabs, list, group, reference, rich text
    screens/      sign-in, dashboard, pages, settings, collections, media, submissions,
                  builder, privacy, team, activity log, account
    builder/      canvas (live and outline), inspector, preview protocol
  index.html  vite.config.ts
docs/preview-protocol.md       the fk:* messages a client site implements for the live canvas
```

- The package builds to `dist/` (static files). `@frescokit/api` gets an `admin` option that serves them at `/admin` with a strict CSP, and a `siteUrl` option (`SITE_URL`) for previews and "view on site" links, sent in `/schema`.
- The starter and Legacy's server turn it on. Legacy's site copy gets the `fk:*` rename.

---

## 5. Order of work (small commits, each passes `npm run check`)

**API first**

1. `feat(api)`: cookie sessions next to bearer tokens (if question 2 is yes), with the `Origin` check.
2. `feat(api)`: `admin` option (static files at `/admin`, CSP, SPA fallback) and `siteUrl` in `/schema`.

**Foundations**

3. `feat(admin)`: package skeleton. Vite, React, Tailwind v4, the tokens, dark mode, fonts, the i18n catalogues, lint rules against left/right classes and `lucide-react`, Vitest with Testing Library.
4. `feat(admin)`: the UI kit. Library components installed, restyled and recorded with their licences (D34).
5. `feat(admin)`: the API client, sign-in with the e-mailed code, session expiry, account (profile, password).
6. `feat(admin)`: the shell. A sidebar built from the schema and permissions, breadcrumbs, Ctrl+K reaching every page, collection, setting and action, and the dashboard.

**Editing content**

7. `feat(admin)`: field editors for the 15 field types, with language tabs, text direction, required fields and help.
8. `feat(admin)`: the rich-text editor (Tiptap), with links and text direction.
9. `feat(admin)`: the page and settings editor. Hide or show sections, Ctrl+S, the unsaved-changes guard, history and restore, reset, and the live preview through draft tokens.
10. `feat(admin)`: collections. List with search and filters, add, duplicate, publish, drag to reorder, delete, references.
11. `feat(admin)`: the media library. Upload by drag and drop, kinds and folders, alt text per language, focus point, and the picker used by image and video fields.

**Forms and people**

12. `feat(admin)`: submissions. By type, status, detail with the consent proof, correction, CSV, delete.
13. `feat(admin)`: privacy. Person search, export and erase; the requests register with due dates and overdue marks; the processing register.
14. `feat(admin)`: team, roles and permissions, the activity log with filters and CSV.

**Page builder**

15. `docs`: `preview-protocol.md`, the `fk:*` messages and addresses.
16. `feat(admin)`: custom pages. List, routes with the check, templates, where links appear, languages and translations, duplicate, delete.
17. `feat(admin)`: the builder. Outline canvas, live canvas over the protocol, drag and drop, inspector from block fields, sections (layout, background, spacing), hero and SEO, warnings.
18. `feat(admin)`: blocks added to existing pages (top, after a section, end), with their history per language.

**Clients and checks**

19. `feat(starter,legacy)`: both servers serve the back office; Legacy's site copy speaks `fk:*`.
20. `test(admin)`: end-to-end tests (question 6) and the Legacy parity checklist, run against the starter (fr/en/ar, RTL) and Legacy.
21. `docs`: DECISIONS, ARCHITECTURE, ROADMAP. Then, with your OK, remove `clients/legacy/backoffice` (question 7).

---

## 6. Not in phase 3

- Hooks, the core/custom split and the fingerprint check (phase 4). Until then, a client can't add its own screens to the back office.
- The platform UI (phase 5) and the AI features (phase 8).
- Leads and payments (business modules, once two clients need them).
- The S3 / R2 storage adapter (still a TODO).
- The cookie banner on client sites (a front-end matter).
