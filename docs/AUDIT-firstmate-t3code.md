# Audit: what Forge can take from firstmate and t3code (2026-12-21)

Status: recommendations 1 to 4 (“protect the work”) are built as D129, 5 and 6 (worktrees, several runs at once) as D130. The rest waits for Luzi’s choice.

Two open-source projects were read against Forge (the AI harness in `apps/platform`):

- **firstmate** (github.com/kunchenguid/firstmate, MIT, commit `ed7ea46`): an "agent distro". One captain agent (Claude Code or another CLI) runs a crew of agents, each in its own pooled git worktree, in tmux or Herdr panes, and brings back pull requests. About 300 bash scripts and 50 skills; macOS and Linux only.
- **t3code** (github.com/pingdotgg/t3code, MIT, T3 Tools Inc., commit `8a663f98`, trademarks excluded): a GUI control plane for coding agents (web, Electron desktop, mobile). An Effect-TS server with an event store in SQLite; Claude through the Agent SDK, Codex through its JSON-RPC `app-server`; a git worktree per thread, checkpoints as hidden git refs, virtualised lists.

Both were read only (nothing from them was run). Every Forge fact below was checked in the code; CLI facts were checked with `claude --help` and `codex --help` (Claude Code 2.1.353, Codex 0.179.0).

## Where Forge stands, in one table

|                                 | Forge today                                                                                                                  | firstmate                                  | t3code                                                |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ----------------------------------------------------- |
| Runs per project                | **One at a time** (`busy` set by project root, `ai.ts:802`; 409 `ai_busy`)                                                   | Unlimited crew, capped by machine capacity | Many threads at once                                  |
| Working copy                    | Whole project copied with `fs.cpSync` into `%TEMP%`, then `git init` (`ai.ts:347-366`); `node_modules` left out (`ai.ts:41`) | Pooled git worktrees                       | Git worktree per thread, snapshot of uncommitted work |
| Time limit                      | Hard kill after 10 minutes (`ai.ts:43`)                                                                                      | Stuck runs escalated, never killed         | Deadlines per protocol request only                   |
| Stop or failure on a first turn | **The copy and all its work are deleted** (`ai.ts:966`)                                                                      | Worktree kept; relaunch with a note        | Checkpoints kept                                      |
| Apply                           | Whole files copied over the project, **no check that the project changed meanwhile**, no undo (`ai.ts:1030-1043`)            | Merge tied to the verified head commit     | Restore a checkpoint; agent edits the worktree        |
| Restart of the platform         | Runs are in memory and copies in `%TEMP%`; pending work is lost                                                              | "A restart is a non-event"                 | Event store in SQLite                                 |
| Context between turns           | Earlier turns replayed as text, capped at 12,000 characters (`conversations.ts:86`)                                          | Small always-loaded contract               | Native session resume                                 |
| Codex                           | `exec --json`, no steering, no approvals                                                                                     | Driven as a TUI                            | `app-server`: steer, approvals, interrupt, resume     |
| Streaming                       | Whole lines; the client copies the log array on every line (`src/jobs.tsx:21`); no partial messages                          | n/a                                        | Deltas batched every 50 ms                            |

## Recommendations, ranked

Effort: S (a day or less), M (a few days), L (a week or more). Source: FM = firstmate, T3 = t3code.

### First: protect the work (small, high value)

1. **Never lose work on Stop, failure or timeout** (S, FM). Keep the copy whenever a run ends early and offer "Continue here" or "Retry with the other AI in this copy". Today, Stop after eight minutes of good work on a first turn throws it all away. Files: `ai.ts` (the catch at 963-969, `cancel`), the review state in `app.ts`.
2. **Safe apply** (S-M, FM + T3). Record each file's hash when the copy is made; at Apply, flag files the project changed since, merge them three-way (`git merge-file` or `git apply --3way`) instead of overwriting, and snapshot the project into a hidden ref first so an **Undo apply** button can put it back. Files: `ai.ts` (`copyProject`, `changes`, `apply`), the `/apply` route, `AiHelper.tsx`, `DiffView.tsx`.
3. **Fix: the rules point at a file the AI cannot see** (S, found in this audit). `RULES` sends the AI to `node_modules/@frescokit/schema/dist/modules.d.ts` (`ai.ts:50`), but `node_modules` is never copied (`ai.ts:41`). Point it at a copy of that type placed in the working copy, or describe the format inline.
4. **An inactivity limit instead of a 10-minute wall clock** (S, both). "No events for N minutes: shown as stalled, with Steer or Stop". Ultracode runs will pass 10 minutes legitimately. File: `ai.ts:43, 914`.

### Then: the big step (worktrees, parallel work, resume)

5. **A git worktree per conversation instead of a full copy** (M, both). Snapshot the dirty tree without touching the person's index (`GIT_INDEX_FILE=<tmp> git add -A && git write-tree && git commit-tree`), then `git worktree add --detach <sha>`. Much faster than copying a site on Windows, far less disk, and the path stays the same for the whole conversation. Projects from scratch that are not git repositories keep the copy. Optional per-project setup command after creation (T3's `runOnWorktreeCreate`), or a directory junction to the project's `node_modules` (no admin needed on Windows), so the AI can build and test. Files: `ai.ts` (`copyProject`, `discard`), `projects.ts`.
6. **Several conversations at once per project, with a queue** (M, both). Once each conversation has its own worktree, the per-project lock can become per conversation, capped by free memory. A message sent to a busy conversation is queued (editable) instead of refused. The sidebar shows running, waiting for review and asking; a desktop notification says when a run finishes or asks. This is the core of firstmate, and an agency works on several client sites at once. Files: `ai.ts:802,844`, `app.ts` (the `running` map), `Atelier.tsx`, the composer.
7. **Runs that survive a restart** (M, FM). Copies under the platform's home instead of `%TEMP%`, a run registry on disk (id, project, copy, base hashes), reconciled at start; orphaned copies and finished jobs cleaned up (jobs are never removed from memory today, `jobs.ts`). Files: `ai.ts`, `jobs.ts`, `app.ts` (`conversationOut`).
8. **Native session resume** (S-M after 5, T3). Claude: `--session-id <uuid>` on the first turn, `--resume <id>` after (both verified in `claude --help`); Codex: `thread/resume` through app-server, or `codex exec resume`. Cuts the tokens of every follow-up and lifts the 12,000-character context cap. Keep the text context for HANDOFF between the two AIs. Not verified: Claude finds its sessions by working folder, so the stable worktree path of item 5 comes first.
9. **Codex through `codex app-server`** (M-L, T3). Gives Codex live steering (`turn/steer`), real approvals (so Read only, Edit files and Auto mean something for Codex, not only Claude), clean interrupt and resume, and streamed deltas. The protocol is marked experimental in `codex --help`; expect changes between Codex versions. Files: `ai.ts` (Codex branch of `argsFor`, `run`, `activity`), `harness.ts`, `Asks.tsx`, `/steer`.

### Next: smoother, cheaper, clearer

10. **Live text streaming** (S, T3). Add `--include-partial-messages` (verified) so Claude's text arrives as it is written, group deltas every 50 ms on the server, and update the client once per animation frame instead of copying the whole log on every line (`src/jobs.tsx:21`).
11. **Comments on diff lines sent back to the AI** (S-M, T3). Select lines in the review, write a remark; it becomes a chip in the composer with the excerpt. Files: `DiffView.tsx`, `Attachments.tsx`, `AiHelper.tsx`.
12. **A check before review** (M, FM). Optionally run the project's check or build in the working copy after the run and show pass or fail beside the diff. Needs item 5 (or the junction) for `node_modules`. Template projects only, or when the person turns it on.
13. **Limits warning and a switch suggestion** (S, FM). Warn once when a limit passes a threshold; suggest the other AI when the picked one is above about 90%. Never switch by itself. Files: `Usage.tsx`, `Choices.tsx`.
14. **Rules as a system prompt, with a trust statement** (S, FM). For Claude, send the rules with `--append-system-prompt-file` (verified; a file avoids Windows quoting) and add that pages and fetched content are untrusted, since the AIs browse through `atelier-browser`. Codex keeps them in the first message.
15. **Hand-over as a tool instead of parsed text** (S-M, FM). A `handoff` tool in `browser-mcp.ts` beside `ask_person`, instead of the regular expression over the reply (`harness.ts:286-304`), which caused HANDOVER §6.5.
16. **Commit after apply** (M, T3). An optional Commit with an AI-written message (`ai.summarize` exists). Push and pull requests later, each with an explicit confirmation.
17. **Smaller fixes**: raise `MAX_PROMPT` above 4,000 characters and turn big pastes into attachments (T3); cap and curate memory notes, which can reach about 80,000 characters per run (`memory.ts:14-15`, FM); one `git diff` for all files instead of one per file (`ai.ts:517-521`, slow on Windows); cache Codex limits instead of re-reading session files on every call (`ai.ts:196-216`); virtualise the thread once conversations grow long (T3; check the licence of any list library).

### Not worth taking

- firstmate's captain agent, tmux or Herdr panes and screen-reading of the agents' TUIs: Forge's structured event streams already do this better, and it is bash for macOS and Linux.
- t3code's PTY terminal (node-pty is a native module, against D115's choice), remote and mobile access (against local-first), Electron (Forge is Tauri), and event sourcing in SQLite (too heavy for Forge's scale).

## Where Forge is already ahead

Nothing reaches the project before review (t3code's default is full access, and agents edit the worktree directly); per-file apply rules (core warned; `.env`, `node_modules` and deletions refused); live steering and permission prompts routed into the UI for Claude; an integrated browser the AIs drive, with annotations and image generation; usage cost read from the CLIs' logs; import of earlier sessions from both CLIs; French, English and Arabic with right-to-left (t3code has no Arabic, firstmate no UI); native Windows; a harness of about 1,050 lines against t3code's 18,000-line Claude adapter alone.

## Licences

Both are MIT. Code may be copied with its copyright and permission notice in each copied file, recorded in `docs/DECISIONS.md`. In practice little is worth copying word for word: firstmate is bash built around tmux, and t3code's server is written against the Effect runtime. Take the ideas and the protocol knowledge (app-server method names, the snapshot-commit technique, the trust statement), and write them in Forge's TypeScript. t3code's name and logos are excluded from its licence. The licences of t3code's own dependencies (`@pierre/diffs`, `@legendapp/list`) were not checked.

## Not verified

Whether Claude's stream-json input accepts an interrupt message (a soft Stop); Claude `--resume` across different working folders; Codex app-server's sandbox on Windows; the live behaviour of either project (neither was run).
