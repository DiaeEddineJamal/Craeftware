# Plan: helpers, outputs and activity in Sinopis

Asked by Luzi on 2026-12-26, with three pictures of Claude Desktop. **Accepted by Luzi on 2026-12-26, with every recommendation below.** Batches A (D195) and B (D196) are built; C is not begun.

## What was asked

1. **Helpers.** Whenever Claude or Codex uses helpers (subagents), not only in its "ultra" mode, the conversation shows a card: name, how many helpers, how long, one square per helper. A click opens the details in the right panel.
2. **Outputs.** The commands are one quiet line in the conversation. A click opens their output in the right panel, in full.
3. **Activity, per project,** fitted to Sinopis rather than copied: environment (project, folder, worktree, branch, repository, variables), instructions (for everyone, or only me), memory (Sinopis's own, and the project's, both shared by every AI), usage, connectors, changes, background tasks.

## What is there already

- The right panel holds the browser, the files and the terminal, two at a time at most (`AiHelper.tsx`, `PanelSplit.tsx`).
- Commands and their outputs are kept with each turn (`Commands.tsx`, D186), cut to a limit.
- Instructions and memory per project, shared by Claude and Codex (`memory.ts`, D115). There is no memory shared by all projects, and no instructions "for everyone" on the project.
- Usage and limits (D116), connectors (D115), variables (D136), worktrees and pull requests (D179 to D191) each have a place of their own.
- Helpers are followed only to be left out: Claude Code marks each line with the helper it came from (`parent_tool_use_id`), and Sinopis drops those lines. What each AI reports is under "Recorded".

## Proposal

**Batch A: helpers and outputs.** The right panel gets tabs: Browser, Files, Terminal and a new Tasks. In the conversation, the card of the picture. In Tasks: what runs, with its time and a stop button, its steps, what each helper was asked and is doing, then what is finished or failed. A click on "Ran a command" opens it there, with the whole output, copy and search. A small "3 tasks running" stands above the message box while something runs.

**Batch B: activity.** A project's start page in Sinopis is almost empty today. It becomes the project's activity: the sections above, as quiet rows, with the message box under them. In a conversation, the same content is a tab of the right panel, for that conversation (its worktree, branch, tokens and changes). "Instructions & memory" moves into it, so the header loses a button instead of gaining one.

**Batch C: memory and instructions.** A memory of Sinopis, for all projects, beside the project's own; each note can move from one to the other. Instructions for everyone are a file of the project that is committed (`AGENTS.md`, read by Codex, and by Claude Code through `CLAUDE.md`); those for me only stay in Sinopis, as today. Every AI added later reads the same ones.

Order: A, B, C, each tested and shown before the next.

## Questions, answered

Luzi took the recommended answer to all four on 2026-12-26.

1. **Where does Activity go?** Recommended: the project's start page, and a tab of the right panel in a conversation. Or a page of its own only; or the right panel only.
2. **Who writes in the memory shared by all projects?** Recommended: the AIs propose a note and Luzi accepts it, as a wrong note there reaches every project. Or they write freely, as in a project's memory.
3. **Claude's own memory files** (`~/.claude`): recommended to show them read-only, marked as Claude's, and never change them. Or copy them into Sinopis's memory once; or leave them out.
4. **Which version?** Recommended: 0.12.0, so that dictation does not wait. Or 0.11.0 with it.

## Recorded on 2026-12-26

Small real runs, Claude Code 2.1.358 and Codex 0.179.0, with the options Sinopis uses.

**Claude Code** (`--output-format stream-json`) says everything, as `system` lines:

- `task_started`: `task_id`, `tool_use_id` (the call that started it), `description`, `prompt`, `subagent_type`, `is_backgrounded`, `spawn_depth`, `task_type` (`local_agent`, or `local_workflow` with `workflow_name`).
- `task_progress`: `description` is what it does now ("Reading a.js"), `last_tool_name`, `usage` (`total_tokens`, `tool_uses`, `duration_ms`).
- `task_updated`: `patch.status`, `patch.end_time`. `task_notification`: `status`, `summary` (its result), `output_file`.
- The tool is named `Agent` in the stream, though it is allowed as `Task`. A helper's own calls and results come as usual lines whose `parent_tool_use_id` is that `tool_use_id`. Today `activity()` in `server/ai.ts` shows the commands of helpers as the conversation's own: they belong to the helper.
- A **workflow**'s `task_progress` may carry `workflow_progress`, the whole list again: `workflow_phase` (`index`, `title`) and `workflow_agent` (`label`, `phaseIndex`, `state` such as `start` or `done`, `startedAt`, `model`, `promptPreview`, `resultPreview`, `tokens`, `toolCalls`, `durationMs`). Other lines carry only `workflow_agent_tool_calls`: keep the last list. That is the card and its squares.
- A workflow runs in the background: Claude answers, then answers again once it has ended, so one message gives two `result` lines. `FOLDED` and `lastSaid()` in `server/ai.ts` have to wait for it.

**Codex** (`exec --json`) says little:

- `collab_tool_call` items: `tool` (`spawn_agent`, `wait`), `receiver_thread_ids` (the helper started), `status`. No name and no task. `sub_agent_activity` with `kind: "completed"` does not say which helper.
- The rest is in the helper's own session file, `~/.codex/sessions/<date>/rollout-*-<thread id>.jsonl`: `session_meta` has `agent_nickname` and `agent_path` ("/root/a"), `item_completed` its commands and messages, `token_count` its tokens, `task_complete` its last message and `duration_ms`. The task it was given is encrypted there: show its name, not its task.
- That file begins with a copy of the parent's conversation: read only what comes after the second `task_started`. It exists when the session is kept, which Sinopis's conversations are.
