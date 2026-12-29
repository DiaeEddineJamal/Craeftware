# Audit: Sinopis beside Claude, ChatGPT/Codex and T3 Code (2026-12-27)

Status: **1 to 8 and 13 are built (D202), and 18 as the side chat (D203)**, the second half of 3 as D204, **9 to 12 and 14 to 16 as D205** (and the AI's deletions and renames as D206). **22, 23, 26 (without writing styles) and 29 to 34 as D207.** **17 and 19 as D208, 20 as D209, 21 as D210, 24 as D211, 28 as D212, 27 as D213, 25 as D214.** What is left is part C.

**Read:** Claude Code's changelog (to 2.1.358) and docs, claude.com's changelog and help pages, OpenAI's ChatGPT and Codex notes and docs (to 0.180.0), T3 Code at `46a97e28` (2026-12-27, release 0.1.18, MIT), and our own code on `next-0.13.0` at `db13bac`. T3 Code was first audited on 2026-12-21 (`AUDIT-firstmate-t3code.md`); only what is new or was left is here.

**How sure:** 117 findings, many of them repeats, each checked a second time against our code and its source. None was refuted outright; ten were corrected in part and five judged not worth doing. **Nothing was run:** faults come from reading the code, so each needs one real test when it is fixed.

Size: S a day or less, M a few days, L a week or more, for a person. 🔒 = changes an earlier decision, needs Luzi's word.

## A. Faults in our app, to fix first

| #   | What                                                  | Today                                                                                                                                                                                                               | Fix                                                                                                                                            | Size      |
| --- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| 1   | **Claude's file tools stay in its copy**              | In Code, Read, Edit and Write are allowed by bare name, so everywhere on the computer (`ai.ts` `argsFor`). Chat already avoids it. An edit outside the copy would skip the review. Codex is kept in by its sandbox. | Drop the bare names; add `blockWritesOutsideWorkingDirectories` (Claude Code 2.1.314+). Commands stay a separate matter: 3.                    | S         |
| 2   | **The AI's tools get a limited key**                  | The browser and past-chats tools hold the window's own token (`ai.ts` `browserConnector`, `app.ts`), which opens every route: Apply, the terminal, answering permission questions.                                  | A token for one run and its few routes.                                                                                                        | S         |
| 3   | **The permission menu says what happens**             | "Edit files" says it asks before risky commands; by default all of Claude's commands run without a question. For Codex it never asks. "Connectors" says less than it applies to.                                    | Correct the words (S). 🔒 Then ask for unknown commands, with "Always allow in this project" (M, reopens D136).                                | S, then M |
| 4   | **Compact keeps the conversation**                    | The summary is made from text cut to 12,000 characters, the oldest dropped, then both AIs' sessions are deleted (`app.ts` `/compact`, `conversations.ts` `MAX_CONTEXT`).                                            | Claude's own `/compact` in its session; the whole text for the other AI. Also: a long past chat cannot be read from its beginning, same cause. | S to M    |
| 5   | **A file that cannot be read is not taken for empty** | If `platform.json` or a memory cannot be read for an instant, it counts as empty and the next save writes that over the good one (`home.ts` `read`, `memory.ts`, `chats.ts`). Rare, very costly.                    | Tell missing from unreadable, try again, keep one backup.                                                                                      | S         |
| 6   | **When git cannot answer, the work is kept**          | `changes()` ignores git's errors; "no changes" can then delete the working copy, after Stop or at start-up (`recover`).                                                                                             | Treat an error as "keep the copy".                                                                                                             | S         |
| 7   | **Pictures stay in their conversation**               | Codex's new pictures are taken from every thread's folder (`codexImagesSince`): with two at work, one client's picture can show in another's conversation.                                                          | Read only this thread's folder.                                                                                                                | S         |
| 8   | **Closing or updating the app is safe**               | Closing the window stops every AI with no warning. Installing an update skips the clean stop. Quit answers before it has stopped everything.                                                                        | Ask when an AI is at work; stop first, then close or install. Keeping it running in the tray is 21.                                            | S to M    |
| 9   | **The app recovers when its server stops**            | The window stays dead, with no log.                                                                                                                                                                                 | A log file and a page with Restart (S), then restart by itself.                                                                                | S, then M |
| 10  | **An error says why, with Try again**                 | One sentence for almost every cause. A short network drop makes a good Codex answer "failed". A failed turn also deletes the AI's session, so the next message knows less.                                          | Keep the reason, clear passing errors, keep the session, add Try again.                                                                        | M         |
| 11  | **Moving between conversations cannot block the app** | Each return to a conversation at work opens another live stream and leaves the old one open (`jobs.tsx`). Browsers allow six, then Send and Stop wait too.                                                          | Close the stream on leaving.                                                                                                                   | S         |
| 12  | **Nothing attached or typed is lost**                 | A folder of 30 files keeps the last 12 without a word; a message can leave before its files are up; text typed in an artifact is lost on X.                                                                         | Say what is left out, wait for the files, keep the typed text.                                                                                 | S         |
| 13  | **Discard and Delete ask first**                      | Both act at once with no way back; Discard is beside Apply.                                                                                                                                                         | Ask, or offer Undo.                                                                                                                            | S         |
| 14  | **News is true and reaches you everywhere**           | A failed request is announced as "done". Questions and finished work in Code say nothing while you are in Chat or Studio.                                                                                           | Failed and unread marks, news from any place, a dot on the switch.                                                                             | M         |
| 15  | **Usage counts all of Codex**                         | Codex compresses older sessions and Usage skips them: 24 of 41 on this computer.                                                                                                                                    | Read `.zst` too; the reader exists in `ai-import.ts`.                                                                                          | S         |

### Smaller polish, best done as one batch (16)

- Claude's to-do list has probably stopped showing with current models: one setting may bring it back.
- Undo apply can stop halfway and then refuse to go on.
- Applying some files loses the others without a word. 🔒 The AI's deletions and renames never reach the project.
- Compact, and the first start of the AI's version, cannot be stopped.
- Clean up can remove a file attached to a draft more than a day old.
- The time an AI has worked starts again at zero when you come back.
- Work on "icons" or "logos" shows a picture being made when none is.
- Colours in reviews for HTML, CSS, Java, PHP and Python: grey today.
- Copy on your own messages; a label on the context gauge; a few words not translated or not the same everywhere.
- Speed: every past answer is redrawn at each streamed word; the end of a run holds the server while git runs, file by file; the sidebar rereads every conversation every few seconds; finished jobs stay in memory.

## B. Worth adding

| #   | What you would get                                                                                                                                                                                                                                                            | Seen in                     | Size      |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | --------- |
| 17  | **Codex as good as Claude:** its words live, messages it reads while it works, real permission questions. Through `codex app-server` instead of `codex exec`. Codex is also retiring the `-c` settings we launch it with, so at least a check of its version comes first (S). | Codex, T3 Code              | L         |
| 18  | **A side question** while an AI works, without disturbing it, and "Ask about this" on selected words.                                                                                                                                                                         | Claude, Codex, T3 Code      | M         |
| 19  | **Waiting messages you can change, remove or send now.**                                                                                                                                                                                                                      | Codex, T3 Code              | M         |
| 20  | **Work until the checks pass:** give the project's check command, the AI goes on until it passes, three tries at most, then the review.                                                                                                                                       | Claude `/goal`, Codex goals | M         |
| 21  | **Keep running in the Windows tray** when the window is closed.                                                                                                                                                                                                               | T3 Code 0.1.18              | M         |
| 22  | **Waiting for you:** one list, over all projects, of questions, reviews and failures.                                                                                                                                                                                         | Claude                      | S         |
| 23  | **Continue** in one click after a restart, an update or a crash cut the work.                                                                                                                                                                                                 | T3 Code                     | S         |
| 24  | **Passwords and keys in a private card,** never in the conversation; a pasted key becomes a project variable.                                                                                                                                                                 | T3 Code                     | M         |
| 25  | **The AI looks at its own version in the browser** before it says it is done. Projects from scratch first.                                                                                                                                                                    | Claude desktop              | L         |
| 26  | **Your own instructions for Chat,** then named writing styles.                                                                                                                                                                                                                | Claude, ChatGPT             | S, then M |
| 27  | **Spaces:** a client's chats together, with their files, instructions and own memory.                                                                                                                                                                                         | Claude, ChatGPT projects    | L         |
| 28  | **Documents, slides and pages in the client's look:** colour, font and logo from the Brand tab.                                                                                                                                                                               | Claude Design               | S, then M |
| 29  | **Sources beside each sentence** in web answers, with the page's title.                                                                                                                                                                                                       | Claude                      | S         |
| 30  | **"This page has an error: Fix"** on an artifact that breaks.                                                                                                                                                                                                                 | Claude                      | S         |
| 31  | **Questions with buttons in Chat,** as in Code.                                                                                                                                                                                                                               | Claude                      | S         |
| 32  | **Conversations named after their subject,** not their first words.                                                                                                                                                                                                           | T3 Code                     | S         |
| 33  | **Warnings before trouble:** Claude's servers busy, a limit nearly reached, Claude's sign-in about to end, Claude Code too old for Auto (Anthropic's date: 16 February 2027), why Claude refused something.                                                                   | Claude Code, T3 Code        | S each    |
| 34  | **Keyboard:** Ctrl+K opens any conversation; next one that needs you.                                                                                                                                                                                                         | Codex, T3 Code              | S         |

## C. Later, or only if you want them

- **Scheduled tasks** (every morning, every Monday), after 21. Claude, ChatGPT, T3 Code. L.
- **Research** with a plan and a sourced report, after 27 and 29. M.
- **One request to both AIs, keep the best;** try an answer again. M.
- A warning before an old, long conversation costs a lot, after 4. S.
- Two conversations side by side. S. A file in the answer to an AI's question. S. Memory brought from Claude or ChatGPT. S. Keep a private chat. S. Copy a table for e-mail. S.
- Take or undo one block of a change. M. Find a word in a conversation or a review. M. Pages that remember what is typed in them. M. An AI that reads another conversation of the project. M.

## Not worth it

The phone as a remote (conversations would go through another server, Claude only); drawings inside the answer (the panel does it); a named picture library (27 covers it); snoozing; capturing any window (Windows does it).

T3 Code also has other AIs (Cursor, Copilot, OpenCode and more), Linear and Jira, a phone app and guest links. Left out: Sinopis runs the two subscriptions you have, on your computer.

## Order suggested

1. **Safety and work never lost:** 1 to 8, with 13.
2. **Honest and steady:** 9 to 12, 14, 15 and the polish batch 16.
3. **Daily comfort, small:** 22, 23, 26, 29, 30, 31, 32, 33, 34.
4. **Larger, one at a time:** 17, 18 with 19, 20, 21, 24, 28, 27, 25.

## Not checked

T3 Code, Claude's apps and ChatGPT were not opened: what they do comes from their documentation and, for T3 Code, its source. Very long pages and release notes were read in part. In our app, the dictation, the import of earlier conversations and part of the Browser and settings screens were not audited. The slowness of long conversations was not measured.
