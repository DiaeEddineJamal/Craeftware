# Cræftware: instructions for Claude Code

The platform is **Cræftware** on screen and **Craeftware** where "æ" is not safe: the repository, the `@craeftware/*` packages, the CLI, the `CRAEFTWARE_*` variables, `~/.craeftware` and the core of client projects (D215, D218). It was FrescoKit until 0.12.0: older decisions, plans and changelog entries say so, and a few places still read the old names on purpose (D218).

Read `docs/BRIEF.md` first. It is the source of truth. Anything marked **Decided** there is not reopened without asking Luzi.
Then read `docs/ROADMAP.md` to see which phase is in progress, and `docs/DECISIONS.md` before changing anything structural.

## How to work

- Show a short plan (files, packages, order) and wait for an OK before coding a new phase.
- Small, reviewable commits. Before each commit, test what it changed (the related test files, and a typecheck if types changed). Run the full `npm run check` once per batch, before Luzi tests it or anything is pushed (D168).
- **Never push, publish a package or delete anything without asking first.**
- When the brief is unclear or contradicts itself, ask. Don't guess on architecture.
- Nothing goes into Craeftware until two real client projects need it. Build the simplest thing that works, and mark anything deliberately left for later with `// TODO(craeftware): …`.
- Record every decision in `docs/DECISIONS.md` (what, why, alternatives) and keep `docs/ARCHITECTURE.md` and `docs/ROADMAP.md` current.

## Reference code

- The Legacy repos are cloned read-only at `C:\Users\Luziv\reference\`. Read them, never edit, commit or push there. Write Craeftware code fresh here.
- **GMP is AGPL-3.0: feature ideas only, never copy its code.**
- Nothing Legacy-specific goes into a `@craeftware/*` package: no Legacy pages, collections, colours, texts, logo, submission types or reserved routes. Those belong to a site definition.

## Core vs custom (BRIEF §2.2)

- Generated client projects have a `core/` the platform owns and a `custom/` the client owns.
- **Never edit `core/` in a generated project.** Client quirks go in hooks in `custom/`. A real core change is a module upgrade made here, in Craeftware, for every client.

## Languages (BRIEF §5)

- French, English and Arabic from day one. Arabic is right-to-left.
- Every user-facing string (API errors, validation messages, emails) goes through a message catalogue, never a hard-coded French or English string.
- In UI code: CSS logical properties only (`margin-inline-start`, `text-align: start`), never left/right.

## UI rules (from phase 3 on; BRIEF §4)

- Feel: Linear / Vercel dashboard. One neutral grey scale, **one** accent colour (terracotta on the platform, the client's colour in the back office), **one** font (Texturina in the platform (D216), Geist in the back office, plus Geist Mono for versions, paths, shortcuts and code only), Tailwind. The design language is D95. Dark mode from day one.
- Restyle every library component with our tokens. Nothing may look like default shadcn.
- **Icons: Phosphor (`@phosphor-icons/react`) only. Never Lucide.**
- Libraries: ReUI as the base, beUI for motion, libraries.dev only for AI moments, the 8 listed free Bencho blocks, beautifului for canvas and diffs (check its licence first). The fallbacks are cmdk, react-resizable-panels, react-arborist, Monaco and Radix. **Free tiers only**: check that every component installs without a Pro key, and record its licence in `docs/DECISIONS.md`. Rare UI is allowed since D99 (keep its credit in Settings → About and its notice in each copied file); coss ui and Lucide are not used; transitions.dev is a timing reference only.
- Follow the ui-skills rules (ui-skills.com) and the design system checklist (designsystemchecklist.com).

## Motion rules (Emil Kowalski, BRIEF §4.3)

- Motion is rare and fast. Never animate anything triggered from the keyboard: the Ctrl+K palette opens instantly.
- UI animations stay under 300 ms. A tooltip waits before opening; once one is open, the next ones open instantly.
- Delight only for rare moments: AI working, a project generating, entering a project.
- Respect `prefers-reduced-motion` everywhere.

## Commands

```
npm install
npm run check        # typecheck + lint + tests
npm run build        # tsc -b, builds every package to dist/
npm test             # Vitest; API tests start an embedded Postgres unless TEST_DATABASE_URL is set
```
