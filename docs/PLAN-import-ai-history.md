# Plan: bring a project's AI history into Forge (HANDOVER §6.2)

Status: built on 2026-12-21 as D127, with every Recommended answer below (Luzi delegated the answers on 2026-12-20). The e2e test of the plan's step 4 was not written; see D127.

Luzi's ask (HANDOVER.md:162-168): when an existing project is added, offer to bring in what the AIs already know about that folder, meaning its conversations, its context and its skills. The app must say plainly what it cannot read. Everything stays on the computer.

## Goal

- Find the earlier Claude Code and Codex sessions for the project's folder on this computer, and bring in the chosen ones as Forge conversations of the project.
- Offer the folder's instruction files (`CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, `.cursorrules`, `.cursor/rules/*`) as text added to the project's Forge instructions, so both CLIs get them.
- List the folder's own skills and say which CLI already finds each one.
- Show one honest line for each source that cannot be read: Cursor and Windsurf chats, claude.ai and ChatGPT.
- Nothing leaves the computer, except the optional memory summary in question 7.

## What exists today (checked in the code)

### Name clashes to avoid (the earlier draft missed these)

- **`apps/platform/server/history.ts` already exists.** It holds `upgradeHistory` (git history of `core/manifest.json`).
- **`GET /api/projects/:id/history` already exists** (`app.ts:432`). It serves the Upgrades tab (`UpgradesTab.tsx:55-57`, query key `['history', id]`).
- **The message keys `history_title` and `history_none` already exist** (`messages.ts:1389-1390`), and so does `import_tokens` (`messages.ts:249`).
- Because of these clashes, the new code uses the module **`server/ai-import.ts`**, the routes **`/api/projects/:id/atelier/import`** (Forge's routes are still `/atelier`, HANDOVER §4), and the key prefix **`ai_import_`**. I checked that none of these is used yet.

### Forge's storage

- **Conversations:** `apps/platform/server/conversations.ts`.
  - `TurnOutcome` (13) has no "imported" value. `Turn` is at 15-48, `Conversation` at 50-62 and `ConversationSummary` at 64-67.
  - The id must match `ID = /^[0-9a-f]{12}$/` (82).
  - `MAX_ACTIONS` = 60 (79). `titleFrom` (85-90) makes a title from the first request.
  - `contextOf` (99-103) and `contextFor` (105-138) build the context, capped at `MAX_CONTEXT` = 12,000 characters (81). The newest turns are kept whole first, then shortened, then dropped, and the result is written **oldest first**.
  - In `contextFor`, `fate()` (108-117) **falls through to `'failed'`** for any outcome it does not name. A new outcome therefore needs its own branch, or it would be reported to the CLIs as "failed".
  - `createConversations().list` (173-198) **parses every conversation file in full** on each call and returns `clis`. Large imported files would slow down every list, so the size caps below matter.
  - `create` (202-212) always draws a random id. `begin` is at 232. `write` (146) writes a whole conversation.
  - Files live in `<home>/conversations/<project id>/<id>.json`.
- **Instructions and memory:** `apps/platform/server/memory.ts`.
  - `setInstructions` (60-65) **throws `instructions_too_long`** once the whole text is over `MAX_INSTRUCTIONS` = 8,000 characters (16). The limit applies to the total, not to each file.
  - `add(id, text, by)` (67-76) keeps a duplicate once. A note is at most 400 characters, and there are at most 200 notes (14-15).
  - `contextFor` (94) puts the instructions, then the memory, in front of every request.
  - Routes: `GET /projects/:id/atelier/context` and `PUT …/atelier/instructions` (`app.ts:463-470`). The UI query key is `['atelier-context', id]` (`Context.tsx:21-25`).
- **Compact's summarizer:** `ai.summarize(cli, text)` (`ai.ts:688-742`).
  - It runs the CLI with no edit tools, in a scratch folder.
  - **Its prompt is hard-coded** ("Summarize this conversation so it can continue…"). Reusing it with another prompt means adding a parameter.
  - It is used by `POST /projects/:id/conversations/:cid/compact` (`app.ts:589-601`).
- **What the CLIs already read by themselves:**
  - `RULES` (`ai.ts:45-55`) notes that "Codex doesn't read CLAUDE.md".
  - Claude Code runs with `--setting-sources project,local`, or `user,project,local` when a skill or account connector is used (`ai.ts:567-568`). It therefore reads `CLAUDE.md` in the working copy; the copy skips only `node_modules`, `dist`, `.git` and `uploads` (`ai.ts:41`).
  - Codex runs with `--ignore-user-config` (`ai.ts:608`). Whether it still reads the folder's `AGENTS.md` has not been checked with a real run. Step 1 checks it.
- **Request size:** a new request is capped at `MAX_PROMPT` = 4,000 characters (`ai.ts:42`, checked at 756).
- **Skills:**
  - `aiSkills(root, env)` (`harness.ts:159-172`) mixes the person's own skills and plugins with the project's `.claude/skills` and `.agents/skills`.
  - `skillsUnder` (`harness.ts:133`) is **not exported**. It must be exported so the import can list only the project's own skills.
  - `claudeHome` and `codexHome` (`harness.ts:31-32`) follow `CLAUDE_CONFIG_DIR` and `CODEX_HOME`, which tests can point at fixture folders.
- **Jobs:** `jobs.start(kind, work)` (`server/jobs.ts:31`) on the server, and `useJob` (`src/jobs.tsx:9`) on the page. Errors reach the page as `error_<code>` through `errorKey` (`src/api.ts:55-58`).

### Adding an existing project

- **Server:**
  - `POST /api/projects` (`app.ts:247-254`) accepts only a folder that has `core/manifest.json` (`isProject`, `projects.ts:16`).
  - The project id is a sha1 of `path.resolve(path)` (`projects.ts:14`).
  - `projectRoot` (`app.ts:331-335`) answers 404 `project_missing` when the folder is gone or is no longer a project. Every new route goes through it.
- **Projects from scratch:** these do not exist yet (§6.1 is not started). Until §6.1 widens `isProject` and `projectRoot`, the import works for template projects only.
- **From a .zip:** `POST /api/projects/upload` (`app.ts:259-298`) unpacks into a new folder, so no history can match it. Nothing is offered there.
- **UI:**
  - `AddProject` is in `apps/platform/src/screens/Dashboard.tsx:436`. On success, its `add` mutation (461-469) shows the `project_added` toast and closes.
  - Its texts are `add_project`, `add_project_lead` and `project_added` (`messages.ts:99-107`).
  - `Dashboard.test.tsx` already exists.
- **Forge UI:**
  - `ContextPanel` (`workspace/Context.tsx:102`) is opened from `AiHelper.tsx:377`.
  - `ProjectTree` (`workspace/Atelier.tsx:120`) loads `['conversations', p.id]` (128).
  - `Outcome` is copied in `AiHelper.tsx:86`, and its labels are in `ended` (`AiHelper.tsx:808-818`). The `ai_out_*` texts are at `messages.ts:1659-1670`.
  - `ProviderIcon({ cli })` is at `ProviderIcons.tsx:18`.
- **Reading CLI logs:** `usage.ts` already streams them with `readline` (`readClaude`, from about line 97). It walks folders with `files()` (`usage.ts:73-91`), which keeps only `*.jsonl`.

### On this machine (only the structure was read, no contents)

- **Claude Code:** `%USERPROFILE%\.claude\projects\` has 27 folders and 250 sessions, 2.3 GB in all. Five session files are over 50 MB.
  - **Folder-name rule, confirmed on real names:** `path.replace(/[^A-Za-z0-9]/g, '-')`, with case kept.
    - `C:\Users\diae\Desktop\Winston Landing Page Wireframes (Copy)` becomes `C--Users-diae-Desktop-Winston-Landing-Page-Wireframes--Copy-`.
    - `D:\Neru` becomes `D--Neru`.
  - **Desktop-app worktrees** are named like `D--Neru--claude-worktrees-<name>`. They are the folders `<root>\.claude\worktrees\<name>`, so they are **inside the project folder**.
  - The rule loses information (a space and a dot both become `-`). A match is therefore always confirmed with the `cwd` field inside the records.
  - **Inside each folder:** `<session uuid>.jsonl`, a `<session uuid>/` folder (`custom-title.json`, `subagents/`) and a `memory/` folder (empty here).
  - **Record types seen:** `user`, `assistant`, `attachment`, `custom-title {customTitle}`, `last-prompt`, `relocated {relocatedCwd}`, `agent-name`, `queue-operation`, `file-history-snapshot`/`-delta`, `api-request*`.
    - `user` has `{parentUuid, isSidechain, type, message:{role, content: string | [blocks]}, uuid, timestamp, cwd, sessionId, version, gitBranch, entrypoint, permissionMode, promptId}`.
    - `assistant` has `message:{model, id, content:[text | thinking | tool_use], usage}`.
  - **User texts:** 2,663 are plain. The rest are wrappers that start with a tag: `task-notification` (687), `system-reminder` (144), `pasted_content` (41), `command-name`/`command-message`/`local-command-*` (about 19 each), and a few others.
- **Codex:** `%USERPROFILE%\.codex\sessions\YYYY\MM\DD\rollout-*` holds 25 files, 106 MB.
  - **24 of the 25 are `.jsonl.zst` (zstd).** Node 24.16 here has `zlib.createZstdDecompress`. The repository asks only for Node `>=22` (root `package.json:12`).
  - `session_meta.payload` is `{id, session_id, timestamp, cwd, originator, cli_version, source, git:{…}, base_instructions}`. Because of `base_instructions`, this first line can be tens of KB long.
  - `turn_context.payload` is `{turn_id, cwd, model, effort, approval_policy, sandbox_policy, …}`. All 25 `session_meta` and all 188 `turn_context` records carry `cwd`.
  - Messages are `response_item/message`, with role `user`/`assistant`/`developer` and content `input_text`/`output_text`/`input_image`.
  - Other records: `function_call`, `custom_tool_call` (and their outputs), `reasoning` (only `encrypted_content`), `event_msg/task_started`, `task_complete {last_agent_message}`, `turn_aborted` and `compacted`.
  - **User-text wrappers** include `environment_context` (27), `in-app-browser-context` (33) and `external_codex_apps_open_page` (20). Seventeen texts start with `#`; these are likely injected `AGENTS.md` text, which has to be confirmed before they are filtered out.
  - `~/.codex/session_index.jsonl` has `{id, thread_name, updated_at}` (21 lines), which is a source of titles.
- **Other tools:** `%APPDATA%\Cursor\User\workspaceStorage`, `~\.cursor` and `~\.codeium\windsurf` exist. Gemini and Antigravity are not installed.
- **Side finding (a bug, separate from this item):** `files()` in `usage.ts:73-91` keeps only `*.jsonl`, so the Usage window misses 24 of the 25 Codex sessions here. Fixing it means both the filter and zstd decoding in the Codex reader, so it is more than one line.

## Proposed design

### Server

**A new file, `apps/platform/server/ai-import.ts`.** It never writes into the project folder or into the CLIs' homes. Every function takes `env` (the `aiEnv` of `app.ts`), so tests can point it at fixture homes.

- **`samePlace(root, cwd)`.** Both paths are normalized:
  - a `\\?\` prefix is dropped;
  - the path goes through `path.resolve`;
  - on Windows, case is ignored (drive letter included).
  - The session counts when `cwd` is the root or inside it, using `path.relative`: not `..`, not absolute. Git Bash or WSL paths (`/c/…`, `/mnt/c/…`) are not matched.
- **`claudeFolderName(p)`** applies the rule above.
- **`claudeSessionsFor(root, env)`:**
  - Looks at the folders under `<claudeHome>/projects` whose name equals `claudeFolderName(root)` or starts with it followed by `-`. This one rule also finds worktrees and subfolders.
  - In each folder, every `<uuid>.jsonl` is read only until the first `user` record with a `cwd` (at most 256 KB). The session is kept only when `samePlace(root, cwd)` holds. This throws out `D:\Neru-old` and `D:\Neru.bak`, which have the same name prefix.
  - The listing reads `{ cli: 'claude', id, title, at, size, worktree }`:
    - `title` comes from `<uuid>/custom-title.json` if present, or else `titleFrom` of the first plain request;
    - `at` is the file's modification time;
    - `worktree` is true when `cwd` is under `.claude/worktrees`.
  - A session with no plain request in that first part is left out. The draft's "number of requests" is dropped, because counting requests means reading the whole file (up to 50 MB).
- **`codexSessionsFor(root, env)`:**
  - Walks `<codexHome>/sessions` (depth 4) for `rollout-*.jsonl` and `rollout-*.jsonl.zst`.
  - Streams only the first line (`.zst` through `zlib.createZstdDecompress`, then stops) and keeps the session when `samePlace(root, payload.cwd)` holds.
  - The title comes from `session_index.jsonl` by id, or else from the first plain request.
  - When `zlib.createZstdDecompress` is missing (Node older than 22.15), `.zst` sessions are listed as `readable: false` instead of failing.
- **`readSession(cli, file, root)`** streams a session with `readline` and returns `Turn[]`:
  - **Claude:**
    - A plain user text that is not a sidechain starts a turn.
    - Assistant `text` blocks go to `said`.
    - `tool_use` blocks become action lines in the `TOOL` form (`conversations.ts`, last export): `Read <path>`, `Edit <path>`, `Bash <command, cut>`.
    - `Edit`, `Write` and `MultiEdit` give `files` (relative to the root, with `/` separators; kind `changed`).
    - `model` is the last one used in the turn.
    - Dropped: wrapper messages, `system-reminder` blocks, `thinking`, tool results, sidechains and `api-request*`.
  - **Codex:**
    - A plain user `input_text` starts a turn, and `output_text` goes to `said`.
    - `function_call` and `custom_tool_call` give action lines; `apply_patch` gives `files` (`*** Add/Update/Delete File:`).
    - `model` and `effort` come from `turn_context`.
    - Wrappers are dropped, and `reasoning` is never read.
  - A record that cannot be parsed is skipped. A file that cannot be opened (deleted since the scan, locked, bad zstd) makes the session fail on its own, and the import goes on.
- **Caps**, chosen so that `list()` stays fast and the context stays useful:
  - prompt at `MAX_PROMPT` (4,000), the same as a new request;
  - `said` at 3,000 characters per turn (the context uses only 1,500 of it);
  - at most 20 actions per turn;
  - the newest 200 turns;
  - about 1 MB per conversation file, with the oldest turns dropped first.
  - Images become the text "[image]".
- **Secrets.** Before anything is saved, these patterns are replaced with `[hidden]` in prompts, answers and action lines (a `Bash` line can hold a key): `sk-…`, `ghp_…`/`github_pat_…`, `AKIA…`, `xox[abp]-…`, `-----BEGIN … KEY-----` blocks, and `Bearer …`.
- **`instructionFiles(root)`** reads `CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, `.cursorrules` and `.cursor/rules/*.md(c)`. Each comes back as `{ file, size, readBy: CliName[] }`, where `readBy` is `['claude']` for `CLAUDE.md` and, if step 1 confirms it, `['codex']` for `AGENTS.md`.
- **`projectSkills(root)`** uses the newly exported `skillsUnder`: `.claude/skills` (Claude Code) and `.agents/skills` (Codex).
- **`otherApps(env)`** says only whether Cursor's `workspaceStorage` and Windsurf's folder exist.

**Changes in `conversations.ts`:**

- `TurnOutcome` gains `'imported'`.
- `fate()` gains its own branch: "done outside Forge; may or may not still be in the project". Without it, the turn would fall through to "failed".
- `Conversation` gains `imported?: { cli: CliName; session: string; at: string }`, and `ConversationSummary` and `list()` gain `imported?: CliName`.
- A new function `importConversation(projectId, conv)` writes the conversation whole with `write`.
  - The id is the first 12 hex characters of `sha1("<cli>:<session id>")`, so it matches `ID`.
  - A session already imported is therefore its existing file: it is skipped with no separate list to keep.
  - If the person deletes the conversation, the session can be imported again.
  - `run` is `null`.

**New routes in `app.ts`, next to the `atelier/context` routes (463-470). Both go through `projectRoot`:**

- **`GET /api/projects/:id/atelier/import`** answers:
  `{ sessions: [{ cli, id, title, at, size, worktree, readable, imported }], instructions: [{ file, size, readBy }], room: number, skills: { claude: Skill[], codex: Skill[] }, other: { cursor: boolean, windsurf: boolean } }`
  - `room` is 8,000 minus the length of the current instructions.
  - Session file paths are never sent to the page, only their ids.
- **`POST /api/projects/:id/atelier/import`** takes `{ sessions: [{ cli, id }], instructions: string[], summary?: boolean }`. It runs as a job (`jobs.start('ai-import', …)`) and answers `{ job }`.
  - **Checked before the job starts:**
    - Every session id is matched against a fresh scan; an unknown id gives 400 `ai_import_unknown`.
    - Every instruction file must be one that `instructionFiles` returns.
    - The merged instructions must fit: the current text, then each file under `## From <file>`, must be at most 8,000 characters, or the answer is 400 `instructions_too_long`. That key already exists (`messages.ts:1828`).
  - **In the job:**
    - One log line per session.
    - Sessions already imported are skipped.
    - A session that cannot be read is logged and skipped.
    - The instructions are saved with one `memory.setInstructions` call.
  - Result: `{ conversations: n, skipped: n, failed: n, instructions: n, notes: n }`.
- **The turn route (`app.ts:734`) does not change.** An imported conversation can be continued; its turns travel as context like any others.

### AI side

- `argsFor`, `RULES` and `promptFor` do not change.
- Imported turns reach the CLIs through `contextOf`/`contextFor`, within the existing 12,000-character limit: newest kept first, written oldest first.
- **The optional summary (question 7):**
  - `ai.summarize(cli, text, prompt?)` gains an optional prompt. Compact keeps the default.
  - The import prompt asks for "at most 8 one-line facts worth remembering about this project; no secrets, no personal data".
  - **The summary runs once per CLI, on that CLI's own sessions only.** Claude history goes only to Claude Code, and Codex history only to Codex.
  - Each line is cut to 400 characters and saved with `memory.add(id, line, 'ai')`.

### UI

- **`apps/platform/src/workspace/ImportHistory.tsx` (new).** It renders the import step, used in two places.
  - **States:**
    - scanning: a status line with a spinner, no layout shift;
    - nothing found: `ai_import_none`, and the dialog closes;
    - found: the groups below;
    - importing: the last job line, `role="status"`, as in the .zip upload;
    - done: a toast, and `['conversations', id]` and `['atelier-context', id]` are invalidated;
    - error: an `errorKey` toast, and the step stays open.
  - **Groups**, each a `fieldset` with a `legend` and a short lead:
    - **Conversations:** one row per session, newest first. Each row has `ProviderIcon`, the title (`dir="auto"`), the date and size, a "worktree" tag when it applies, and a checkbox.
      - Already imported: shown checked and disabled, marked "Already in Forge".
      - Not readable: shown disabled, with its reason.
      - The group has a "Select all / none" control.
    - **Instruction files:** checkbox, size, and "Claude Code already reads this". The room left is shown; a box that would go past it is disabled, with `ai_import_too_long`.
    - **Skills:** no checkbox. Each skill shows which CLI finds it.
    - **Not readable here:** Cursor and Windsurf when found, and claude.ai and ChatGPT always.
  - **Buttons:** **Bring in** (disabled when nothing is ticked) and **Skip**. Closing the dialog during a job leaves the job running; it still ends with a toast.
  - **Icons** are Phosphor only: `ClockCounterClockwise` for the entry point and `Info` for the "not readable" lines.
  - **Motion:** nothing new, and nothing moves when opened from the keyboard. Focus goes to the step's title when the step appears.
  - **RTL:** logical classes only (`ps-`, `me-`, `text-start`). Paths and file names use `font-mono` and `dir="ltr"`. Dates use `Intl.DateTimeFormat` with the current locale.
- **`Dashboard.tsx` `AddProject`.** After `POST /api/projects` succeeds, it calls `GET …/atelier/import` with the new id.
  - If anything is found, the same dialog moves to the import step. The `project_added` toast is shown first, because the project is already on the list whatever happens next.
  - If nothing is found, or the scan fails, it closes as it does today.
- **`Context.tsx` `ContextPanel`.** A "Bring in AI history…" button opens the same step for projects already on the list. This is where Luzi's existing projects get it.
- **`Atelier.tsx` `ProjectTree`.** An imported conversation shows its `ProviderIcon`.
- **`AiHelper.tsx`:**
  - `Outcome` (86) gains `'imported'`, and `ended.imported` is a subtle label (`ai_out_imported`) with no Apply or Discard.
  - A one-line note at the top of the thread reads "Imported from Claude Code, 12 Dec", taken from `conversation.imported`.
- **§6.1 (projects from scratch):** once §6.1 lands, the same step is offered after a scratch project is created on an existing folder. That is a dependency, not part of these commits.

### i18n (`apps/platform/src/i18n/messages.ts`; the Arabic needs the native review already noted in §7)

| key                            | en                                                                                                                      | fr                                                                                                                                   | ar                                                                                                                 |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `ai_import_title`              | Bring in what the AIs know                                                                                              | Reprendre ce que les IA savent                                                                                                       | استيراد ما تعرفه أدوات الذكاء الاصطناعي                                                                            |
| `ai_import_lead`               | Earlier AI work on this folder was found on this computer. Pick what to bring into Forge. Nothing leaves your computer. | Du travail d’IA sur ce dossier a été trouvé sur cet ordinateur. Choisissez ce qui vient dans Forge. Rien ne quitte votre ordinateur. | عُثر على عمل سابق للذكاء الاصطناعي على هذا المجلد في هذا الحاسوب. اختر ما تريد نقله إلى Forge. لا يغادر شيء حاسوبك. |
| `ai_import_open`               | Bring in AI history…                                                                                                    | Reprendre l’historique IA…                                                                                                           | استيراد سجل الذكاء الاصطناعي…                                                                                      |
| `ai_import_scanning`           | Looking for earlier AI work…                                                                                            | Recherche du travail d’IA antérieur…                                                                                                 | جارٍ البحث عن عمل سابق للذكاء الاصطناعي…                                                                            |
| `ai_import_conversations`      | Conversations                                                                                                           | Conversations                                                                                                                        | المحادثات                                                                                                          |
| `ai_import_session_meta`       | {date} · {size}                                                                                                         | {date} · {size}                                                                                                                      | {date} · {size}                                                                                                    |
| `ai_import_worktree`           | Worktree                                                                                                                | Worktree                                                                                                                             | شجرة عمل                                                                                                           |
| `ai_import_already`            | Already in Forge                                                                                                        | Déjà dans Forge                                                                                                                      | موجودة في Forge                                                                                                    |
| `ai_import_unreadable_session` | Could not be read                                                                                                       | Illisible                                                                                                                            | تعذّرت قراءتها                                                                                                      |
| `ai_import_select_all`         | Select all                                                                                                              | Tout sélectionner                                                                                                                    | تحديد الكل                                                                                                         |
| `ai_import_select_none`        | Select none                                                                                                             | Ne rien sélectionner                                                                                                                 | إلغاء التحديد                                                                                                      |
| `ai_import_instructions`       | Instruction files                                                                                                       | Fichiers d’instructions                                                                                                              | ملفات التعليمات                                                                                                    |
| `ai_import_instructions_lead`  | Added to the project’s instructions, which Claude Code and Codex both read. {n} characters left.                        | Ajoutés aux instructions du projet, que Claude Code et Codex lisent tous deux. Il reste {n} caractères.                              | تُضاف إلى تعليمات المشروع التي يقرؤها Claude Code وCodex معًا. يتبقى {n} حرفًا.                                       |
| `ai_import_reads_it`           | {cli} already reads this file                                                                                           | {cli} lit déjà ce fichier                                                                                                            | {cli} يقرأ هذا الملف أصلًا                                                                                          |
| `ai_import_too_long`           | Too long for the room left ({n} characters)                                                                             | Trop long pour la place restante ({n} caractères)                                                                                    | أطول من المساحة المتبقية ({n} حرفًا)                                                                                |
| `ai_import_skills`             | Skills                                                                                                                  | Compétences                                                                                                                          | المهارات                                                                                                           |
| `ai_import_skills_lead`        | They stay in the folder; {cli} finds them by itself.                                                                    | Elles restent dans le dossier ; {cli} les trouve seul.                                                                               | تبقى في المجلد، ويجدها {cli} بنفسه.                                                                                |
| `ai_import_unreadable`         | Not readable here                                                                                                       | Illisible ici                                                                                                                        | غير قابل للقراءة هنا                                                                                               |
| `ai_import_cursor`             | Cursor keeps its chats in its own database, which FrescoKit cannot read. Its rule files are listed above.               | Cursor garde ses discussions dans sa propre base, que FrescoKit ne peut pas lire. Ses fichiers de règles sont listés plus haut.      | يحفظ Cursor محادثاته في قاعدة بيانات خاصة به لا يستطيع FrescoKit قراءتها. ملفات قواعده مذكورة أعلاه.               |
| `ai_import_windsurf`           | Windsurf keeps its chats in its own format, which FrescoKit cannot read.                                                | Windsurf garde ses discussions dans son propre format, que FrescoKit ne peut pas lire.                                               | يحفظ Windsurf محادثاته بصيغة خاصة لا يستطيع FrescoKit قراءتها.                                                     |
| `ai_import_online`             | Chats on claude.ai and chatgpt.com stay online and cannot be brought in.                                                | Les discussions de claude.ai et chatgpt.com restent en ligne et ne peuvent pas être reprises.                                        | محادثات claude.ai وchatgpt.com تبقى على الإنترنت ولا يمكن استيرادها.                                               |
| `ai_import_none`               | No earlier AI work was found for this folder.                                                                           | Aucun travail d’IA antérieur trouvé pour ce dossier.                                                                                 | لم يُعثر على عمل سابق للذكاء الاصطناعي لهذا المجلد.                                                                 |
| `ai_import_summary`            | Also add a short summary to memory (each AI summarizes its own sessions)                                                | Ajouter aussi un court résumé à la mémoire (chaque IA résume ses propres sessions)                                                   | أضف أيضًا ملخصًا قصيرًا إلى الذاكرة (كل أداة تلخّص جلساتها)                                                            |
| `ai_import_go`                 | Bring in                                                                                                                | Reprendre                                                                                                                            | استيراد                                                                                                            |
| `ai_import_skip`               | Skip                                                                                                                    | Passer                                                                                                                               | تخطٍّ                                                                                                                |
| `ai_import_done`               | {n} conversations brought in.                                                                                           | {n} conversations reprises.                                                                                                          | تم استيراد {n} محادثات.                                                                                            |
| `ai_import_done_partial`       | {n} conversations brought in, {failed} could not be read.                                                               | {n} conversations reprises, {failed} illisibles.                                                                                     | تم استيراد {n} محادثات، وتعذّرت قراءة {failed}.                                                                     |
| `ai_import_from`               | Imported from {cli}, {date}                                                                                             | Importée de {cli}, {date}                                                                                                            | مستوردة من {cli}، {date}                                                                                           |
| `ai_out_imported`              | Done outside Forge                                                                                                      | Fait hors de Forge                                                                                                                   | أُنجز خارج Forge                                                                                                    |
| `error_ai_import_unknown`      | This session is no longer on this computer.                                                                             | Cette session n’est plus sur cet ordinateur.                                                                                         | لم تعد هذه الجلسة موجودة على هذا الحاسوب.                                                                          |

The existing `error_instructions_too_long` and `error_project_missing` are reused. Counts follow the plural handling already used for `{n}` keys.

### Tests

- **`apps/platform/server/ai-import.test.ts`** (server tests already live beside the code, like `harness.test.ts`). Fixtures are written to a temporary `CLAUDE_CONFIG_DIR` and `CODEX_HOME`.
  - `claudeFolderName` on the real names above.
  - `samePlace`: different case on win32, a `\\?\` prefix, a subfolder, and a sibling with the same name prefix (`D:\Neru` against `D:\Neru-old`), which must not match.
  - A Claude session with plain, wrapper, sidechain, `tool_use` and `custom-title.json` records gives the expected turns, actions and files. A worktree folder is found.
  - A Codex session as `.jsonl` and as `.jsonl.zst` (made with `zlib.zstdCompressSync`).
  - A session for another folder is never listed. A truncated or invalid line is skipped.
  - Secrets are masked in prompts, answers and `Bash` actions. The caps hold, so a 1,000-turn fixture keeps the newest 200.
- **`apps/platform/test/conversations.test.ts`:**
  - `contextFor` with imported turns says "done outside Forge" and never "failed".
  - `importConversation` with the same session twice keeps one file.
  - `list()` gives `imported`.
- **`apps/platform/test/server.test.ts`:**
  - `GET` and `POST /atelier/import`.
  - An unknown session id gives 400.
  - A second import skips what is already in.
  - A session file deleted between the scan and the job is counted as failed, and the others still come in.
  - Instructions are added under their heading, and a merge over 8,000 characters gives 400 `instructions_too_long` with nothing written.
  - A project whose folder is gone gives 404 `project_missing`.
  - The existing `GET /projects/:id/history` (upgrade history) is unchanged.
- **UI tests (Testing Library):**
  - `src/workspace/ImportHistory.test.tsx` renders the groups and the "not readable" lines, disables the sessions already imported and the files that are too long, and sends only what is ticked.
  - `src/screens/Dashboard.test.tsx`: `AddProject` moves to the import step when something is found, and closes as today when nothing is.
- **In the app:**
  - `e2e/platform-serve.mjs` sets `CLAUDE_CONFIG_DIR` and `CODEX_HOME` to fixture homes under `E2E_PLATFORM_STATE`, and one Playwright test runs add, import, then open the imported conversation, in Arabic as well for RTL.
  - Then one real look with Luzi's own `~/.claude` and `~/.codex`, read only.

## Order of work (small commits, each passing `npm run check`)

1. **`feat(forge): read Claude Code and Codex session logs for a folder (D127)`:** `ai-import.ts`, exporting `skillsUnder`, and their tests. Before writing it:
   - run `codex exec` once on a folder with an `AGENTS.md` under `--ignore-user-config` and see whether it is read;
   - look at the 17 user texts that start with `#`.
2. **`feat(forge): import sessions as conversations (D127)`:** the outcome, fields, `fate()` branch and `importConversation` in `conversations.ts`, the two routes, the job, and server tests.
3. **`feat(forge): instruction files and skills in the import (D127)`:** the merge under the 8,000-character limit and its tests.
4. **`feat(forge): the import step after adding a project, and from Instructions & memory (D127)`:** `ImportHistory.tsx`, `Dashboard.tsx`, `Context.tsx`, `AiHelper.tsx`, `Atelier.tsx`, the messages, and the UI tests and e2e.
5. **Only if question 7 is yes, `feat(forge): an optional summary of imported history into memory (D127)`:** the `prompt` parameter of `ai.summarize`, run once per CLI.
6. **`docs`:** D127 in DECISIONS, a line in `desktop/CHANGELOG.md`, ARCHITECTURE, and HANDOVER §6.2 marked done. Then the full gate: build, check, `format:check`, e2e.

## Questions for Luzi

1. **What does an imported session become?**
   - (a) A read-only conversation that can be read but not continued.
   - (b) Only a summary in the project's memory.
   - (c) A normal conversation whose imported turns are marked "done outside Forge" and can be continued like any other.
   - **Recommended: (c).** A conversation is already shared by both CLIs (D105), so continuing costs nothing extra: the imported turns travel as context within the 12,000-character limit. Imported turns have no Apply or Discard, because their changes are already in the folder (or were undone since). HANDOVER suggested (a); (c) is a small step beyond it and needs no extra mode.
2. **Which sessions are offered?**
   - (a) All of them, all ticked.
   - (b) All of them listed, newest first. Those from the last 90 days are ticked, at most 50 per import, and sessions with no real request are hidden.
   - **Recommended: (b).** One folder here had 27 sessions, and old ones add noise.
3. **Include sessions started in a subfolder or a Claude desktop-app worktree of the project (`<folder>\.claude\worktrees\*`)?**
   - (a) Yes, with worktrees marked.
   - (b) Only sessions started at the project's root.
   - **Recommended: (a).** It is the same "inside the folder" rule for both CLIs, with no special case. Codex's own worktrees live outside the folder (in its home), so they are not found. Matching them by git remote would be guesswork.
4. **How do instruction files come in?**
   - (a) A copy into the Forge instructions, each under "From <file>", which the person can edit.
   - (b) A live link read at each run and given only to the CLI that would not read it by itself.
   - **Recommended: (a).** It is the simplest, and the person sees and edits what is sent.
   - Default ticks: `AGENTS.md`, `GEMINI.md`, `.cursorrules` and `.cursor/rules/*`. `CLAUDE.md` stays unticked in FrescoKit template projects, because their `CLAUDE.md` says what `RULES` already says and Claude Code reads it anyway.
   - The 8,000-character limit applies to the total. A file that does not fit in the room left is shown disabled with its size. The limit is kept so the context does not grow.
5. **Bringing in again:**
   - (a) Sessions already imported are skipped.
   - (b) A session that grew since is imported again and replaces its copy.
   - **Recommended: (a).** It is simpler, and (b) would overwrite turns added in Forge. Deleting the imported conversation allows a fresh import.
6. **Mask obvious secrets in imported text?**
   - (a) Yes, with a small list of key patterns.
   - (b) No.
   - **Recommended: (a).** Imported requests later go to the CLIs as context, and pasted keys are common.
7. **Offer a summary into memory?**
   - (a) A box, off by default. Each CLI summarizes only its own sessions with Compact's summarizer, and up to 8 notes are saved.
   - (b) Not in this version.
   - **Recommended: (a), off by default.** It is the only step that sends text to an AI. Because each CLI summarizes only its own sessions, Codex history never goes to Anthropic and Claude history never goes to OpenAI.
8. **Claude Code's own memory folder for the project (`~/.claude/projects/<folder>/memory/`)?**
   - (a) Import its notes as Forge memory.
   - (b) Not now; mark it `TODO(frescokit)`.
   - **Recommended: (b).** It is empty on this machine, so its format cannot be checked against real data.
9. **Where is it offered?**
   - (a) Only after "Add an existing project".
   - (b) There, and in Forge's Instructions & memory dialog; after §6.1 also in its "existing folder" path.
   - **Recommended: (b).** Luzi's projects are already on the list and would otherwise never get the offer.

## Risks

- **The log formats are undocumented and change.** This machine already shows record types not described anywhere (`api-request-blob`, `world_state`, `token_usage_record`).
  - The reader ignores unknown types, and the tests pin the shapes seen here.
  - A session that cannot be read is marked "could not be read" instead of failing the whole import.
- **The folder-name rule loses information.** Every match is also checked against the `cwd` in the records. Very long paths may be named differently by Claude Code (not seen here, not verified); such sessions would simply not be found.
- **Moved projects.** A clone at a new path, or a folder that was renamed, does not match its old sessions. Matching by git remote is not attempted.
- **Size.**
  - There are 2.3 GB of Claude logs, with files over 50 MB. The scan reads only the start of each file in the project's own folders, plus the first line of each Codex file, and the import streams line by line in a job.
  - The caps keep each conversation near 1 MB, because `list()` parses every file.
- **Codex `.zst` files need Node 22.15 or later.** The repository asks for `>=22`, and the desktop app runs with whatever Node it ships. On an older Node these sessions are listed as not readable instead of crashing.
- **Duplicate instructions.** Claude Code reads `CLAUDE.md` itself, so a copied `CLAUDE.md` adds tokens for Claude. This is why it is not ticked by default in template projects.
- **Privacy.**
  - Everything is read from disk and written to the platform's home.
  - Session file paths never go to the page, and the page can only name sessions the scan found.
  - Tool outputs and Codex's encrypted reasoning are never read.
- **Scratch projects.** Until §6.1 widens `projectRoot`, the import is refused (404) for folders without `core/manifest.json`.

## What will not be done

- Cursor, Windsurf and Antigravity chats: Cursor's SQLite store is undocumented, and the other two keep their own formats. The app says so.
- claude.ai and ChatGPT chats: they are online only. Importing their exports is not in this version.
- Codex worktree sessions, sessions started from Git Bash or WSL paths, Claude's memory folder, and images inside sessions (they become "[image]").
- Keeping imports in sync automatically, or editing imported turns.
- The Usage window's missed `.jsonl.zst` files (`usage.ts:73-91`): a separate fix (the filter and zstd decoding), to be raised with Luzi.

## Corrections made to the earlier draft

- **Clashes renamed:** `server/history.ts`, the route `GET /projects/:id/history` and the keys `history_title`/`history_none` already exist. They became `server/ai-import.ts`, `/atelier/import` and `ai_import_*`.
- **`fate()`** needs its own branch for `imported`; otherwise those turns would be reported to the CLIs as "failed".
- **The 8,000-character limit applies to the merged total.** The route checks it before writing, and the UI shows the room left.
- **`ai.summarize` has a fixed prompt.** It gains an optional `prompt` parameter, and the summary runs once per CLI on its own sessions.
- **The request count is dropped from the session list**, because it would mean reading whole files. Caps are lowered because `list()` parses every conversation file.
- **Ids from `sha1(cli:session)`** make "already imported" free, with no separate list.
- **One "inside the folder" rule** for both CLIs covers subfolders and Claude worktrees and rejects siblings with the same name prefix. The draft only matched the exact folder for Claude but included subfolders for Codex.
- **Added:** `skillsUnder` must be exported; the `projectRoot` and §6.1 dependency; the missing UI states and RTL details; the vanished-folder and vanished-file cases; and the e2e fixture homes.
