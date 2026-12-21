# Plan: Forge on beUI's Chat App, and Forge's own settings

Status: approved by Luzi on 2026-12-21 with every recommended answer except question 2: Chat App’s sounds are **on** (beUI’s own, with a mute switch). **Built** (D131–D136). Luzi asked for both: Forge's conversation screen built on beUI's **Chat App** (https://beui.dev/components/agents/chat-app), with the **full AI Sidebar** inside it, and a **settings page for the harness itself**, inspired by t3code's, with import of Claude Code and Codex conversations and more room for projects from scratch. Each question had a recommended answer.

## What Chat App is

`chat-app.tsx` (MIT, beUI registry `https://beui.dev/r/chat-app.json`, checked 2026-12-21) is only the shell: beUI's Animated Sidebar provider plus `ShellFit`, which folds the sidebar away when the shell is narrower than 600 px. beUI's demo composes inside it: an Animated Sidebar with a top menu (New task, Search, Runs) and a Projects group holding the **AI Sidebar** (projects, folders, files, bookmarks, drag moves, rename, a Move-to menu, rejected moves rolled back); the **Message Scroller**; **Message** / **Message Bubble** (user and assistant, with header, avatar, footer); **Streaming Response**; **Agent Activity** (the steps the agent took, reads, sources); **Todo List**; **Tool Approval** and **Approval Card**; **Tool Result**; **Code Block**; **File Diff**; **Image Generation**; **Citations**; **Thinking Shimmer**; **Prompt Input**.

Already in the repository (copied earlier): AI Sidebar, Message Scroller (with its rail), Todo List, Tool Approval, Approval Card, Tool Result, Code Block, File Diff, Agent Progress, Animated Sidebar, Tooltip, Dropdown Menu. Missing: Chat App, Message, Message Bubble, Message Context, Prompt Input, Streaming Response, Agent Activity, Citations, Thinking Shimmer, Text Shimmer, beUI's agent Image Generation, and two small helpers. All MIT, no Pro key (to confirm file by file when copying, as for D122).

## Part A: Forge on Chat App

1. Copy the missing parts into `packages/ui/src/agents/` (and `motion/`), Lucide swapped for Phosphor, logical CSS, our tokens, texts from the catalogue in fr/en/ar, the source line in each file.
2. Forge's page becomes a `ChatApp` shell: the left column is beUI's Animated Sidebar with a top menu (New conversation, Search, Import history, Forge settings) and a Projects group, the **full AI Sidebar**: each project with its conversations, **folders** to file them, **pinned** conversations (beUI's bookmark kind), drag to move a conversation between folders of its project, rename in place, and a menu with Rename, Move to, Pin, Delete. Running and review marks (D130) stay.
3. The thread uses Message and Message Bubble for both sides, Agent Activity for what the AI read and did, Streaming Response for the reply, Citations for web sources, Thinking Shimmer while waiting; Todo List, Tool Result, Tool Approval, Approval Card, Code Block and File Diff as today.
4. The composer becomes beUI's Prompt Input, keeping everything Forge's box does today: the + menu, attachments inside the box, @mentions, / skills, the model picker, steering while the AI works, Stop.
5. Server: conversations get `folder` and `pinned`; a project gets its list of folders; a move between projects is refused (a conversation's context is its project's) and the sidebar rolls it back.

## Part B: Forge settings

A **Forge** section in Settings, with a project picker at its top (t3code's model): a global value, and per project an override or "Same as global". Stored in the platform's home (`platform.json`), never in a client's repository (D45). What is in localStorage today (`fk-atelier-choice`, `fk-atelier-permission`, `fk-atelier-connectors-*`) moves there once, by itself.

| Section             | Settings                                                                                                                                                           | Scope               |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------- |
| AIs                 | Claude Code and Codex: path to the program (default: found on PATH), their data folders (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`), sign-in state with Sign in and Update | global              |
| New conversations   | default AI, model, effort, speed, ultracode, permission; web search allowed; commands allowed                                                                      | global, per project |
| Working copy        | what to leave out (today's list, editable, plus `.gitignore`); a **setup command** run in each new worktree (`npm ci`, `uv sync`…)                                 | per project         |
| Running the project | for a project from scratch: a **dev command** and its address, opened in Forge's browser, with Run and Stop like a template project                                | per project         |
| Checks              | a **check command** (tests, lint) the AI is told about, and a Run checks button in the review before Apply                                                         | per project         |
| Environment         | **variables** passed to the AI's program only (masked, stored like connectors); which of the platform's own variables pass on                                      | per project         |
| Instructions        | the project's instructions and memory (link to today's dialog); read the folder's CLAUDE.md / AGENTS.md                                                            | per project         |
| History             | **import** of Claude Code and Codex conversations (D127) from here, for this project                                                                               | per project         |
| Runs                | inactivity limit (15 min), runs at once (3)                                                                                                                        | global              |
| Notifications       | a system notification when a run ends or needs an answer while Forge is in the background                                                                          | global              |
| Storage             | worktrees and copies kept, the space they take, Clean up now                                                                                                       | global              |

## Order of work

1. Part A in three commits: the copied components with tests; the sidebar (folders, pins, moves) with its server side; the thread and the composer.
2. Part B in three commits: the settings store, its migration and the AIs, defaults and runs sections; working copy, setup, dev and check commands; environment, notifications, storage.
3. Each: tests, a look in the built platform with the real CLIs, the full gate, a decision entry and a changelog line.

## Questions for Luzi

1. **Rare UI's prompt box (D104) and streaming reply give way to beUI's Prompt Input and Streaming Response?** Chat App is built on beUI's. Recommended: **yes**, keeping every Forge feature of today's box and the table rendering of today's replies.
2. **Chat App's sounds (beUI plays UI sounds)?** Recommended: off. **Luzi: on**, as beUI ships them, with a way to mute them (Forge settings, and beUI's own mute where it has one); they respect the system's reduced-motion setting where beUI does.
3. **Folders and pins for conversations, moves within a project only?** Recommended: **yes**; a move to another project is refused and rolled back, since a conversation's context, worktree and memory are its project's.
4. **Settings stored in the platform's home, not in a file in the project's repository** (t3code's `t3.json`)? Recommended: **in the platform's home** (D45). A shareable `forge.json` can come later if a team asks.
5. **The setup command:** Forge runs it, in the new worktree only, before the AI starts, with network access; what it creates stays out of the changes. Recommended: **yes, and only when the person has set one**.
6. **Codex's own configuration:** keep `--ignore-user-config` (D116)? Recommended: **keep it**, with an option "Use my own Codex configuration", off by default.
7. **Environment variables for the AI:** per project, stored like connectors (0600, masked in the page), passed only in the AI program's environment, never in the prompt or the files. Recommended: **yes**; and by default stop passing the platform's whole environment on, only what the CLIs need (PATH, home, their data folders, proxy settings).
8. **Commands the AI may run, by pattern:** Claude Code can be limited (`--allowedTools "Bash(npm test:*)"`); Codex `exec` cannot (only its sandbox). Recommended: **offer it for Claude only**, saying so in the page, and leave Codex at "commands on or off".
9. **System notifications:** needs Tauri's notification plugin in the desktop app (a new dependency) and the browser's Notification permission in the browser version. Recommended: **yes**, off until the person turns it on.
10. **Order:** Chat App first, then the settings. Recommended: **yes**; the settings page links from the new sidebar's menu.

## What will not be copied from t3code

Full access as the default permission; agents writing straight into the branch, auto-pull, merges and pull requests without the person; cloud and remote access; Electron; Lucide; its i18n (no Arabic). See `docs/AUDIT-firstmate-t3code.md`.
