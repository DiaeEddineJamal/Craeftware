# Plan: six features for Sinopis, after Claude Code and Claude Desktop

Status: proposed on 2026-12-25, with Luzi's answers below. All three batches are built: A (D188), B (D189) and C (D190, D191).

Where it comes from: six months of Claude Code releases (143 versions), the Claude apps changelog and the Claude Desktop guide, read on 2026-12-25 and compared with Sinopis's code. Luzi picked the first six.

## Order

Three batches, each usable by itself: tests for what changed, a look in the built product with the real AIs, a decision (D188 on), changelog lines, local commits. The full checks run once at the end of each batch. Nothing is pushed without Luzi's word.

| Batch | Features                                        | Why in this order                                                     |
| ----- | ----------------------------------------------- | --------------------------------------------------------------------- |
| A     | 1. Open files · 2. Archive                      | Small, used every day; the review and going back lean on both         |
| B     | 3. Plan, then approve · 4. Review by another AI | The heart of it: two AIs that check each other                        |
| C     | 5. Start again from here · 6. Auto-fix, merge   | The most delicate: files that go back in time, pushes without a click |

## 1. Open files

**For the person:** a file's name in an answer, in the steps, in the review or in the list of changes opens it beside the conversation, in a Files panel like Browser and Terminal, at its line when one is named. It can be read, edited and saved. A right-click gives: open in VS Code, show in its folder, copy its path, add it to the message.

- **Which version:** the AI's copy when the conversation has one, the project otherwise. The panel says which. An edit made in the copy joins the AI's changes, so it is seen in the review and reaches the project with Apply. The AI is told of it at its next message.
- **Kept to:** what `files.ts` refuses today (secrets, `node_modules`, `.git`), `core/` read only as in the Code tab, and never a file open for writing while the AI works in that copy.
- **Code:** `server/files.ts` and the `file` routes (a `conversation` to read from its copy, a mark of the version so a file changed meanwhile is not written over); `CodeTab.tsx` split so its editor serves both places; a new `FilesPanel.tsx`; `reply-markdown.tsx` (its paths are coloured already, not clickable); `Thread.tsx`, `DiffView.tsx`.

## 2. Archive conversations

**For the person:** Archive in a conversation's menu, with Undo in the message that follows. Archived ones leave the sidebar, stay in the search, and open from an Archived list. Writing in one brings it back. A setting, on by default, archives a conversation once its pull request is merged and cleaned up.

- **Never by itself** when it holds changes nobody applied or sent. By hand, it says so first; the changes are kept.
- **Its copy** is removed only when nothing in it is waiting: that is disk space back.
- **Code:** `archived` in the conversation's record; `app.ts` (list, patch, `tidyUp`); `Atelier.tsx`, `Search.tsx`, `ForgeSettings.tsx`.

## 3. Plan, then approve

**For the person:** a Plan choice beside the permissions. The AI reads the project and answers with a plan, changing nothing. Under it: **Approve and build**, and the message box to ask for changes, as often as needed. Approve can hand it to the other AI: Claude plans, Codex builds, or the reverse.

- **How:** the plan is the turn's answer, and approving it starts the next turn with the usual permission. Claude Code runs in its plan mode without its own "exit plan" tool, Codex read only. Tried on 2026-12-25: Claude Code then gives the whole plan as its answer.
- **Why not Claude Code's own approval:** tried too. It works, but it holds the AI open while it waits, Codex has none, it leaves files in the person's `.claude/plans`, and a change asked for through it was dropped by Claude, which said it did not come from the person.
- **Today's "Read only"** stays for questions; Plan is that with the approval.
- **Code:** `harness.ts` (`PERMISSIONS`), `ai.ts` (`argsFor`, a rule for the plan), `conversations.ts` (`plan` on a turn, and what the next AI is told of it), a `PlanBar.tsx` in the thread, `Choices.tsx`.

## 4. Review by another AI

**For the person:** a **Review** button on the changes, before Apply or the pull request. The AI that did not write them reads them and lists what it finds: the file, the line, how serious, why. Each one shows at its line in the diff, with **Fix** and **Dismiss**; **Fix all** sends the open ones to the AI that wrote the code. "Nothing found" is said plainly, with the date and the AI.

- **How:** one read-only run in the conversation's copy, with the same request and the same answer format for both AIs. Tried on 2026-12-25 on a file with two planted faults: Claude Code and Codex each found both, at the right lines.
- **Cost, found while trying:** started carelessly, Claude Code loads every connector of the person's claude.ai account: 640,000 tokens for a six-line change. The review uses the protection conversations have (D184) and a test holds it there.
- **Kept to:** a finding whose line is not in the diff is shown under its file, not at a wrong line. A new change makes the review old, and it says so. A `REVIEW.md` of the project is followed. With one AI only, that AI reviews in a fresh session.
- **Code:** `ai.ts` (`review`), a route and `review` in the conversation, `DiffNotes.tsx` (findings beside notes; Fix goes through `notesRequest`), a `ReviewCard.tsx`.

## 5. Start again from here

**For the person:** on any message, **Start again from here** opens a new conversation that knows everything up to that point, with the files as they were then. The first conversation stays whole, so nothing is ever lost; it can be archived.

- **Files:** the state of the copy after each answer is already measured (D158). It is kept as long as the copy is, in git references of that copy only: nothing shows among the project's branches or tags. Once the changes were applied and the copy is gone, the new conversation starts from the project as it is, and says so before it opens.
- **What the AI knows:** the conversation up to there, as text, which Sinopis already does when it changes AI. Claude Code can also resume a session at a given message (tried: it works), but the option is not in its help, so it is not relied on.
- **Not taken along:** the pull request and Undo, which belong to the first conversation.
- **Code:** `ai.ts` (`treeOf` kept per turn, `start` from one), `conversations.ts` (`branch`), a route, the message's actions in `Thread.tsx`.

## 6. Auto-fix, and Merge when ready

**For the person:** two switches on the pull request's card, off by default, each for that pull request only.

- **Auto-fix:** when a check fails or someone of the repository comments, the AI is handed it, as the Fix button does today. What it changes is sent to the pull request by itself (answer 1). It stops, and says why, after 3 tries, at a usage limit, at a clash, when the person writes in the conversation, when changes of theirs are waiting, or when the pull request is closed.
- **Merge when ready:** GitHub's own automatic merge where the repository allows it, which works with the computer off. Elsewhere Sinopis merges once the checks pass, while it is open. Either way, only the commit that was seen when the switch was turned on or that Auto-fix sent since; a push by anyone else turns it off.
- **Kept to:** GitHub's rules (D185); comments of people outside the repository are never acted on; a notification for each thing done. The window says that a merge can put a site online, since for wolzi-stream-hub it does.
- **Changes a rule:** until now Sinopis pushes and merges only on a click. The switch becomes that click, for one pull request. The decision will say so.
- **Code:** a new `server/pull-watch.ts` (it runs without a page open, as the wait on a usage limit does), `pull-follow.ts`, `pull-land.ts`, `github.ts`, `PullFollow.tsx`.

## How each is tried

- With the pretend AIs and GitHub, as everything until now: each rule above has its test.
- For real: Claude Code and Codex on a copy of a project; batch C on the private `sinopis-test` repository, never on a client's.
- In a narrow window and in French, English and Arabic.

## Known limits

- Auto-fix, and merging where GitHub cannot, need FrescoKit open and the computer awake.
- Codex's review and plans are read only through its sandbox, Claude Code's through its plan mode: neither can write in the copy.
- The size of a review follows the size of the change: a large one costs about what a normal request does.

## Luzi's answers (2026-12-25)

1. **Auto-fix** may send its fix by itself: the switch is the permission, for that pull request only.
2. **Review** runs only when asked, with its button.
3. **Version:** 0.10.0. 0.9.0 is released as it is, when Luzi says so.
