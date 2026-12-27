# Plan: a chat mode in Sinopis, for 0.13.0

Asked on 2026-12-27. **Agreed, and being built** on the branch `next-0.13.0`: the person asked to start the same day, with Claude's own chat as the model for artifacts and memory, and its release notes of the last six months as the list to draw from.

## What was asked

A chat mode in Sinopis with what Claude's own chat offers, on the person's Claude and Codex subscriptions. The same documents can be attached as in Code. What either AI makes opens by itself beside the conversation, looks the same whichever made it, and is kept in a section of its own. Chat and Code keep their conversations and projects apart.

## Agreed: the layout

- **One switch, three places: Studio | Chat | Code.** A thin line sets Studio apart from the two AI ones.
- **"Projects" becomes "Studio":** where client projects are made (wizard, modules, brand, code, upgrades). The projects in it keep their name: "All projects", "New project".
- **The name at the top follows:** FrescoKit in Studio, Sinopis in Chat and Code.
- **The mode shows in four places at once:** the switch, the name, the list and the message box. In Code the box carries the project's name.
- **Each place opens where it was left,** and what works in one goes on while the person is in another.

### The switch is never cut

However the sidebar is dragged, all three stay whole and can be pressed.

- **Measured** in the app's own font: the three labels, their margins and the line take 164 px in French and English, 175 in Arabic; with the sidebar's margins, 191. Today it can be dragged to 200: too close.
- **The smallest width becomes 216.** The drag stops there, and a width saved smaller is brought up to it.
- **No icons beside the labels** (with them it would need about 230), and **no "…"**: a label is never shortened.
- **Folded,** the rail shows the three as icons, each with its name on hover and for screen readers.
- **On a phone** the sidebar is a drawer, wider than this.
- **A test** drags to the smallest width in the three languages and checks that each label is whole. A longer label added one day fails it.

## Chat and Code kept apart

|                   | Chat                                | Code (as today)                    |
| ----------------- | ----------------------------------- | ---------------------------------- |
| Conversations     | its own list, pins, folders, search | under their project                |
| Groups            | Spaces (second version)             | Projects: a folder of the computer |
| What the AI makes | Artifacts                           | changes to review and apply        |
| Can change files  | only in the chat's own folder       | in a copy of the project           |

The one bridge is a click: **Continue in Code** starts a conversation in a project with the chat's text and artifacts. When a chat asks for work on a project, a small card offers it.

## What Claude's chat has, and what becomes of it

Read on 2026-12-27: Claude's release notes (claude.com/changelog) from 2026-06-08 to 2026-12-22, whole, and its help pages on artifacts, memory and projects. About 80 entries touch the chat. Most are for organisations, partners or one trade, and are left out.

**First version (0.13.0)**

| In Claude                                                           | Here                                 |
| ------------------------------------------------------------------- | ------------------------------------ |
| Artifacts beside the chat: documents, pages, drawings, code, tables | new, from either AI                  |
| Highlight a passage of a document and ask for a change (Jun 12)     | new                                  |
| An artifact edited by hand as well as by asking (Sep 16)            | new                                  |
| Your library: chats and artifacts in one place (Dec 14)             | the Artifacts section, with a search |
| Memory kept as separate topics, updated as you talk (Jul 10)        | new, the same approach               |
| Memory off for one chat, pause, reset                               | new                                  |
| Incognito chats                                                     | new, "private chats"                 |
| Looking in past chats when asked                                    | new, among chats alone               |
| Models and effort, web search, connectors, skills, files, dictation | there already, reused                |
| Pins, folders, archive, search, stop, edit a message, start again   | there already, for Chat's own list   |

**Second version, with its own plan**

| In Claude                                                                | Why not first                                   |
| ------------------------------------------------------------------------ | ----------------------------------------------- |
| Projects: files, instructions and a memory shared by some chats (Dec 14) | "Spaces" here; they build on the first version  |
| Slides, Sheets, Whiteboards, Motion (Sep 16 to Dec 17)                   | each is an editor of its own                    |
| Word, Excel, PowerPoint and PDF files, done since (D199)                 | making them means running programs              |
| Research with a report; writing styles                                   | after chats are solid                           |
| Voice conversation (Jul 23, Dec 11)                                      | dictation is there; speaking back needs a voice |
| A model picked by itself for each chat (Dec 14)                          | useful once both AIs' use can be compared       |
| An artifact installed as an app (Nov 24); a monthly recap (Jul 9)        | nice, not needed                                |

**Left out:** what belongs to an organisation or a trade (admin controls, marketplace, finance, teachers, legal), sharing by link and the chats already on claude.ai (both live in that account).

## Artifacts

- **One way for both AIs.** Each chat has a folder of its own. What an AI writes there is an artifact, so nothing depends on which one made it.
- **They open by themselves** in the right panel, the first time and at each new version; not again once the person has closed that one. The conversation keeps a card for each.
- **First kinds:** documents (Markdown), web pages, drawings (SVG), diagrams, code, tables (CSV) and pictures.
- **In the panel:** the result or its source, the earlier versions, copy, download, and full width.
- **The Artifacts section** in the sidebar lists them all, from every chat and both AIs, with a search and the way back to the chat.
- **A page an AI wrote is not trusted:** it runs in a closed frame with no network, no access to FrescoKit and no session.

## Memory, as Claude does it

- **Chat has a memory of its own,** apart from the projects' and from the one of every project (D197), whose rule does not change: there, an AI only proposes.
- **It fills by itself** as the person talks, in separate notes under a topic. Saying "remember", "forget" or "change" works too.
- **The person sees it whole:** reads, edits and deletes a note, pauses the memory, or empties it.
- **Off for one chat** from the + menu, before its first message. A private chat has none.
- **Not kept by itself:** health, politics, religion and the like, unless allowed in the settings. Never: identity and bank numbers, passwords.
- **Past chats** are looked in when the person refers to them, never a private one.

## What a chat can reach (step 1, tried on 2026-12-27)

Real runs, Claude Code 2.1.353 and Codex 0.179.0, asked to read and write a file outside the chat's folder:

- **Claude Code** is refused outside its folder, with no tool to run commands.
- **Codex as Code starts it reads any file,** its "workspace" sandbox only stops writing. A stricter reading rule is refused on Windows ("cannot enforce split filesystem read restrictions").
- **So in a chat Codex has no commands** (`features.shell_tool`, `unified_exec`, `apps`, `plugins`, `browser_use`, `computer_use`, `hooks` off). It still writes files with its patch tool, and is given the text of what is attached and of the artifacts in its message.
- **Its sandbox lets it write in the temporary folder** unless `sandbox_workspace_write.exclude_tmpdir_env_var` says otherwise: it did, in the first try.
- With all that, it read no text and wrote nothing outside. **Known limit:** its picture viewer may still open a picture whose exact path it knows.

## Order

1. **What each AI can reach:** done, above.
2. **The switch:** Studio, Chat, Code; the name that follows; the smallest width.
3. **Chats without a project:** their list, the start page, the same message box.
4. **Artifacts:** the panel, the versions, the section, editing a passage.
5. **Memory, private chats, and Continue in Code.**

## In the code

- **Chat is a place of its own that the conversations' code already knows how to serve:** a fixed identifier beside the projects', never listed among them. Its conversations, folders, search and uploads then need no second copy of the routes.
- **Each chat has a folder.** An AI starts there with a chat's rules and the closed set of tools above. What it leaves there after an answer becomes an artifact, with a version for each answer that changed it, kept in the platform's data.
- `Shell.tsx` for the switch.
