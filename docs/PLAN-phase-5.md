# Phase 5 plan: the platform UI

Status: **questions answered 2026-12-18**, all as recommended (DECISIONS D44–D49). Waiting for the go-ahead to start coding.

BRIEF §4, §8 step 5: the home dashboard, the new-client wizard, the project workspace (canvas, side panel, code tab with Monaco), the Ctrl+K palette and the upgrades diff.

---

## 1. What the investigation found

### What exists

- `@frescokit/cli` is what the platform drives: `create`, `planUpgrade` (changed files, a diff, the upgrade notes), `applyUpgrade`, `readManifest`, and the core check (phase 4, D43).
- A client project knows its FrescoKit and package versions (`core/manifest.json`), and its site definition is TypeScript in `custom/site/`.
- The back office already has the UI layer the platform needs: beUI's components edited to our rules, our tokens, dark mode on `#191919`, fr / en / ar with RTL (`packages/admin/src/ui`, `src/lib`, `src/i18n`).
- `apps/` is empty.

### What the brief asks that has no engine behind it yet

- **Stacks.** Only Express exists; Nest and Spring Boot are phase 7. No front end is generated today: the brief says the front end's design is built by hand.
- **Modules.** The engine is one package. What a project "has" is what its site definition declares (pages, collections, settings, forms, the page builder) plus the platform modules (sign-in, media, privacy, team). Business modules (leads, payments, test drives) don't exist yet, and defining new ones is the module builder (phase 6).
- **Last deploy.** Deployment belongs to the DevOps platform (BRIEF §2.5, phase 9): FrescoKit can't know when a client was deployed.

BRIEF §8 warns: "If the dashboard and canvas are built before real modules exist, every block on them is fake." So this plan shows **only what is real**, and leaves room for what comes later.

### The libraries, checked on 2026-12-18

| Need                                  | Library                                                          | Licence                             | Notes                                                                                           |
| ------------------------------------- | ---------------------------------------------------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------- |
| Wizard steps                          | ReUI `stepper`                                                   | MIT                                 | Self-contained (Radix), unlike ReUI's data grid (D37)                                           |
| Folder tree                           | ReUI `tree`                                                      | MIT                                 | `@headless-tree/core`; beUI also has `file-tree`                                                |
| Upgrade history                       | ReUI `timeline`                                                  | MIT                                 | Self-contained (Radix)                                                                          |
| Diff, AI-ready                        | beUI `file-diff`, `tool-approval`, `approval-card`               | MIT                                 | Shiki for highlighting; Lucide to swap for Phosphor, as in phase 4                              |
| Health charts                         | beUI `status-bar`, `sparkline`, `heat-calendar`                  | MIT                                 | No Lucide                                                                                       |
| Canvas look, diff block               | beautifului flowchart, code block with unified diff              | MIT (`/license`)                    | **Copy-paste only**, no registry. Whether its flowchart can drag, pan and connect is not stated |
| Module blocks, brand colours, confirm | Bencho action node, palette, slide to confirm, checklist, search | "Free under MIT" on each block page | Bencho's licence page is empty; no install command (copy-paste). Record that in D34             |
| Loader                                | libraries.dev `thinking-orbs`                                    | MIT (npm)                           | Already in the back office                                                                      |
| Generating                            | libraries.dev `border-beam`, `img-fx` + `three`                  | MIT (npm)                           | `three` is large: loaded only on the wizard's last step                                         |
| Entering a project                    | libraries.dev `distortion-waves`                                 | MIT                                 | WebGL2; skipped under reduced motion                                                            |
| Code view                             | Monaco (`@monaco-editor/react`)                                  | MIT                                 | The brief's fallback for code                                                                   |
| Canvas engine (not in the brief)      | React Flow (`@xyflow/react`)                                     | MIT                                 | Drag, pan, zoom, connections, keyboard; question 5                                              |

---

## 2. Questions (answered 2026-12-18: every recommendation taken, D44–D49)

1. **Where the platform runs.**
   - **Recommended: a local app** on each developer's machine: `npm run platform` starts a small server on `127.0.0.1` with the UI. It reads and writes project folders, runs npm and git there, and opens VS Code. That's what the brief's "Open in VS Code" and AI detection (phase 8, "on the user's machine") need. The team shares projects through git, not through FrescoKit.
   - **Alternative:** a shared server for the team. Then it can't open VS Code or see local CLIs, and it needs its own sign-in and storage.
2. **Where projects live.**
   - **Recommended:** new projects go in a folder you choose once (default `~/FrescoKit/clients`). Any project FrescoKit made can be added by its path (a colleague's clone). The list, canvas positions and settings live in `~/.frescokit/` (JSON), never inside a client's repo.
   - **Alternative:** a single fixed folder, no adding by path.
3. **Stacks in the wizard.**
   - **Recommended:** the wizard shows every stack from the brief, with only what exists selectable: back end **Express**; Nest and Spring Boot shown as "phase 7". Front end: **"built by hand"** is the only choice for now; Next.js, React and HTML are recorded as the intended stack in the project's manifest, and no front-end code is generated.
   - **Alternative:** also generate a small Next.js front end wired to the public API (fr / en / ar, RTL, previews) in this phase. That's a front-end generator: a large piece of work of its own.
4. **Modules: what the wizard and canvas offer.**
   - **Recommended: only real ones.**
     - The wizard's modules step switches on what the starter already has: a news collection, a contact form, a newsletter, the page builder. Platform modules (sign-in, media, privacy, team) are always on.
     - The canvas shows the project's real blocks, read from its site definition: each page, collection, settings group and form, the page builder and the platform modules, with their links (a reference field joins two collections; a form block sits in the builder).
     - The side panel shows a block's fields, settings, package version and the hooks the client wrote for it (read from `custom/hooks.ts`).
     - Adding a new kind of block is the module builder (phase 6).
   - **Alternative:** also show the business modules to come (leads, payments, test drives) as greyed "coming" blocks.
5. **The canvas engine.**
   - **Recommended: React Flow** (`@xyflow/react`, MIT) for dragging, panning, zooming, connecting and keyboard access, **drawn with beautifului's flowchart style and Bencho's action node** for the blocks. React Flow isn't in the brief's list, so this needs your OK, and goes into D34.
   - **Alternative:** beautifului's flowchart alone, copied and extended by hand for drag, pan and connections.
6. **One UI layer for the back office and the platform.**
   - **Recommended:** move the back office's UI layer (beUI copies, our components, tokens, fonts, the theme and the language machinery) into a private workspace package, `packages/ui`. Both apps import it; Vite bundles it into each. It is never vendored into client projects (the back office ships built).
   - **Alternative:** copy it into the platform. Two copies drift.

---

## 3. Design

### The local server (`apps/platform/server`)

- **Express on `127.0.0.1` only**, port 4400. It serves the UI and a JSON API for it.
- **Security**, because it can run commands and write files:
  - A random token per launch, given in the address `npm run platform` prints and kept in an httpOnly cookie.
  - The `Host` and `Origin` headers must be `localhost` / `127.0.0.1`, which stops other websites and DNS rebinding.
  - Only folders in the project list are touched. No path may leave the project; no write ever lands in `core/` or a fingerprinted file (checked by the server, not just the UI).
- **Reading a project:**
  - The manifest, the packages and FrescoKit versions.
  - git: branch, uncommitted changes, last commit.
  - The core check.
  - Whether an upgrade is available.
  - **The site definition**, through the project's own build and engine: `npm run build`, then a child Node process in the project imports `dist/custom/site/index.js` and returns a summary (pages, collections with their fields, settings, forms, languages, brand). No TypeScript loader of ours; each project is read with its own engine version.
- **Running:** `create`, `planUpgrade`, `applyUpgrade`, `npm install`, `npm run build`, the check, and `code <folder>` for VS Code. Long jobs stream their output (server-sent events) to the UI.

### The UI (`apps/platform`)

- React 19, Vite, Tailwind 4, Phosphor icons, on `packages/ui` (question 6): the same density, dark mode and motion rules as the back office.
- Interface in French, English and Arabic (RTL), through the same catalogue machinery.
- **Home dashboard:** a card per client, showing:
  - its stacks;
  - its modules (from the site definition);
  - its package versions: "on api 0.2.0", with an "upgrade available" badge;
  - its health: core intact, uncommitted changes, last commit, and an optional production URL whose `/api/health` is pinged.
  - "Last deploy" reads **not connected** until the DevOps hand-off (phase 9).
- **New client wizard** (ReUI stepper):
  1. name;
  2. stacks (question 3);
  3. modules (question 4);
  4. brand tokens: the primary colour (Bencho palette), the logo, the font name for the front end, or import a W3C design-tokens JSON;
  5. languages: fr / en / ar, and the default;
  6. generate.

  The CLI gains `create` from these options: it writes `custom/site/index.ts` from the starter's parts. While generating: border beam on the card and the image-generation effect, then into the workspace.

- **Project workspace** (entering it: distortion waves, the one transition the brief allows):
  - **Canvas:** the real blocks and their links (question 4). Positions are saved in `~/.frescokit/`, and the canvas is the one place allowed a little play.
  - **Side panel:** fields, settings, version, hooks.
  - **Code tab:**
    - the folder tree, and Monaco to view and edit;
    - `custom/` files are editable and saved to disk, with nothing committed;
    - `core/` and the fingerprinted files are read-only;
    - "Open in VS Code".
  - **Upgrades view:**
    - the changed files;
    - the diff (beUI file diff / beautifului code block);
    - each package's notes;
    - slide to confirm, then apply, `npm install`, build and check, with live output;
    - the version history as a timeline (from git).
- **Ctrl+K:** every action (open a project, new client, upgrade, check, build, open in VS Code, switch theme or language). It opens instantly, as in the back office.

### Tests

- The server, against generated projects in temporary folders: the token and Host/Origin checks, refusing writes to `core/`, the project summary, create, upgrade.
- Component tests for the screens.
- Playwright: wizard → dashboard → workspace → code tab → upgrade, with axe in light, dark and Arabic.

---

## 4. Order of work (small commits, each passes `npm run check` and `npm run e2e`)

1. `docs`: these answers in DECISIONS, the licences in D34.
2. `refactor(ui)`: `packages/ui` from the back office's layer; the back office imports it; its tests and e2e unchanged.
3. `feat(platform)`: the local server (token, Host/Origin checks, project list), reading a project (manifest, git, check, site summary), with tests.
4. `feat(platform)`: the app shell (sidebar, theme, languages, Ctrl+K) and the home dashboard.
5. `feat(cli)`: `create` from wizard options (name, languages, modules, brand), generating the site definition.
6. `feat(platform)`: the new client wizard, with the generating moment.
7. `feat(platform)`: the workspace canvas and side panel.
8. `feat(platform)`: the code tab (tree, Monaco, read-only core, saving custom files, VS Code).
9. `feat(platform)`: the upgrades view and the version timeline.
10. `test(platform)`: end to end, axe in light, dark and Arabic.
11. `docs`: DECISIONS, ARCHITECTURE, ROADMAP, a README for running the platform.

---

## 5. Not in phase 5

- Defining new modules and custom code slots: phase 6 (module builder).
- Nest and Spring Boot, and any front-end generator: phase 7, unless question 3 says otherwise.
- AI help (detecting Claude Code / Codex CLI): phase 8.
- Deploying, and "last deploy": the DevOps platform hand-off, phase 9.
- Importing projects FrescoKit didn't make (BRIEF §2.6).
