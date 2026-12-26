# Plan: helpers, outputs and activity in Sinopis

Asked by Luzi on 2026-12-26, with three pictures of Claude Desktop. **Not started: it waits for Luzi's answers below.**

## What was asked

1. **Helpers.** Whenever Claude or Codex uses helpers (subagents), not only in its "ultra" mode, the conversation shows a card: name, how many helpers, how long, one square per helper. A click opens the details in the right panel.
2. **Outputs.** The commands are one quiet line in the conversation. A click opens their output in the right panel, in full.
3. **Activity, per project,** fitted to Sinopis rather than copied: environment (project, folder, worktree, branch, repository, variables), instructions (for everyone, or only me), memory (Sinopis's own, and the project's, both shared by every AI), usage, connectors, changes, background tasks.

## What is there already

- The right panel holds the browser, the files and the terminal, two at a time at most (`AiHelper.tsx`, `PanelSplit.tsx`).
- Commands and their outputs are kept with each turn (`Commands.tsx`, D186), cut to a limit.
- Instructions and memory per project, shared by Claude and Codex (`memory.ts`, D115). There is no memory shared by all projects, and no instructions "for everyone" on the project.
- Usage and limits (D116), connectors (D115), variables (D136), worktrees and pull requests (D179 to D191) each have a place of their own.
- Helpers are followed only to be left out: Claude Code marks each line with the helper it came from (`parent_tool_use_id`), and Sinopis drops those lines. Codex describes its helpers in its own protocol (`collabAgentToolCall`); whether `codex exec --json`, which Sinopis uses, passes them on is to be seen on a real run first.

## Proposal

**Batch A: helpers and outputs.** The right panel gets tabs: Browser, Files, Terminal and a new Tasks. In the conversation, the card of the picture. In Tasks: what runs, with its time and a stop button, its steps, what each helper was asked and is doing, then what is finished or failed. A click on "Ran a command" opens it there, with the whole output, copy and search. A small "3 tasks running" stands above the message box while something runs.

**Batch B: activity.** A project's start page in Sinopis is almost empty today. It becomes the project's activity: the sections above, as quiet rows, with the message box under them. In a conversation, the same content is a tab of the right panel, for that conversation (its worktree, branch, tokens and changes). "Instructions & memory" moves into it, so the header loses a button instead of gaining one.

**Batch C: memory and instructions.** A memory of Sinopis, for all projects, beside the project's own; each note can move from one to the other. Instructions for everyone are a file of the project that is committed (`AGENTS.md`, read by Codex, and by Claude Code through `CLAUDE.md`); those for me only stay in Sinopis, as today. Every AI added later reads the same ones.

Order: A, B, C, each tested and shown before the next.

## Questions

1. **Where does Activity go?** Recommended: the project's start page, and a tab of the right panel in a conversation. Or a page of its own only; or the right panel only.
2. **Who writes in the memory shared by all projects?** Recommended: the AIs propose a note and Luzi accepts it, as a wrong note there reaches every project. Or they write freely, as in a project's memory.
3. **Claude's own memory files** (`~/.claude`): recommended to show them read-only, marked as Claude's, and never change them. Or copy them into Sinopis's memory once; or leave them out.
4. **Which version?** Recommended: 0.12.0, so that dictation does not wait. Or 0.11.0 with it.
