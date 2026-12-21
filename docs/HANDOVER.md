# FrescoKit handover (2026-12-20)

This file lets a new Claude Code session, on another machine, carry on exactly where the last one stopped, with the same quality. Read it whole before doing anything. Then read `CLAUDE.md`, `docs/BRIEF.md`, `docs/ROADMAP.md` and `docs/DECISIONS.md` (at least D95 to D117) as `CLAUDE.md` says.

The person you work with is **Luzi** (the repository owner). They write in English, often by voice, so messages can be long and loosely punctuated: read for intent. They test the app themselves while you work and send screenshots of what is wrong.

---

## 1. First steps on the new machine

1. **Get the code.** Everything is pushed to `origin/main` (with Luzi's OK) and CI is green there: the work up to `80866f6`, this file (`add1078`), and two CI fixes after it: `7c57f7d` (on Linux and macOS the Sinopis terminal runs its shell without a prompt, as on Windows; an interactive shell wrote its `$ ` prompt into the output) and `cb1dae6` (the e2e accessibility check waits for fades to end, ignoring looping animations, so CI's faster runner no longer scans a sidebar item mid-fade). Clone or pull, then check `git log --oneline -5`.
2. **Tools.** Node 22+ (the old machine ran Node 24 and npm 11), git, a JDK 21+ for the Spring Boot tests (the old machine had Temurin 25), Rust stable with the MSVC toolchain for the desktop app, Microsoft Edge (Playwright uses `channel: msedge` locally). No Docker is needed locally (CI builds the Docker images).
3. **AI CLIs, signed in with Luzi's subscriptions.** Claude Code (`npm install -g @anthropic-ai/claude-code`) and Codex (`npm install -g @openai/codex`). On the old machine an interrupted npm update had left Codex without its `codex` command; if `codex --version` fails, reinstall it.
4. **Install and verify:** `npm install`, then `npm run build`, `npm run check`, `npm run format:check`, `npm run e2e`. All four passed on the old machine at `80866f6` (446 tests passed, 4 skipped; 18 end-to-end tests passed).
5. **Secrets that do not travel with git:**
   - The Tauri updater signing key lives at `%USERPROFILE%\.tauri\frescokit-updater.key` (no password). Copy it by hand from the old machine if releases will be built locally. Never commit it, never paste it anywhere. CI uses the `TAURI_SIGNING_PRIVATE_KEY` GitHub secret instead (whether Luzi has added it is not known; without it CI builds without updater files).
   - GitHub: the repository is `DiaeEddineJamal/FrescoKit` (private), on Luzi's **personal** account `DiaeEddineJamal`, not their work account. `gh auth login` with the personal account.
6. **Memory.** The old machine kept Claude memory files outside the repo; they do not travel. Everything in them that matters is in §2 and §6 below. If you keep memory on the new machine, start it from those sections.
7. **Reference repos (read-only):** the Legacy repositories were cloned at `C:\Users\Luziv\reference\` on the old machine. They are only needed for importer work (D89 to D94); never edit, commit or push there.

---

## 2. How Luzi wants you to work (rules and preferences)

These come from `CLAUDE.md`, `docs/BRIEF.md` and Luzi's standing instructions. Follow them exactly.

### Planning and decisions

- `docs/BRIEF.md` is the source of truth. Anything marked **Decided** there is not reopened without asking Luzi.
- For a new phase or a large feature: show a short plan (files, packages, order) and wait for an OK. Large plans go in `docs/PLAN-*.md` with questions and a recommended answer for each (see `docs/PLAN-harness.md`).
- When the brief is unclear or contradicts itself, ask; never guess on architecture.
- Build the simplest thing that works; nothing goes into FrescoKit until two real client projects need it. Mark deliberate deferrals with `// TODO(frescokit): …`.
- Every decision goes in `docs/DECISIONS.md` (what, why, alternatives, who decided). Decisions you take yourself say "Decided by: Claude … open to review". Keep `docs/ARCHITECTURE.md` and `docs/ROADMAP.md` current (both are behind: see §7).

### Permissions

- **Never push, publish a package or delete anything without asking first.**
- Luzi has at times given a standing "autonomous mode": when a phase's checks all pass, push, confirm CI is green, then start the next phase taking the recommended answers (recorded in DECISIONS as "Luzi (delegated…)"). Even then: no deletions and no package publishing without asking. **Current state:** on 2026-12-20 Luzi said "I need you to fix things first" before any release. Do not push or release v0.9.0 until Luzi says so.

### Commits

- Small, reviewable commits. **Every commit passes `npm run check`** (typecheck + lint + tests). Also run `npm run format:check` (CI runs it, `check` does not) and, before a batch is committed, `npm run build` then `npm run e2e`.
- Judge success by the captured exit code, never through a pipe: `npm run check > log 2>&1; c=$?`.
- Message style: `feat(forge): …`, `fix(desktop): … (D113)`, the decision numbers in parentheses, a short bullet body, and the line `Co-Authored-By: Claude <model> <noreply@anthropic.com>` at the end.

### Releases (desktop app)

- Every release carries an organised changelog section in `desktop/CHANGELOG.md` (`## <version>` with `### Added`, `### Changed`, `### Fixed`), written in plain language for colleagues who install the app, **no emojis**. The release workflow fails without that section.
- Bump the version in `desktop/package.json` and `desktop/src-tauri/Cargo.toml` (and the `frescokit` entry of `Cargo.lock`); `tauri.conf.json` reads it from `package.json`.
- Tag `v<version>` and push the tag: `.github/workflows/desktop.yml` builds the Windows installer, creates a draft release, runs `desktop/scripts/smoke.mjs` on the real installer, and publishes only if the smoke test passes (D113).
- Watch CI after pushing (`gh run watch <id> --repo DiaeEddineJamal/FrescoKit --exit-status` with the personal account's token).

### Product rules

- **Core vs custom (BRIEF §2.2):** a generated client project has `core/` (FrescoKit's) and `custom/` (the client's). Never edit `core/` in a generated project; quirks go in hooks in `custom/`. Exception decided in D116: inside Sinopis, the AI may edit `core/`, with a warning in review, and core files are not ticked by default.
- **Languages (BRIEF §5):** French, English and Arabic from day one, Arabic right to left. Every user-facing string goes through a message catalogue (`apps/platform/src/i18n/messages.ts` for the platform: each key has `fr`, `en`, `ar`). Never hard-code a user-facing string.
- **CSS:** logical properties only (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`, `text-start`), never left/right. ESLint bans physical-direction classes. Mirror directional icons with `rtl:-scale-x-100`.
- **Look (BRIEF §4, D95):** a Linear/Vercel dashboard feel. One neutral grey scale (no warm cast: Luzi rejected the brownish greys), **one** accent (terracotta `#b4532a` on the platform, the client's colour in the back office), **one** font (Geist; Geist Mono only for versions, paths, shortcuts, code). Tailwind. Dark mode from day one (page `#191919`). Restyle every library component with our tokens; nothing may look like default shadcn.
- **Icons:** Phosphor (`@phosphor-icons/react`) only. Never Lucide (ESLint bans it). When copying a component that uses Lucide, swap every icon for its Phosphor equivalent.
- **Motion (BRIEF §4.3, Emil Kowalski):** rare and fast, under 300 ms; nothing triggered from the keyboard is animated; tooltips wait before opening, then the next ones open instantly; delight only for rare moments (AI working, a project generating, entering a project); respect `prefers-reduced-motion` everywhere.
- **Libraries (BRIEF §4.5, D34, D99):** ReUI as the base, beUI for motion and AI/agent components, libraries.dev only for AI moments, the 8 listed free Bencho blocks, Beautiful UI patterns for canvas and diffs, Rare UI (allowed since D99, keep its notice in each copied file and its credit in Settings → About). Fallbacks: cmdk, react-resizable-panels, react-arborist, Monaco, Radix. **Free tiers only**: check each component installs without a Pro key, record its licence in DECISIONS. coss ui is not used; transitions.dev is a timing reference only. **GMP is AGPL-3.0: feature ideas only, never its code.**
- **Desktop app:** Tauri 2 and Rust, **never Electron** (do not suggest it). It shows exactly the web platform's screens; fast and light.
- **"Clean"**: when Luzi says "clean", remove build output and caches (`dist/`, `*.tsbuildinfo`, Vite/Vitest caches, Playwright results, `desktop/src-tauri/target`, `desktop/build/runtime`, scratch server state), keep `node_modules` and anything not regenerable (`~/.frescokit` projects and conversations), list anything ambiguous first, and report the space freed.

---

## 3. The methodology that produced the current quality

This is how the last sessions worked. Keep doing it.

1. **Read before changing.** Read the files you will touch and the decision entries that govern them. Use parallel readers (subagents or a workflow) for wide surveys; read the exact lines yourself before editing.
2. **Check facts against the real tools, not memory.** Examples from the last sessions:
   - CLI flags were read from `claude --help` and `codex exec --help`, and behaviour measured with real runs (`echo "how are you" | claude -p --output-format stream-json --verbose … > run.jsonl` and parse the `usage` of the last assistant message). That is how the context was cut from 50.5K to 15.5K, and how loading all claude.ai connectors was measured at 618K tokens without tool search versus 38K with it.
   - Fast mode: Claude Code takes `--settings` with `{"fastMode":true}`; the result event's `fast_mode_state` stayed `off` on Luzi's account (Fast needs usage credits), so the app never claims Fast is on. Codex takes `-c service_tier=priority` (verified with a real run).
   - Links were checked with `curl -A "Mozilla/5.0" -o /dev/null -w "%{http_code} %{redirect_url}"`.
   - `claude mcp list` was run to see the shape of its output before parsing it.
3. **Edit precisely.** Changes were made with the Edit tool, or with small Node scripts that replace an exact string and throw if it is not found (`if (!s.includes(a)) throw new Error(a)`), so a stale match fails loudly instead of editing the wrong place. After every edit: `npx prettier --write <files>`, then `npx tsc -p apps/platform --noEmit` (UI), `npx tsc -p apps/platform/server --noEmit` (server), `npx tsc -p packages/ui --noEmit`, `npx eslint <files>`, and the targeted tests (`npx vitest run <file>`).
4. **Test what you build.** Add a test for each behaviour (server parsers, command-line flags through the fake CLIs in `apps/platform/test/fake-cli/`, UI rendering with Testing Library). The tests caught a real bug in the last session: the picker's Fast and permission reached the server but were dropped before the command line, and JSON quotes did not survive the Windows shell.
5. **See it in the app.** Build (`npm run build`), start the test platform with the real CLIs, and look at it in the browser:
   ```
   E2E_REAL_AI=1 E2E_PLATFORM_STATE=<a scratch folder> node e2e/platform-serve.mjs
   ```
   It serves the built platform on `http://localhost:4302`, writes a token to `<state>/token`, and uses the real Claude Code and Codex because of `E2E_REAL_AI`. **It deletes the whole `E2E_PLATFORM_STATE` folder each time it starts**, so point it only at a dedicated throwaway folder. Onboarding is marked done and projects are created in `<state>/clients`. Sign in by opening `http://localhost:4302/?token=<token>`. Create a project through the API: `POST /api/projects/new` with `Authorization: Bearer <token>` and a body `{ site, install: false }` (`site` must pass `checkSiteOptions`; leaving `install` out runs a slow `npm install`). It answers `{ job, folder }`: read the project id from the job's result on `GET /api/jobs/<job>/events`, or from `GET /api/projects`, then open `/atelier/<projectId>`. (The last session used `install` left on, with `site: { name, locales: ["fr","en","ar"], defaultLocale: "fr", modules: ["news","contact"], brand: { primary: "#b4532a" }, privacy: { address, email } }`, then polled `GET /api/projects` until `installed` was true.) Take screenshots, simulate drops with `DataTransfer` in the page, send a real message, and check what the reply looks like. Without `E2E_REAL_AI` the fake CLIs are used (that is what `npm run e2e` does).
6. **Full gate, then commit.** `npm run build`, `npm run check`, `npm run format:check`, `npm run e2e`; record the decision in `docs/DECISIONS.md` and the user-facing change in `desktop/CHANGELOG.md` (the unreleased `## 0.9.0` section); commit locally.
7. **Be honest in reports.** Say what was verified and what was not (for example: Vercel's MCP is documented for OAuth sign-in, so its token field was offered but not verified with a real account). Never claim a check passed without its output.
8. **Messages arriving mid-task.** Luzi often sends new requests while you work. Note them, finish the step you are on, then do them in order; say in one line what you are on.

Known test quirk: `apps/platform/src/workspace/DiffView.test.tsx` ("can go away even where scrolling returns a Promise") loads the code highlighter on first use and can be slow under a full parallel run; it has a 90-second limit now. The e2e accessibility checks (axe) fail on colour contrast below 4.5:1, so any grey change must keep subtle text at or above that (the light theme's subtle text is `#6e6e6e` for that reason).

---

## 4. Where things are

### Repository

- npm workspaces: `packages/*`, `apps/*`, `examples/*`, `desktop`.
- `packages/schema` (content model, module specs), `packages/api` (Express engine, `createApi`), `packages/admin` (the back office, React 19 + Vite + Tailwind 4), `packages/cli` (`frescokit create/check/upgrade/generate/import…`, templates in `templates/`), `packages/ui` (shared UI for admin and platform: `src/motion` beUI, `src/agents` beUI agent components, `src/reui` ReUI, `src/rare` Rare UI, `src/theme`, `src/lib`), `packages/spec-tests`.
- `apps/platform`: the local platform. `server/` is Express on 127.0.0.1 (port 4400 in the browser version, 4472 in the desktop app); `src/` is the React UI.
- `examples/starter`, `desktop/` (Tauri 2; `scripts/stage.mjs`, `scripts/smoke.mjs`, `CHANGELOG.md`).
- Scripts: `build`, `typecheck`, `lint`, `format`, `format:check`, `test`, `check` (= typecheck + lint + test), `e2e`, `platform`, `desktop`, `desktop:build`.
- Tests: Vitest projects for admin, platform UI, ui, schema, platform server, cli and api; api tests use an embedded PostgreSQL 17 (UTF8 forced) unless `TEST_DATABASE_URL` is set. Playwright e2e in `e2e/` (`admin.spec.ts`, `platform.spec.ts`), two servers (`e2e/serve.mjs` on 4300, `e2e/platform-serve.mjs` on 4302).
- CI: `.github/workflows/ci.yml` (typecheck, lint, format:check, test, build, e2e, npm audit; a Docker smoke job), `.github/workflows/desktop.yml` (release on `v*` tags).
- The platform's own data lives in `~/.frescokit` (or `FRESCOKIT_HOME`): `platform.json` (projects, settings), `conversations/`, `atelier/<project>/` (instructions, memory, uploads), `connectors.json`, `limits.json`, `usage-cache.json`.

### Sinopis (the AI harness; formerly "the Atelier", then "Forge", routes still `/atelier`)

The name shown is "Sinopis" (`ai_page_title`), under the sidebar heading "Create"; clients are now called "Projects". Code still says Atelier in many identifiers; that is fine.

Server (`apps/platform/server/`):

- `ai.ts`: runs Claude Code or Codex headless in a throwaway git copy of the project; detection, the command lines (`argsFor`), the activity parser (`activity()`: lines `context`, `todos`, `tool`, `usage`, `MCP`, tool lines, text), review (`changes`), apply/discard, steering, limits (`refreshClaudeLimits`), compact (`summarize`).
- `app.ts`: the JSON API (token in an httpOnly cookie or `Authorization: Bearer`). The conversation route `POST /api/projects/:id/conversations/:cid/turns` validates choices (`checkedChoice`), skills and connectors, handles @mentions and HANDOFF steps (at most 5 per message), runs `ai.run`, and stores the turn. Other routes: `/steer`, `/compact`, `/apply`, `/discard`, `/ai/models`, `/ai/limits`, `POST /ai/limits/claude`, `/usage`, `/connectors`, `/connectors/found`, `/atelier/*` (context, instructions, memory, uploads, images), terminals, previews, browser bridge, `/projects/:id/database`, `/system/*` installers.
- `harness.ts`: model lists (Claude aliases `fable`, `opus`, `sonnet`, `haiku`; Codex models from `~/.codex/models_cache.json`), `PERMISSIONS` (`read`, `edit`, `auto`, `full`), `checkedChoice`, skills, `HANDOFF_RULE`.
- `conversations.ts`, `memory.ts` (instructions, memory notes, uploads), `connectors.ts` (FrescoKit-saved MCP servers; `claudeMcp`, `codexMcp`), `connectors-found.ts` (`claude mcp list` and Codex's `config.toml`), `usage.ts` (cost and tokens from the CLIs' session logs), `bridge.ts` + `browser-mcp.ts` (the `atelier-browser` MCP server: `browser_open`, `browser_snapshot`, `browser_click`, `browser_type`, `browser_press`, `browser_scroll`, `browser_navigate`, `browser_back`, `ask_person`, `approve`), `previews.ts` (proxy and overlay for the integrated browser), `terminals.ts`, `runner.ts`, `home.ts`, `system.ts`, `projects.ts`.

Claude Code command line, as built today: `-p --input-format stream-json --output-format stream-json --verbose --permission-mode <plan|acceptEdits|auto|bypassPermissions> [--settings <fast-mode file>] --tools Read,Edit,Write,Glob,Grep,TodoWrite,Task[,WebSearch,WebFetch][,Bash][,Skill][,ToolSearch] --setting-sources <project,local | user,project,local> --allowedTools … --disallowedTools … [--model m] [--effort e] --mcp-config <file> [--strict-mcp-config] --permission-prompt-tool mcp__atelier-browser__approve`. Codex: `[--search] exec --json [-m] [-c model_reasoning_effort=] [-c service_tier=priority] [-c sandbox_workspace_write.network_access=true] <-c mcp_servers.*> [-i image] --ignore-user-config --ephemeral -c approval_policy=never [-c windows.sandbox=unelevated] --sandbox <read-only|workspace-write|danger-full-access> --skip-git-repo-check -C <copy> -`.

UI (`apps/platform/src/`):

- `workspace/AiHelper.tsx` (the Sinopis page: `AiPage`, `Session` with thread, review and composer), `workspace/Atelier.tsx` (project switcher, project tree with conversations using beUI's AI Sidebar), `workspace/Choices.tsx` (`AgentMenu`: the model picker with provider rail, models, reasoning, Standard/Fast, permissions), `workspace/ComposerMenu.tsx` (the + menu), `workspace/Attachments.tsx` (cards, drag and drop, sent files), `workspace/Asks.tsx`, `workspace/Browser.tsx` (integrated browser panel), `workspace/Terminal.tsx`, `workspace/Context.tsx` (instructions and memory dialog), `workspace/Usage.tsx` (context meter, limits rows), `workspace/Connectors.tsx` + `workspace/ConnectorCatalog.tsx`, `workspace/ProviderIcons.tsx`, `workspace/DiffView.tsx`, `workspace/BackOffice.tsx`.
- `UsageWindow.tsx` (sidebar → Usage), `Shell.tsx` (sidebar, Settings), `settings-link.ts` (`openSettingsAt(section)`), `SettingsExtras.tsx` (Updates, System with Copy/Install), `screens/NewClient.tsx` (wizard), `screens/DatabaseChoice.tsx`, `screens/Onboarding.tsx`, `screens/Workspace.tsx`.

Copied library components already in the repo (each file keeps its source and licence in its header):

- beUI agents (`packages/ui/src/agents/`): todo-list, tool-approval, tool-result, approval-card, ai-sidebar, loading-states/agent-progress, agent-code.
- beUI motion (`packages/ui/src/motion/`): animated sidebar, dropdown menu, center-morph modal (our Dialog), switch, tabs, image-generation, attachment-upload, command palette, and others.
- Rare UI (`packages/ui/src/rare/`): prompt-box, streaming-response (with our table rendering), model-picker (older), matrix-orb, rail-toc, toast, code-block, theme-selector, otp-input, password-input, and others.
- Packages: shiki (MIT) for agent code, simple-icons 16.41 (CC0) for service marks and Anthropic's mark, `@phosphor-icons/react`.

---

## 5. What is done (shipped in commits up to `80866f6`)

D114 onboarding; D115 the harness (now Sinopis); D116 its second pass; D117 the database choice. In short:

- Sinopis: its own place (sidebar "Create" → Sinopis), project tree with conversations (+ per project to start one, gliding hover), resizable sidebars, instructions and memory dialog (two sections), one context per project shared by Claude Code and Codex.
- Model picker: provider rail with each provider's colour, searchable models with Ctrl+1–9, reasoning levels, Standard/Fast, permissions (Read only, Edit files, Auto, Full access), all validated on the server and passed to the CLIs.
- Context trimmed (about 15K for "how are you" on Claude), context meter, Compact, limits per CLI shared by every conversation and kept on disk.
- The + menu (files or photos with Ctrl+U, folder, slash commands, connectors, permission mode); attachments of any type inside the message box, kept with the sent message; drag and drop anywhere on the conversation.
- Replies whole (no more 300-character cut), tables drawn, commands as terminal cards, nothing widens the thread.
- The AIs use the integrated browser through `atelier-browser` (cursor in Claude's clay or Codex's blue), ask questions and permissions (beUI Approval Card and Tool Approval), can be steered mid-run, work together with @mentions and HANDOFF, show their to-do lists and commands (beUI).
- Generated images kept in Sinopis, downloadable, saved into the project on request.
- Connectors: Settings page laid out like Claude's desktop app; catalogue of 13 services by type with official marks and links to the pages that create each key; connectors already set up in Claude Code (claude.ai account and settings) and Codex detected and shown with their state; "Sign in" opens claude.ai's Connectors page; connected claude.ai connectors can be switched on per conversation (Claude only, through tool search).
- Usage window from the sidebar: cost (Claude Code's own price table), tokens, limits; 24 h to 90 days; breakdown by model or day.
- Settings → System: Copy and Install beside a missing tool. Settings and dialogs slightly bigger. Splash with the name revealed, at least 3 seconds. Anthropic's mark for Claude Code. Neutral greys. Long text wraps. Wizard: database choice with links to the Supabase and Neon connection-string pages.

---

## 6. What remains, in the order to do it

None of these is started. Each needs a test, a check in the running app, a DECISIONS entry and a changelog line. Ask Luzi only where an item says so.

### 6.1 Projects from scratch (no template)

Luzi wants creating a project to start with a choice: **From the FrescoKit template** (today's wizard: core, back office, front end, modules) or **From scratch** (any folder they pick or create; Claude Code and Codex then work on it in Sinopis, with no template, core or modules attached).

- Today a project counts only if it has `core/manifest.json` (`isProject` in `server/projects.ts`), and `projectRoot` in `app.ts` rejects anything else.
- Suggested approach: add `kind?: 'scratch'` and `name?` to `ProjectEntry` (`server/home.ts`) and `kind` to `ProjectSummary`; `summarize` returns a simple summary for scratch projects (found if the folder exists, git info, no core/upgrade); `projectRoot` accepts a scratch project whose folder exists; a route `POST /projects/scratch { name, path? }` (absolute path, or a new folder under the projects folder; create it if missing); template-only routes (`/projects/:id/modules*`, `/projects/:id/upgrade`, `/projects/:id/run*`) refuse scratch projects cleanly; the canvas layout is only a field of `PATCH /projects/:id` and needs no route of its own.
- AI side: the rules sent to the CLIs say "You are changing a FrescoKit client project" (`RULES` in `ai.ts`); scratch projects need neutral rules, and review should not flag `core/` paths as FrescoKit's core.
- UI: `/new` first shows the two choices; scratch asks a name and a folder (Browse… like the onboarding); scratch projects open straight in Sinopis, and the sidebar sections that only make sense for templates (Canvas, Modules, Upgrades, Back office) are hidden for them.

### 6.2 Import a project's AI history

When adding an existing project, offer to bring in what the AIs already know about that folder: its conversations, context, skills.

**Built on 2026-12-21 as D127** (`docs/PLAN-import-ai-history.md`, recommended answers).

- Readable on the machine: **Claude Code** sessions per folder in `~/.claude/projects/<folder path with every non-alphanumeric character replaced by "-">/*.jsonl` (this includes Code sessions started from the Claude desktop app); **Codex** sessions in `~/.codex/sessions/**/*.jsonl` (the `session_meta` / `turn_context` records carry the `cwd`). Instruction files in the folder: `CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, `.cursorrules`, `.cursor/rules/*`; skills in `<folder>/.claude/skills` and `<folder>/.agents/skills`.
- Not readable: Cursor keeps chats in an undocumented SQLite store (`%APPDATA%/Cursor/User/workspaceStorage/*/state.vscdb`), ChatGPT and claude.ai chats are online only, Antigravity and Windsurf were not installed on the old machine. Say so in the UI instead of pretending.
- Suggested result: imported sessions become read-only conversations in Sinopis (or a summary injected into the project's memory, using Compact's summarizer), instruction files offered as the project's Sinopis instructions, skills listed.

### 6.3 Image viewer and editing

- The generated image's frame in the conversation must take the image's own proportions (no side borders).
- Clicking an image opens it full screen with an **X** in the top-right corner (and Escape) to close, like ChatGPT.
- ChatGPT-style tools in that view: select an area or draw on the picture, then describe the change; the selection or drawing (as a mask or an annotated copy) goes back to the AI with the request. Codex can take images with `-i`.
- **Replace the image-generation animation** with Rare UI's Grid Reveal: https://www.rareui.com/components/gridreveal (Rare UI is allowed, D99; keep its notice in the copied file).

### 6.4 Browser annotations like Claude's desktop app

- When choosing "select an element" or "annotate" in the integrated browser, use an annotation layout on the page itself like Claude Desktop, instead of the small note window at the bottom.
- Add a toolbar at the bottom, as in Claude's browser: select, pen, rectangle/shapes, text, colour, stroke width, undo, redo, delete, **Add to chat**, close. Luzi's reference screenshot showed exactly that row.
- The overlay lives in `server/previews.ts` (injected script) and the panel in `workspace/Browser.tsx`; attachments go through `Attachments.tsx`. A drawing should travel as an image attachment with the picked elements as context.

### 6.5 Hand-over bug between Claude and Codex

Luzi asked "@Claude give @Codex a detailed prompt to generate a cinematic image of …": Codex started generating immediately with Luzi's message instead of waiting for Claude's prompt.

- Cause: in the turn route (`app.ts`), every mentioned AI becomes a step that runs with the person's message ("You are mentioned too…"), whatever Claude hands over.
- Fix: when a message mentions a second AI, that AI waits. If the first AI's reply has `HANDOFF @<second>: <prompt>`, the second runs that prompt only; if the first AI ends without a hand-over, then run the waiting step with the person's message. Add a test with the fake CLIs (the fake Claude already emits a HANDOFF line for a known prompt).

### 6.6 Model picker: real Claude model versions, and truncated text

- The Anthropic tab only offers the aliases Fable, Opus, Sonnet, Haiku. Luzi wants versions like Codex shows them (Opus 5.5, Sonnet 5.5, Fable 5.2, Haiku 5.5…). Claude Code caches its known model ids and prices in `~/.claude.json` (`additionalModelCostsCache`: e.g. `claude-opus-5-5`, `claude-fable-5-2`, `claude-sonnet-5-5`, `claude-haiku-5-5`); build the list from there (aliases first, then versions with readable names), and check each id is accepted with a real `claude -p --model <id>` before offering it. Keep the server-side validation (`checkedChoice`) in step.
- Text is cut or wrapped in the picker: the limits footer shows "Wee / k" for Week and "Session (5 h)" wrapping, and a reasoning level shows the raw key `ai_effort_ultra` (Codex reported an effort with no message key). Give unknown effort names a readable fallback (and add `ultra` to the catalogue in fr/en/ar), keep limit labels on one line, and widen columns where needed.

### 6.7 Sinopis layout and beUI agent components

- The conversation sidebar is too thick and does not take the full height; fix its width and make it fill the column.
- Replace the thread's plain scroll bar with beUI's Message Scroller: https://beui.dev/components/agents/message-scroller
- For the providers' coding tasks and to-do lists, use beUI's Todo List (already used, keep it): https://beui.dev/components/agents/todo-list
- For code blocks in replies, use beUI's Code Block: https://beui.dev/components/agents/code-block (today replies use the internal CodeBlock of `rare/streaming-response.tsx`).
- For file diffs (the review screen), use beUI's File Diff: https://beui.dev/components/agents/file-diff (today `workspace/DiffView.tsx`).
- Copy them from beUI's registry (`https://beui.dev/r/<name>.json`, MIT) into `packages/ui/src/agents/`, swap Lucide for Phosphor, logical classes, texts from the catalogue, keep the source line in each file header, and add them to DECISIONS.

### 6.8 Back office credentials as a scratch card

In a project's back office panel (`workspace/BackOffice.tsx`) the sign-in section shows the e-mail and password, then the sign-in (OTP) code, in plain text.

- Add a **Reveal credentials** button under "Sign in with".
- Clicking it shows, centred on the page with the background blurred and a polished entrance animation, Rare UI's Scratch Card: https://www.rareui.com/components/scratchcard. The card has the FrescoKit logo in its top-left corner; scratching reveals the e-mail, the password and the OTP code, each copyable.
- The card's colour is the project's own colour, chosen in the wizard: the wizard's `primary` state, sent as `brand.primary` (`screens/NewClient.tsx`, around line 152) and stored in the project's site definition (`custom/site/`), which is where the back office panel should read it (through a server route if needed). `readTokens` only prefills that field from an optional design-tokens file; it is not where the colour can be read later.
- Respect reduced motion (show the values without the scratch animation).

### 6.9 Small leftovers to verify

- Usage window: the outer scroll bar was removed and provider names kept on one line; confirm both on screen. The "Check Claude's limits" button sends one tiny Haiku request (`POST /api/ai/limits/claude`); it was not tried against the real account yet.
- `docs/ARCHITECTURE.md` covers the D115 Atelier (around line 183) but not the name Sinopis, D116/D117 (`usage.ts`, `connectors-found.ts`, `bridge.ts`/`browser-mcp.ts`, the Usage window, the + menu, the connector catalogue, `DatabaseChoice`) nor the desktop app (D111). `docs/ROADMAP.md` mentions neither the desktop app nor the Atelier/Sinopis. Update both.
- Release 0.9.0 (changelog section ready in `desktop/CHANGELOG.md`): only when Luzi says so (§2).
- An empty, untracked `clients/diae` folder existed on the old machine (a generated test project, ignored by git); it does not travel and needs nothing.

---

## 7. Gaps and open questions already known

- Rare UI's Commons Clause versus the admin bundle copied into client projects (D99): Luzi's call.
- Phase 9 part B (deploying from the platform) waits on D82 (Luzi and the DevOps engineer).
- The Arabic texts need a native speaker's review.
- The installer has no code-signing certificate yet (SmartScreen warns on first run).
- For the updater to read releases, the repository (or a releases repository) must be public: Luzi's decision.

---

## 8. How to start on the new machine

1. Read this file, `CLAUDE.md`, `docs/BRIEF.md`, `docs/ROADMAP.md`, `docs/DECISIONS.md` (D95 to D117 closely).
2. Do §1 (code, tools, CLIs, `npm install`, build, check, format check, e2e).
3. Tell Luzi in a few lines what you found (all green or not) and which item of §6 you start with. Items 6.1 and 6.2 are larger: write a short plan with questions and recommended answers first. The others can start directly.
4. Work item by item with the methodology of §3: read, edit precisely, test, see it in the app, full gate, decision and changelog, local commit. Report each item in plain words, including what was not verified.
