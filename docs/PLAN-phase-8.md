# Phase 8 plan: optional AI (Claude Code, Codex CLI)

Status: **done 2026-12-18**. Questions answered by Luzi's standing instruction (take every recommended answer, DECISIONS D65–D69); D70 lists the calls made while building.

BRIEF §6: the platform works with no AI at all. When Claude Code or the Codex CLI is installed and signed in on the user's machine, the platform offers "Help me write this", runs the CLI in headless mode on the user's own subscription (no API keys, never shared), and shows the result as a diff for approval. AI-written code follows the same core/custom rules.

## 1. What exists

- The platform (local server, workspace with canvas, modules, code and upgrades tabs), jobs streamed over server-sent events, a diff view, the code tab's write rules (`server/files.ts`: never `core/` or a fingerprinted file, new files only in `custom/`).
- Generated projects carry `CLAUDE.md` (keeps Claude Code out of `core/`).
- Both CLIs report their sign-in without an AI call: `claude auth status --json` (`loggedIn`) and `codex login status` (its exit code).

## 2. Questions (answered by the recommended choice, D65–D69)

1. **Where the AI works (D65).** Recommended: in a throwaway copy of the project (its files without `node_modules`, `dist`, `.git`, `uploads`, `.env`), made a git repository so its changes can be listed and diffed. The project itself is never touched until the user approves. Alternative: run in the project and roll back, which leaves it half-changed while the CLI runs.
2. **What the CLIs may do (D66).** Recommended: Claude Code in print mode with file tools only (`Read`, `Edit`, `Write`, `Glob`, `Grep`; no shell, no web), edits accepted inside the copy; Codex in `exec` mode with its `workspace-write` sandbox in the copy. The prompt goes in on stdin (no shell quoting); FrescoKit adds a short preamble with the core/custom rules, since Codex doesn't read `CLAUDE.md`. One run per project at a time, stopped after 10 minutes or on Cancel.
3. **Approving (D67).** Recommended: the changed files are listed with their diff; files the code tab could not write (`core/`, fingerprinted files, `.env`, new files outside `custom/`) are shown as refused and never applied. Apply writes the approved files into the project, without committing; Discard drops the copy. Alternative: apply everything and let the core check fail, which the brief rules out.
4. **Detection (D68).** Recommended: at start and when asked again (cached for a minute): installed (`--version`) and signed in. Neither found: no button, nothing else changes. Both found: the user picks one, Claude Code first. The sign-in method is shown, never a key.
5. **Tests (D69).** Recommended: fake `claude` and `codex` commands (small Node scripts put first on `PATH`) that answer the status calls and edit files like the real ones; tests and CI never call a real CLI or spend a subscription. The e2e platform uses them too.

## 3. Order of work (small commits, each passes `npm run check` and `npm run e2e`)

1. `docs`: this plan, D65–D69.
2. `feat(platform)`: the server: detection, a run in a copy (streamed activity), the changes with their diff and refusals, apply and discard; tests with the fake CLIs.
3. `feat(platform)`: the UI: "Help me write this" in the workspace when a CLI is found, the prompt, the activity while it works, the diff to approve; fr/en/ar; e2e with the fake CLIs, axe.
4. `docs`: DECISIONS, ARCHITECTURE, ROADMAP; push.

## 4. Not in phase 8

- AI anywhere else than a project's files (the wizard, the module builder's fields).
- An `AGENTS.md` in generated projects for Codex (a core change for every client; the preamble covers it for now).
- Voice input (libraries.dev's voice glow) and bot avatars.
