# Plan: the Atelier, FrescoKit's AI harness (replaces "Write with AI")

Status: built in 0.9.0, recorded in DECISIONS.md D115 (with what is not in this version).

Luzi's ask (2026-12-20): Write with AI becomes a complete harness, at the level of Claude's desktop app, for Claude Code and Codex alike, with **one context per project** shared by both.

## Name

- **Atelier**: a fresco painter's workshop, where the work is made. In English and French it is the same word; in Arabic, "المرسم" (the studio).
- The button on a project reads **Atelier**, with the matrix orb. The page title and breadcrumb read "Atelier".
- Other names considered: Studio (common), Workbench (cold), Copilot (taken).

## Its place in the platform (decided by Claude, Luzi delegated)

- **The Atelier gets its own place:** an entry in the main sidebar, under Clients. Opening it asks which project to work on (the last one is remembered); a project picker in its header switches project.
- **A project's page keeps one button, "Open in the Atelier",** which lands in the Atelier on that project.
- The harness has panels (conversations, chat, browser, terminal) that do not fit inside a project's tabs. It also suits work that moves across projects.
- **The sidebars resize:** the platform's main sidebar and the Atelier's conversation list are dragged wider or narrower within limits. The width is kept for next time; a double-click resets it.

## The back office and the harness (Luzi: "go with the suggested")

- The project page keeps its Back office tab and button, for anyone, AI or not.
- The Atelier uses **the same runner**: one running back office per project, at one address, on the platform's PostgreSQL. The Atelier's browser and terminal open that run; they never start a second copy.
- From either place, one click goes to the other.

## Phases (each its own commit, tested, recorded in DECISIONS)

1. **Choosing the AI precisely**
   - A model picker per provider: Claude Code's models (`--model`) with effort (`--effort`); Codex's models (`-m`) with reasoning effort (`model_reasoning_effort`).
   - Kept per conversation.
2. **Skills from `/`**
   - Typing `/` lists the skills installed for the selected CLI (Claude: `~/.claude/skills`, plugin skills, the project's `.claude/skills`; Codex: its skills folder), with their descriptions, and inserts the chosen one.
   - Check that Codex still finds its skills without the person's config (D114).
3. **One context: instructions and memory**
   - Per project, shared by both CLIs and kept in the platform's data:
     - **Instructions:** written by the person.
     - **Memory:** short notes the AI saves by itself, as Claude does, and the person can add, edit or delete.
   - Both are given to every request (Claude: `--append-system-prompt`; Codex: in the prompt), along with the conversation so far (D105).
   - A settings panel in the Atelier edits them.
4. **Usage**
   - Tokens and cost per turn and per conversation, per model, from what each CLI reports (Claude's result usage, Codex's turn usage).
   - Shown beside the model picker.
5. **Connectors**
   - MCP servers for all projects (name, command or URL, environment), switched on per conversation, given to both CLIs: Claude through `--mcp-config` with its tools allowed; Codex through its config overrides.
   - A connectors panel, with a short guide for the common ones.
6. **The terminal**
   - A real terminal panel in the project's working copy, or in the project itself once changes are applied.
   - Run commands (`npm run dev`, `npm test`), see the output live, stop them.
   - The AI's own commands show there too.
7. **The integrated browser**
   - A panel showing the running back office or front end through the platform (same origin, so it can be inspected).
   - Address bar, back and forward, reload, viewport sizes (desktop, tablet, phone), light and dark.
   - **Select an element** (its selector and markup go into the message) and **annotate** (draw on a screenshot that is attached to the message; Codex: `-i`, Claude: the file path).
   - **Expand, pop out** to its own window (the desktop app: a new window; a browser: a new tab), and **minimize**.
   - **Dev servers:** start and stop the project's servers from the panel (the shared runner).
   - **The AI opens it itself** to check its work: after changes, it starts the run and opens the page it changed. Giving the CLIs a browser tool to look and click is an optional connector (Playwright MCP), off by default.
8. **Polish**
   - Layout and motion to Claude's desktop app standard, in our tokens.
   - Keyboard shortcuts, empty states, French, English and Arabic, accessibility, e2e coverage of each panel.

## Not in this plan

- Sharing the Atelier between colleagues.
- Hosted runs.
- Billing beyond what the CLIs report.

## Luzi's answers (2026-12-20)

1. **Memory, as Claude's desktop app does it:** the AI saves what is worth remembering by itself (preferences, decisions, facts about the project), and says so in its reply. The memory panel lists every note, to edit or delete; nothing is hidden.
2. **Connectors: one list for all projects.** Each conversation can switch them on.
3. **The terminal, as Claude's desktop app does it:** it opens where the AI works.
   - Claude's sessions work in their own copy of the project (a worktree).
   - Here, a conversation's terminal runs in that conversation's working copy, so you can run and test the AI's changes before they reach the project.
   - Without a conversation, it opens in the project itself.
