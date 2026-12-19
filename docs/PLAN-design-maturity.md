# Plan: design maturity pass (after D95)

Luzi, 2026-12-19: "the design, the layouts… is not mature enough", aiming for Linear and Supabase. D95 set the palette and type; this pass fixes the structure: shell, navigation, settings, the wizard, lists, icons, motion and loading.

## What the audit found

**Both apps**

- The collapse toggle sits in an otherwise empty 42 px top bar, away from the sidebar it controls. Collapsed, the platform's footer truncates to "Fresc…".
- The top bar repeats the page title (breadcrumb "News", then an H1 "News" below it).
- Preferences (theme, language) are a long dropdown mixed with account and sign-out, styled like navigation. Nothing separates "where I go" from "how the app behaves".
- Loading is a centred spinner; empty states are a sentence in a dashed box.

**Platform**

- "New client" is both a sidebar item and a header button; every project in the sidebar has the same cube icon.
- The wizard's horizontal stepper is broken (numbers clipped inside their circles, connector lines under them), and step 1 is one input in a large empty page with a disabled Back button.
- One project card floats in a wide empty grid.

**Back office**

- Redundant icons: Site identity, Header & menu and Footer all use the same palette icon; every collection uses the same stack icon.
- "Pages" and "New pages" read as the same thing twice.
- Collection rows are separate cards with a drag handle, a thumbnail, a "Published" badge _and_ a published toggle saying the same thing.
- The filter field and status filter float apart; the list sits in a centred column that doesn't line up with the top bar.

## What the references do (sources in the research notes of this session)

- **Supabase Studio** (open source): sidebar 208 px, 32 px rows, 16 px icons at stroke 1.5, groups split by separators without headings, collapse control in the sidebar footer (expanded / collapsed / expand on hover), width animated in 100 ms. Project creation is **one panel with labelled rows**, not a stepper. Cards 176 px with a status badge; a cards/table toggle. Skeletons at the real size of what loads.
- **Linear**: `[` collapses the sidebar, the toggle lives at the sidebar's top. Preferences are their own settings screen with a grouped left nav (Account, Features, Administration), opened with G then S. Fewer, smaller icons; a dimmer sidebar so content wins; header actions always in the same place.
- **Vercel Geist**: Light / System / Dark as one compact segmented control; empty states are icon, title, one line, one "Verb noun" button; skeleton for known layouts, spinner only for one in-flight action; radii 6 / 12 / 16.
- **Emil Kowalski's standards**: press 100–160 ms, tooltips 125–200, menus 150–250, modals 200–500; ease-out `cubic-bezier(0.23, 1, 0.32, 1)`; nothing animated from the keyboard.

## The plan

### 1. Shared shell (`packages/ui`)

- **Sidebar header** holds the logo and the collapse toggle; `[` toggles it; collapsed, hovering the logo shows the expand control. No top-bar toggle.
- **Search** becomes the first sidebar row ("Search", `Ctrl K` keycap), like Linear; the top bar goes.
- **Page header** (one row, 48 px): breadcrumb or title at the start, the page's actions at the end, the same place on every screen. No repeated H1.
- **Settings dialog** (Claude desktop / Linear style): a large dialog (about 880 × 600) with a left list of sections and the section on the right. Opened from the sidebar footer and `Ctrl ,`.
  - _General_: Appearance as three preview cards (Light, Dark, System), Language as a select.
  - _Keyboard shortcuts_: the list.
  - Back office adds _Account_ (name, e-mail, role, password, sign-out moves here or stays one click away in the footer menu).
- **Sidebar footer**: one row: avatar or app version, and a settings button. The dropdown with theme and language radios goes.
- **Rows 32 px, icons 16 px**, group gaps from the 4 px scale; group headings only where they help; the sidebar one step dimmer than the page.
- **Skeletons** for anything with a known layout (cards, rows, the editor); the Thinking orbs stay for AI and generation waits only. _This changes BRIEF §4.5 ("Thinking orbs is the single loader"): needs Luzi's OK._
- **Empty state** component (Geist pattern): icon, title, one line, one "Verb noun" button.
- **Motion tokens** from the standards above: 120 ms hover, 160 ms menus, 200 ms dialogs, 150 ms sidebar width, one ease-out curve; tab contents switch instantly.

### 2. Platform (`apps/platform`)

- **Sidebar**: "Clients" with a `+` beside its heading (no second "New client" item); each project shows a **monogram in its client's brand colour** instead of the same cube.
- **Wizard**: two columns. On the start side, a **vertical list of the seven steps**, each showing its number or a check and, once done, its answer ("Stacks · Express, built by hand"), so it doubles as the summary and lets you jump back. On the end side, the current step in a panel with Back / Next in its footer. No connector lines. Built on Radix with our tokens; none of the libraries has a free wizard stepper (beUI's "Adaptive Stepper" is a number input).
- **Dashboard**: Supabase-style cards (fixed height, status badge, ⋯ menu) with a cards / list toggle kept per machine; skeleton cards while loading; a real empty state.
- **Workspace**: page header with the project name, core seal and actions; tabs in the header row, not a floating pill group; the canvas edge to edge.
- **Entering a project**: libraries.dev **Distortion waves** (already listed in BRIEF §4.5 for exactly this), in terracotta and neutrals instead of its rainbow default, falling back to a crossfade under reduced motion.
- **Upgrades**: Beautiful UI's **Code Block / Diff Table** patterns for the diff, restyled (MIT, copy-paste).

### 3. Back office (`packages/admin`)

- **Nav icons**: one distinct icon per fixed item; settings screens and collections get distinct icons by kind (identity, header, footer, collections) and an optional `icon` a site definition may name. No two rows with the same glyph.
- **"New pages"** renamed to what it is (page builder pages), or merged under Pages with a filter.
- **Lists as tables**: one bordered table with 44 px rows (thumbnail, title, status, updated, ⋯), a toolbar with search and the status filter together, the published toggle as the only status control. Drag handle only where order matters.
- **Dashboard and editor** on the new page header; the editor's language tabs and save state in the header's action slot.
- **Settings dialog** replaces the user dropdown's theme and language items.

### 4. Icons

- **Keep Phosphor** (MIT; BRIEF §4.4 decided it). The problem is how many and which, not the set: regular weight at 16 px in nav, fill only for the active item, no icon on section headings, buttons or badges unless it carries meaning. The alternatives found (Hugeicons free, Iconoir, Tabler) are MIT but not clearly better; Geist icons and Central Icons have no open licence.

### 5. Not used

- **Rare UI** still can't be used: its licence is now stated, but it is MIT **plus the Commons Clause and a required visible link to rareui.com** on every project that ships a component (rareui.com/terms, its LICENSE). That would put a credit link on every client's back office and forbids redistributing the components inside our packages.
- beUI components arrive with `lucide-react` imports: each one brought in gets Phosphor instead, as before.

### 6. Order, commits and checks

1. Shared shell, settings dialog, page header, skeleton, empty state, motion tokens (`packages/ui`).
2. Platform: sidebar, dashboard, wizard, workspace, entering a project.
3. Back office: nav, lists, dashboard, editor header, settings.
4. Tests and end-to-end updated (selectors that follow the new structure), axe in light, dark and Arabic, screenshots of every screen in both themes and in Arabic, `npm run check`, format check, e2e.
5. Decisions D96 (shell and settings), D97 (wizard), D98 (loading: skeletons), D99 (Rare UI rejected again, with its licence); `@frescokit/admin` 0.4.0 with its upgrade note; ROADMAP and ARCHITECTURE.

Small commits per step; nothing pushed without asking.
