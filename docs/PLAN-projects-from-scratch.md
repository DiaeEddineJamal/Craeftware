# Plan: projects from scratch (no template)

Status: proposed, not started. This is HANDOVER §6.1. Once Luzi answers the questions below, it is recorded as D126. The plan would live in `docs/PLAN-scratch.md`.

Luzi's ask (2026-12-20): creating a project starts with a choice.

- **From the FrescoKit template** is today's wizard: core, back office, front end and modules.
- **From scratch** is any folder Luzi picks or creates. Claude Code and Codex then work on it in Forge, with no template, core or modules attached.

## Goal

- A scratch project is a folder on the platform's list that only Forge works on. Forge gives it conversations, the terminal, the browser on a local address, instructions and memory, review and apply.
- A scratch project is never offered what belongs to the template: canvas, modules, upgrades, back office, the platform's run, its database, export.
- Template projects behave exactly as they do today.

## What exists today (checked in the code)

### Server (`apps/platform/server/`)

**`projects.ts`**

- `isProject` (line 16): a folder counts only if it has `core/manifest.json`.
- `ProjectSummary` (line 19): has no `kind`.
- `summarize` (line 83): when `isProject` is false (line 86), it returns `found: false` with empty fields, so a scratch folder would show as "folder missing" today. A found project reads `core/manifest.json` (`readManifest`, line 100) and `package.json` (line 101).

**`home.ts:9` `ProjectEntry`**: holds `path`, `url`, `canvas` and `database`. It has no `kind` and no `name`.

**`app.ts`**

- `entry(id)` (line 169): answers 404 `project_unknown` for an id that is not on the list.
- `projectRoot` (line 331): answers 404 `project_missing` unless `isProject(root)`. Every `/projects/:id/*` route that touches the folder goes through it, Forge's included (context, instructions, memory, uploads, images, terminals, browser, conversations, turns, steer, compact, apply, discard, `ai/skills`, `ai/image`). So a scratch project cannot use Forge at all today.
- `POST /projects` (line 247): answers 400 `not_a_project` without a manifest (line 249). `POST /projects/upload` (line 259) does the same (line 270).
- `GET /projects/:id` (line 306): calls `describeSite` and `hookNames` when `summary.found` is true (lines 311–312).
- `PATCH /projects/:id` (line 317): holds `url` and `canvas`. It needs no change.
- These routes only make sense for a template:
  - run: `GET /projects/:id/run` (348), `POST /projects/:id/run` (352) and `POST /projects/:id/run/stop` (367);
  - export: `GET /projects/:id/export` (376), through `zipProject`, which splits the project into its three folders (`export.ts:245`);
  - upgrades: `GET /projects/:id/upgrade` (406), `POST /projects/:id/upgrade` (416) and `GET /projects/:id/history` (432);
  - modules: `GET /projects/:id/modules` (445) and `GET /projects/:id/modules/included` (449, through `describeSite`), `PUT` and `DELETE /projects/:id/modules/:name` (942, 949), `POST .../promote` (956) and `POST .../from-library` (962).
- `GET` and `PUT /projects/:id/database` (lines 1045 and 1049) use `entry()`, not `projectRoot`.
- `POST /projects/:id/atelier/images/:img/save` (line 480) writes to `custom/assets/` (line 484).
- `POST /projects/:id/conversations/:cid/apply` (line 920) calls `writeIndex(root)` when a `custom/modules/*.module.json` was applied (line 928). That is a template action.
- `POST /projects/new` (line 973): the wizard. It answers 400 `folder_exists` when `projectsDir/projectName(site.name)` exists and is not empty (line 1003).
- `PUT /settings` (line 239) already answers 400 `folder_absolute` for a path that is not absolute.

**`files.ts`**

- `isReadOnly` (line 32) returns true for `core` and `core/…` first, then calls `readManifest(root).files`. `readManifest` (`packages/cli/src/core.ts:168`) throws when `core/manifest.json` is missing.
- `isReadOnly` is called by `listFiles` (line 37), `readFile` (line 55), `writeFile` (line 68) and Forge's `changes()` (`ai.ts:499`).
- **This is a hidden blocker.** On a scratch project, every AI run would throw when it lists its changes. Opening up `projectRoot` alone is not enough.
- `writeFile` creates new files only under `custom/` (line 74).

**`ai.ts`**

- `RULES` (line 46) starts "You are changing a FrescoKit client project". It talks about `custom/`, `core/`, `core/vendor`, module JSON and fr/en/ar.
- `rulesFor` (line 61) swaps in the commands rule by replacing the exact line `- Only edit files; don't run commands.\n`.
- `promptFor` (line 69) builds the prompt from `rulesFor(commands)`.
- `BROWSER_RULE` (line 109) says `browser_open` takes `"backoffice"` for the project's back office. Only the turn route adds it, through `opts.browser` (`ai.ts:883`; `app.ts:856`).
- The `Run` type (line 297) holds `root` and `copy`.
- `copyProject` (line 323) copies the whole folder except `SKIP` (line 41: `node_modules`, `dist`, `.git`, `uploads`) and `.env`, then runs `git init` in the copy.
- `changes()` (line 486) flags `core/…` paths itself (line 499) and also calls `isReadOnly`; either gives `reason: 'file_core'`.
- `check` (line 752) and `apply` (line 972) do not depend on the template.

`ai.run` is called from:

- `POST /projects/:id/ai` (route at `app.ts:649`, call at line 663);
- the turn route `POST /projects/:id/conversations/:cid/turns` (route at line 734, call at line 847).

**`browser-mcp.ts:42`**: the `browser_open` description mentions `"backoffice"`.

**`projectName`** (`packages/cli/src/create.ts:43`): turns a name into a folder name. A name with no Latin letters or digits (an Arabic name, for example) becomes `client`.

### UI (`apps/platform/src/`)

- **`api.ts`:** `ProjectSummary` (line 61) mirrors the server type, with no `kind`. `errorKey` (line 55) maps a server error code to `error_<code>`, so every new code needs an `error_…` key.
- **`App.tsx:116`:** `{ path: 'new', element: <NewClient /> }`. `atelier/:id` and `atelier/:id/:cid` lead to `AiPage` (lines 119–120).
- **`screens/NewClient.tsx`:**
  - `slug` (line 36) mirrors `projectName`;
  - `STEPS` (line 89) has 7 steps;
  - `NewClient` (line 99) posts to `/api/projects/new` (line 145) and navigates to `/projects/:id` (line 140).
- **`screens/Onboarding.tsx:212–222`:** `browse()` calls `browseFolder` (`desktop.ts:61`; the desktop picker, or `POST /api/system/pick-folder`). It falls back to typing the path on `picker_unsupported`. The button label is `t('browse')` (`messages.ts:390`).
- **`Shell.tsx`:**
  - `SECTIONS` is at line 72.
  - `found` (line 191) feeds the palette (line 198, `navigate('/projects/…')` at line 204) and the sidebar list (line 310, `to = '/projects/…'` at line 311, sub-sections at lines 318–333, the upgrades dot at line 327).
  - The "New" entry is at line 338. Its `isActive` is `pathname === '/new'`.
  - Labels: `nav_new_client` and `wizard_title` (`messages.ts:158–159`) both read "New client".
- **`screens/Workspace.tsx`:**
  - `Workspace` (line 159) has the six tabs (line 165);
  - the header has `CoreSeal` (line 188), `BackOfficeButton` (line 198) and Export (around line 200).
- **`screens/Dashboard.tsx`:**
  - `ProjectLink` (line 54) always links to `/projects/:id` and plays the entering wave;
  - `open` (line 119) navigates to `/projects/:id`;
  - the row shows `CoreSeal` and the upgrade link (lines 253–286);
  - the card shows health, stacks, versions, git and the upgrade footer (lines 374–431), and its menu has "set_url";
  - `AddProject` (line 438) shows `error_not_a_project` for any other folder.
- **`workspace/Atelier.tsx`:** `ProjectSwitcher` (line 27), `AtelierHome` (line 58) and `ProjectTree` (line 120) list every project with `found` true. A found scratch project appears there with no change.
- **`workspace/AiHelper.tsx`:**
  - `AiPage` (line 274) loads `GET /api/projects/:id` (line 279) and never looks at `p.found`;
  - it passes `projectId` to `BrowserPanel` (line 455);
  - image save shows `ai_img_saved` with the returned path (line 753);
  - `file_core` changes start unticked (line 1090).
- **`workspace/Browser.tsx`:**
  - `path` starts at `'/admin/'` (line 121);
  - it polls `GET /projects/:id/run` (line 134);
  - `ensureRun` (line 194) starts the run for `browser_open "backoffice"` (line 213);
  - the "Back office" menu group is at lines 330–345;
  - the empty state's "Start the run" is at line 429, with `br_empty_lead` (`messages.ts:961`), which talks about the back office.

**The brief:** BRIEF §2.6 says "Later, not now. For now FrescoKit only works with projects it created." This feature changes that sentence (Question 1).

## Proposed design

### Server

1. **Types.**
   - `ProjectEntry` gets `kind?: 'scratch'` and `name?: string`. A missing `kind` means template, so existing `platform.json` files keep working.
   - `ProjectSummary` (server and `src/api.ts`) gets `kind: 'template' | 'scratch'`.
2. **`summarize`.** For `entry.kind === 'scratch'`, return early with:
   - `found`: the folder exists and is a directory;
   - `name`: `entry.name ?? basename`;
   - `git(root)` when found;
   - `frescokit: null`, `packages: {}`, `installed: false`, `health: null`;
   - `core: { intact: true, problems: [] }`;
   - `upgrade: { available: false, packages: {} }`;
   - `stacks` in today's default shape.

   A missing scratch folder gives `found: false` with `kind: 'scratch'`, so the Dashboard's existing "folder missing" card covers it.

3. **`projectRoot`** accepts a scratch entry whose folder is a directory. Otherwise it answers 404 `project_missing`, as today.
4. **A small `templateOnly(id)`** answers 409 `template_only` when `entry(id).kind === 'scratch'`. Each template route calls it before its existing `projectRoot`/`entry` call. The database routes keep using `entry()`: a template project whose folder went missing still reads its database, as today. It applies to:

   | Route                                                                                  | Line in `app.ts` |
   | -------------------------------------------------------------------------------------- | ---------------- |
   | `GET /projects/:id/run`, `POST /projects/:id/run`, `POST /projects/:id/run/stop`       | 348, 352, 367    |
   | `GET /projects/:id/export`                                                             | 376              |
   | `GET /projects/:id/upgrade`, `POST /projects/:id/upgrade`, `GET /projects/:id/history` | 406, 416, 432    |
   | `GET /projects/:id/modules`, `GET /projects/:id/modules/included`                      | 445, 449         |
   | `PUT /projects/:id/modules/:name`, `DELETE /projects/:id/modules/:name`                | 942, 949         |
   | `POST /projects/:id/modules/:name/promote`, `POST /projects/:id/modules/from-library`  | 956, 962         |
   | `GET /projects/:id/database`, `PUT /projects/:id/database`                             | 1045, 1049       |

   These routes stay open to scratch projects:
   - all of `/atelier/*`;
   - `/terminals`, `/browser/*` and `/ai/*` (`ai/skills`, `ai/image`, run, cancel, apply);
   - `/conversations/*`;
   - `/activity` and `/open` (VS Code), which only need git or the folder;
   - `/files`, `/file` and `PUT /file`. No scratch screen calls them (Question 5). After step 5 they are safe: their only template rule left is `writeFile`'s "new files only in custom/", which simply refuses.

5. **`isReadOnly`** (`files.ts:32`) returns false first when `core/manifest.json` is missing, before the `core/` rule. Otherwise a scratch project's own `core/` folder would still be read-only.
6. **`GET /projects/:id`** sends `site: null` and `hooks: []` when `summary.kind === 'scratch'` (lines 311–312), and `kind` with the summary.
7. **`POST /projects/scratch`**, with body `{ name, path? }`. It is synchronous; no job is needed.
   - **Name.** `name` is trimmed, 1 to 80 characters, with no control characters. Otherwise it answers 400 `scratch_name`.
   - **Without `path`.** The folder is `projectsDir/projectName(name)`. If that folder exists and is not empty, it answers 400 `folder_exists` (the existing key, as the wizard does). Otherwise the folder is created (`mkdirSync` recursive, so a missing projects folder is made too), then `git init` runs in it (Question 3). A missing `git` is ignored.
   - **With `path`.**
     - It must be absolute, or the route answers 400 `folder_absolute` (existing code and key).
     - The path is resolved. If it exists and is not a directory, the route answers 400 `scratch_not_folder`.
     - A missing folder is created (no `git init`: Question 3 covers only folders FrescoKit names itself). An existing folder is used as it is, never changed.
   - **Paths refused** with 400 `scratch_folder_unsafe`, because every Forge run copies the whole folder (Question 7):
     - a drive or filesystem root;
     - the home folder itself;
     - the projects folder itself;
     - anything inside the platform's home (`home.dir`).
   - **Canonical path.** After the folder exists, the path is `fs.realpathSync.native`. On Windows this fixes the letter case (`c:\users` and `C:\Users` would otherwise be two ids, because `projectId` hashes the string), and it resolves links.
   - **Folders already known.**
     - A folder with `core/manifest.json` answers 400 `scratch_is_template`: add it as a FrescoKit project.
     - A folder already on the list answers 400 `project_exists`.
   - **Result.** The route pushes `{ path, kind: 'scratch', name }` and answers the summary.
8. **Image save** (`app.ts:480`): `assets/<file>` for scratch, `custom/assets/<file>` for a template (Question 6). The answer's `path` already feeds `ai_img_saved`.
9. **Apply** (`app.ts:928`): `writeIndex` runs only for a template project. A scratch repository may have its own `custom/modules/x.module.json`, and must not get a `custom/modules/index.ts` written into it.

### AI side (`ai.ts`)

The file rules follow the folder; there is no new option to thread through.

- **The run decides from the folder.** `ai.run` computes `template = fs.existsSync(path.join(root, 'core', 'manifest.json'))` once, like `isReadOnly`. A scratch folder is refused at creation when it has a manifest, so the two agree. The entry's `kind` decides only the routes and the UI.
- **A new exported `SCRATCH_RULES`.**
  - `rulesFor(commands, template = true)` picks between it and `RULES`, and `promptFor(request, context, commands, template = true)` passes it on. The defaults keep every existing caller and test unchanged.
  - The text:
    ```
    You are working on the project in this folder. Follow its own instructions (CLAUDE.md, AGENTS.md) when it has them.
    - You may change any file in the project and create new ones.
    - Only edit files; don't run commands.
    - When asked for an image, … (the same line as RULES)
    ${MEMORY_RULE}
    ```
  - It keeps the exact line `- Only edit files; don't run commands.\n`, so the commands swap in `rulesFor` still works. A test checks this.
- **`BROWSER_RULE` gets a scratch form, `BROWSER_RULE_SCRATCH`**, without "backoffice": "browser_open with a local address, such as a dev server you or the person started in the terminal". Line 883 picks one by `template`.
- **`changes()`.** Line 499 becomes `const core = isReadOnly(root, file)`, because `isReadOnly` already covers `core/`. With step 5, no scratch path gets `file_core`, so the untick at `AiHelper.tsx:1090` does nothing for scratch. There is no `Run` field and no new parameter.
- **`copyProject`.** When the folder is not a template, it also skips `.venv`, `venv`, `__pycache__`, `target`, `.next`, `build`, `.turbo` and `.cache` (Question 7). An arbitrary folder can hold heavy build or environment folders that would be copied on every run. Using `.gitignore` instead is left as `// TODO(frescokit): …`.
  - **Known limit:** `changes()` lists only what differs from the copy's start. A skipped folder is absent from the copy, so an AI that writes into, say, `build/` would show it as added, and Apply writes it back. That is acceptable: those are build folders.
- **The `browser_open` description** (`browser-mcp.ts:42`) stays as it is. For scratch, the panel answers a `"backoffice"` request with a clear error (see UI). Varying the description per project is not worth an environment variable.

### UI

- **Routes (`App.tsx:116`).**
  - `new` renders a new small `screens/NewProject.tsx`;
  - `new/template` renders today's `NewClient`, unchanged;
  - `new/scratch` renders `ScratchForm`, in the same file.
- **`NewProject`: the choice screen.**
  - A page header with `new_title` and the lead `new_choice_lead`.
  - Two large choice cards as links, each with a Phosphor icon and a title and lead:
    - `SquaresFour` with `new_from_template`;
    - `FolderSimplePlus` with `new_from_scratch`.
  - The cards are reachable by keyboard, with a visible focus ring. They have no entrance animation beyond the page's existing fade: this is not a rare moment.
- **`ScratchForm`.**
  - **Name** (`scratch_name`), required.
  - **Folder** (`scratch_folder`), optional, in `font-mono` with `dir="ltr"`:
    - **Browse…** (`browse`) uses the same `browseFolder` call and `picker_unsupported` fallback to typing as `Onboarding.tsx:212`;
    - picking a folder fills Name with the folder's base name when Name is empty;
    - while Folder is empty, a hint (`scratch_folder_new`) shows `projectsDir` + separator + `slug(name)`, reusing `slug` from `NewClient.tsx:36`; the separator is `\` when `session.platform === 'win32'`;
    - `scratch_folder_hint` says an existing folder is used as it is.
  - **Create** (`scratch_create`) is disabled while sending.
  - On a server error, the form shows `t(errorKey(e))` under the field it concerns (name or folder).
  - On success: a toast `scratch_created`, invalidate `['projects']`, then navigate to `/atelier/<id>`.
- **One helper, `projectHome(p)`, in `api.ts`.** It returns `/atelier/<id>` for scratch and `/projects/<id>` otherwise. Shell, Dashboard and Workspace use it.
- **Sidebar (`Shell.tsx`).**
  - In the list (line 310), a scratch project links to `projectHome(p)` and renders no `AnimatedSidebarMenuSub`. Its `isActive` is `pathname.startsWith('/atelier/<id>')`.
  - The palette item (line 204) uses `projectHome(p)`.
  - The "New" entry's `isActive` becomes `pathname.startsWith('/new')`, so it stays lit on `/new/template` and `/new/scratch`.
- **Workspace.** `Workspace` (`screens/Workspace.tsx:159`) answers `<Navigate to={projectHome(p)} replace />` once loaded when `p.kind === 'scratch'`, for an old link or a typed address.
- **Dashboard.**
  - `ProjectLink` takes `to` (from `projectHome`); `open` navigates to it.
  - Scratch rows and cards show:
    - the name and the path;
    - a small `project_kind_scratch` label in place of `CoreSeal`;
    - the git line.
  - Scratch rows and cards hide:
    - health, stacks, versions;
    - the upgrade and "not installed" footer;
    - the "set_url" menu item.
  - Remove stays.
  - A missing scratch folder shows the existing `project_missing` card.
- **Dashboard `AddProject` (line 438).** On `not_a_project` for a typed folder, the dialog shows a button `add_as_scratch` that posts `/api/projects/scratch` with `{ name: basename, path }` and opens Forge (Question 10).
- **Forge.**
  - `Atelier.tsx` needs no change.
  - `AiPage` shows `t('error_project_missing')` in place of the page when `!p.found`. Today a missing folder makes every panel fail one by one; this fixes it for both kinds.
  - `AiPage` passes `scratch={p.kind === 'scratch'}` to `BrowserPanel` (line 455).
- **`BrowserPanel`, when `scratch` is set:**
  - the run query is `enabled: !scratch`: no polling of `/run`;
  - the "Back office" group (lines 330–345) is hidden;
  - `path` starts at `/`;
  - the empty state shows `br_empty_scratch_lead` and no "Start the run" button;
  - `browser_open "backoffice"` answers `{ ok: false, error: 'This project has no back office: give a local address such as localhost:5173.' }` without calling `ensureRun`. Like the existing text at line 215, that is English for the AI, not a user-facing string.
- **RTL and look.**
  - Only logical properties (`ms-`, `text-start`).
  - The path is always `dir="ltr"`, and Arabic text is never forced to LTR.
  - Phosphor icons only. The directional icon in the choice cards' arrow, if one is added, gets `rtl:-scale-x-100`.

### i18n (`apps/platform/src/i18n/messages.ts`, each key in fr, en and ar)

| Key                           | fr                                                                                         | en                                                                                | ar                                                                 |
| ----------------------------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `new_title`                   | Nouveau projet                                                                             | New project                                                                       | مشروع جديد                                                         |
| `new_choice_lead`             | Comment voulez-vous commencer ?                                                            | How do you want to start?                                                         | كيف تريد أن تبدأ؟                                                  |
| `new_from_template`           | Depuis le modèle FrescoKit                                                                 | From the FrescoKit template                                                       | من قالب FrescoKit                                                  |
| `new_from_template_lead`      | Cœur, back-office, front-end et modules, prêts à l'emploi.                                 | Core, back office, front end and modules, ready to use.                           | النواة ولوحة الإدارة والواجهة والوحدات، جاهزة للاستخدام.           |
| `new_from_scratch`            | De zéro                                                                                    | From scratch                                                                      | من الصفر                                                           |
| `new_from_scratch_lead`       | N'importe quel dossier, sans modèle. Claude Code et Codex y travaillent dans Forge.        | Any folder, no template. Claude Code and Codex work on it in Forge.               | أي مجلد، دون قالب. يعمل عليه Claude Code وCodex في Forge.          |
| `scratch_name`                | Nom du projet                                                                              | Project name                                                                      | اسم المشروع                                                        |
| `scratch_folder`              | Dossier                                                                                    | Folder                                                                            | المجلد                                                             |
| `scratch_folder_new`          | Nouveau dossier : {path}                                                                   | New folder: {path}                                                                | مجلد جديد: {path}                                                  |
| `scratch_folder_hint`         | Un dossier existant est utilisé tel quel ; un dossier absent est créé.                     | An existing folder is used as it is; a missing one is created.                    | يُستخدم المجلد الموجود كما هو، ويُنشأ المجلد غير الموجود.            |
| `scratch_create`              | Créer et ouvrir dans Forge                                                                 | Create and open in Forge                                                          | إنشاء وفتح في Forge                                                |
| `scratch_created`             | {name} est prêt dans Forge                                                                 | {name} is ready in Forge                                                          | {name} جاهز في Forge                                               |
| `project_kind_scratch`        | De zéro                                                                                    | From scratch                                                                      | من الصفر                                                           |
| `add_as_scratch`              | L'ajouter comme projet de zéro                                                             | Add it as a project from scratch                                                  | أضفه كمشروع من الصفر                                               |
| `br_empty_scratch_lead`       | Tapez l'adresse locale d'un serveur lancé dans le terminal.                                | Type the local address of a server started in the terminal.                       | اكتب العنوان المحلي لخادم شُغّل في الطرفية.                          |
| `error_template_only`         | Réservé aux projets créés depuis le modèle FrescoKit.                                      | Only for projects made from the FrescoKit template.                               | متاح فقط للمشاريع المنشأة من قالب FrescoKit.                       |
| `error_scratch_is_template`   | Ce dossier est un projet FrescoKit : ajoutez-le depuis Projets.                            | This folder is a FrescoKit project: add it from Projects.                         | هذا المجلد مشروع FrescoKit: أضفه من المشاريع.                      |
| `error_scratch_name`          | Donnez un nom au projet (80 caractères au plus).                                           | Give the project a name (80 characters at most).                                  | أعطِ المشروع اسمًا (80 حرفًا على الأكثر).                             |
| `error_scratch_not_folder`    | Ce chemin est un fichier, pas un dossier.                                                  | That path is a file, not a folder.                                                | هذا المسار ملف وليس مجلدًا.                                         |
| `error_scratch_folder_unsafe` | Choisissez un dossier de projet, pas la racine, le dossier personnel ou celui des projets. | Pick a project folder, not a drive root, your home folder or the projects folder. | اختر مجلد مشروع، لا جذر القرص ولا المجلد الشخصي ولا مجلد المشاريع. |
| `error_project_exists`        | Ce dossier est déjà dans la liste.                                                         | This folder is already on the list.                                               | هذا المجلد موجود بالفعل في القائمة.                                |

- **Changed** (Question 9): `nav_new_client` becomes Nouveau projet / New project / مشروع جديد. `wizard_title` keeps its text.
- **Reused:** `browse`, `error_folder_absolute`, `error_folder_exists`, `error_project_missing` and `project_missing`.
- **Review:** the Arabic needs the same native review as the rest (HANDOVER §7).

### Tests

**`apps/platform/test/server.test.ts`: a new block "projects from scratch".**

- Creating one without `path` makes `projectsDir/<slug>` with a `.git` folder. A second create with the same name answers 400 `folder_exists`.
- An existing folder with files is used: its files are unchanged, and no `.git` is added.
- `path` errors:
  - a relative path answers 400 `folder_absolute`;
  - a file answers `scratch_not_folder`;
  - the projects folder, the home folder and a path inside `FRESCOKIT_HOME` each answer `scratch_folder_unsafe`.
- A folder with `core/manifest.json` answers `scratch_is_template`. A duplicate answers `project_exists`. An empty or 81-character name answers `scratch_name`.
- `GET /projects` shows `kind: 'scratch'` and `found: true`. After `rmSync` of the folder it shows `found: false` and no throw.
- `GET /projects/:id` has `site: null` and `hooks: []`.
- Every route in the table in step 4 answers 409 `template_only` (one table-driven test).
- `GET /projects/:id/database` on a template project whose folder was removed still answers 200, as today.
- Forge routes answer 200 on scratch: `atelier/context`, `conversations`, `terminals`, `ai/skills`.
- Saving an image writes `assets/<file>`.
- An old `platform.json` entry without `kind` reads as `kind: 'template'`.

**`apps/platform/test/server.test.ts`, block "the code tab's files":**

- `isReadOnly` on a folder without a manifest is false, `core/x.ts` included;
- on a template, `core/x.ts` is still true.

**`apps/platform/test/ai.test.ts`, with the fake CLIs:**

- A run on a scratch folder succeeds. Its review lists a `core/x.ts` it created, `allowed` and without `file_core`. Apply writes it.
- The prompt of a scratch turn has `SCRATCH_RULES`, and contains neither "FrescoKit client project" nor `"backoffice"`. A template turn still has `RULES` and `BROWSER_RULE`.
- `rulesFor(true, false)` contains the commands rule and not "Only edit files".
- A scratch copy leaves out `.venv/` and `target/`.

**UI (Vitest and Testing Library):**

- A new `screens/NewProject.test.tsx`:
  - both choices link to `/new/template` and `/new/scratch`;
  - the scratch form posts `{ name, path }` and navigates to `/atelier/<id>`;
  - a 400 shows its message.
- `screens/Dashboard.test.tsx`:
  - a scratch card has no seal and no upgrade, shows "From scratch", and links to `/atelier/<id>`;
  - `AddProject` on `not_a_project` offers `add_as_scratch`.

**e2e (`e2e/platform.spec.ts`):** New project, then From scratch, then a name, then Create. Forge opens, and the sidebar shows no sections under that project. Axe passes on the choice screen and the form, in light mode and in Arabic (in the existing dark/Arabic test).

## Order of work

Each commit passes `npm run check` and `npm run format:check`. Before the batch is committed, run `npm run build` and `npm run e2e`.

1. `fix(platform): a folder without a FrescoKit manifest has no read-only files`: `isReadOnly`, `changes()` using it alone, and their tests. It changes nothing for templates.
2. `feat(platform): scratch projects on the list (D126)`:
   - `ProjectEntry.kind` and `name`, `ProjectSummary.kind`, `summarize`;
   - `projectRoot` and `templateOnly` on the routes in the table;
   - `GET /projects/:id`, `POST /projects/scratch`, the image save path, apply without `writeIndex`;
   - the error keys and the server tests.
3. `feat(forge): neutral rules for scratch projects (D126)`: `SCRATCH_RULES`, `rulesFor`/`promptFor` with `template`, `BROWSER_RULE_SCRATCH`, the `copyProject` skip list, and the ai tests.
4. `feat(platform): New project starts with template or scratch (D126)`: `NewProject.tsx` with `ScratchForm`, the routes `/new`, `/new/template` and `/new/scratch`, the i18n keys, the `nav_new_client` text, and the UI test.
5. `feat(platform): scratch projects open in Forge (D126)`:
   - `projectHome`, the Shell list and palette, and the "New" active state;
   - the Workspace redirect;
   - Dashboard cards, rows and `AddProject`;
   - `AiPage` on a missing folder, and `BrowserPanel` without the back office;
   - the Dashboard test.
6. Tests and docs:
   - `test(e2e): a project from scratch`;
   - D126 in DECISIONS;
   - BRIEF §2.6, after Luzi's OK;
   - a note in ARCHITECTURE;
   - an "Added" line in the 0.9.0 section of `desktop/CHANGELOG.md`.
7. Check it in the running app (HANDOVER §3) with the real CLIs:
   - create a scratch project on a new folder, then on an existing non-FrescoKit repository picked with Browse, on Windows;
   - send a real message to Claude Code and to Codex in each, review, apply;
   - open the terminal and the browser on a dev server;
   - delete the folder and check the Dashboard and Forge.

## Questions for Luzi

1. **BRIEF §2.6 says FrescoKit only works with projects it created. May it change?**
   - (a) Yes: scratch projects are Forge-only folders, and the rest of the brief stays.
   - (b) No.
   - **Recommended: (a).** It is your own request. D126 records it, and §2.6 gets one line: "Projects from scratch are folders Forge works on, with no template features. Importing a project into the template stays later."
2. **Which folder can a scratch project use?**
   - (a) Only a new folder.
   - (b) A new folder by default, or any existing one picked with Browse.
   - **Recommended: (b).** Working on an existing folder is the main use. A FrescoKit project folder is refused with a hint to add it as one. Roots, the home folder and the projects folder are refused, because every Forge run copies the folder.
3. **Should a new folder be made a git repository?**
   - (a) No.
   - (b) Yes, for a folder FrescoKit names under the projects folder, and never for an existing or typed one.
   - **Recommended: (b).** It gives the dashboard a branch and change count and costs nothing. A folder the person chose stays untouched.
4. **Where do scratch projects appear?**
   - (a) In the same Projects list, with a small "From scratch" label, opening in Forge.
   - (b) In a separate sidebar group.
   - **Recommended: (a).** One list is the simplest. Scratch projects show no sections under them.
5. **Should scratch projects get the Code tab, Activity and Export?**
   - (a) Not in this pass: Forge only.
   - (b) Code and Activity now.
   - **Recommended: (a).** Forge already has the terminal and review, and "Open in VS Code" stays available from the API. The Code tab's write rule ("new files only in custom/") is a template rule that would need rethinking. Export is refused for now; a plain zip can come when it is needed.
6. **Where does "Save to project" put an AI image for a scratch project?**
   - (a) `assets/<file>` at the root.
   - (b) Ask each time.
   - **Recommended: (a).** It is simple and predictable. The toast shows the path, and the person can ask the AI to move it.
7. **What should Forge's working copy leave out of a scratch folder?**
   - (a) A fixed list on top of today's: `.venv`, `venv`, `__pycache__`, `target`, `.next`, `build`, `.turbo` and `.cache`.
   - (b) What `.gitignore` ignores.
   - **Recommended: (a)** now, with a `TODO(frescokit)` for (b). It covers the common heavy folders. (b) is better but needs care when the folder is not a git repository. A size warning at creation is not done for now.
8. **Should the AI rules for a scratch project keep "every text in French, English and Arabic"?**
   - (a) No: neutral rules, and the folder's own CLAUDE.md or AGENTS.md decides.
   - (b) Yes.
   - **Recommended: (a).** A scratch project is not a FrescoKit client. The person can add the rule in Forge's instructions.
9. **Should "New client" become "New project"?**
   - (a) Yes, for the sidebar entry and the palette (`nav_new_client`), and the choice screen is titled "New project". The template wizard keeps `wizard_title`.
   - (b) Keep it.
   - **Recommended: (a).** Clients are already called Projects (HANDOVER §4), and the entry now covers both kinds.
10. **When "Add an existing project" is given a folder that is not a FrescoKit project, should it offer to add it from scratch?**
    - (a) Yes, with one button in the error.
    - (b) No, only through New project.
    - **Recommended: (a).** It is one button that reuses the same route. Without it, the person is told "not a project" with no way forward.

## Risks and what will not be done

**Risks:**

- **Hidden manifest reads.** `isReadOnly` was found, and `describeSite` in `GET /projects/:id`. A grep for `readManifest(`, `describeSite(`, `hookNames(` and `isProject(` in `server/` is part of commit 2, and each hit is guarded or left template-only. Today's hits are `files.ts:34`, `projects.ts:86` and `:100`, and `app.ts:249`, `:311`, `:333`, `:442` and `:450`.
- **Large folders.** Each conversation copies the folder into the temp folder. A big folder the skip list misses will be slow and use disk. The unsafe-folder guard stops the worst cases (a root, the home folder).
- **Windows paths.** Two spellings of one folder would be two projects. `realpathSync.native` at creation prevents it for scratch; template entries keep today's behaviour.
- **A name with no Latin letters** (Arabic, for example) gives the folder `client`. The hint shows the folder before creating, and `folder_exists` stops a clash.
- **Old data.** Existing `platform.json` entries have no `kind`. Missing means template, and a test covers it.
- **The AI's browser tool** still lists `"backoffice"` in its description. On scratch it gets a clear error back and uses a local address.

**Not done:**

- turning a scratch project into a template project, or the reverse;
- importing an existing project's AI history (that is §6.2);
- running, deploying or exporting a scratch project from the platform, beyond the terminal and the browser on a local address;
- a Code tab, Activity tab or canvas for scratch projects;
- reading `.gitignore` for the working copy, and warning about folder size.
