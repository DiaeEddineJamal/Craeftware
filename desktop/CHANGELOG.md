# Changelog

What changes in the Cræftware desktop app (FrescoKit until 0.12.0), version by version. Each release on GitHub shows its version's section (the release workflow takes it from here).

## 0.13.1

### Fixed

- **The onboarding shows again when you install the app yourself,** even with settings kept from before: what you had chosen is already filled in. Updates from the app do not show it.
- **The folder suggested for your projects** is `Craeftware`, no longer `FrescoKit`. A folder you chose yourself stays, and no project moves.
- **The X of a side panel tab** is at the tab's right edge, and shows on any tab you point at: close one without opening it first.

## 0.13.0

### Added

- **Chat:** talk with Claude or Codex about anything, with no project, on the subscriptions you already use. Files, dictation, web search, connectors and the choice of model are there as in Code. An AI in a chat cannot run commands, and is kept to the chat's own folder.
- **Artifacts:** the documents, pages, drawings, tables and code made in a chat open beside it. Edit them yourself, select a passage and ask for a change, go back to any version, copy or download. All of them are in Artifacts, in the sidebar, each with a view of itself: start a document, slides, a sheet, a design, a dashboard, a diagram or an animation from there, and sort them into folders.
- **Real Word, PDF, PowerPoint and Excel files:** ask for one and you get that very file, shown in the app. Export almost anything as a web page (HTML) or Markdown: a document also as Word or PDF, a presentation as PowerPoint or PDF, a table as Excel, CSV or PDF, a drawing as SVG, PNG or PDF. Excel files keep their formulas, PowerPoint charts can be edited. Attach a Word, PowerPoint or Excel file, and the AI reads what it says.
- **Look at a file before you send it:** click anything attached to a message, in Chat or in Code, to open it full screen: pictures, PDF, Word, PowerPoint, Excel, tables, web pages, text, code, sound, film, and the list of what an archive holds. The files already sent open too.
- **A memory for your chats:** what the AI learns of you is kept as short notes you can read, change, delete, pause or empty. You can also leave it out of one chat. Your projects keep their own.
- **Private chats:** in no list, search or memory, and gone when you leave them.
- **Past chats:** ask about something said in another chat, and the AI looks for it.
- **Continue in Code:** take a chat to a project, with what was said and the very files it made.
- **Try again:** a request that failed says why (no internet, the AI's service overloaded, signed out, conversation too long) and starts again in one click, with the same AI or the other.
- **Codex writes live,** reads your messages while it works, and in "Edit files" asks before a command the project doesn't know, as Claude does. It needs Codex 0.179 or newer; when its own settings prevent it, Codex runs as before.
- **Messages that wait:** Ctrl+Enter keeps a message for when the AI is done. Until then you can send it now, change it or remove it.
- **Work until the checks pass:** switch it on in the + menu and the AI goes on until your project's checks pass, three corrections at most.
- **Keep running when the window is closed:** a setting, off at first. Cræftware then stays beside the clock with its AIs at work.
- **Passwords and keys in a private card:** the AI asks for one there, and you can keep one found in your message the same way. It becomes a variable of the project, and its value stays out of the conversation.
- **A client's look:** Word, PDF, slides and pages made in Chat take the colour, font and logo of a client's Brand tab, and sheets its colour.
- **Spaces:** a client's chats together, with their files, instructions and own memory.
- **The AI looks at its own work** in the browser before it says it is done.
- **Waiting for you:** one list, over all your projects and chats, of questions, changes to review and work that did not finish. Ctrl+. goes to the next one, and Ctrl+K finds any conversation by its name.
- **Continue** in one click when Cræftware closed, was updated or stopped in the middle of the AI's work.
- **Your own instructions for every chat,** in Chat's Memory page.
- **Questions with buttons in Chat,** as in Code.
- **Sources beside the sentences** that rest on a web page, with the page's title.
- **"This page has an error: Fix"** on a page the AI made that breaks.
- **Warnings before trouble:** Claude's sign-in about to end, a usage limit nearly reached, Claude's servers busy, or a Claude Code too old for Auto. What Claude was refused is listed under its answer.
- **What is new is marked:** a conversation that ended since you opened it, one that did not finish, and a dot on Chat or Code when something waits there.
- **Files the AI deletes or renames** can go from your project too. Each deletion waits for your tick in the review, and Undo apply brings the file back.
- **Copy your own messages,** as you copy the answers.
- **Side chat:** ask Claude or Codex a question while they work, without disturbing them. It knows the conversation, changes nothing, and goes with its tab.

### Changed

- **FrescoKit is now Cræftware,** with a new logo: the æ of its name, as a printer's letter. Windows lists it as Craeftware. An installation you already have is updated in place, with its projects, settings and sign-ins; its shortcuts take the new name. One pinned to the taskbar keeps its old label until you pin it again.
- **The new name is everywhere:** your data moves by itself from `.frescokit` to `.craeftware` at the first start, and a project you already have takes the new names at its next upgrade, which lists your files it changes. A shortcut pinned to the taskbar has to be pinned again.
- **A new font for the text,** Texturina, drawn in the spirit of the new name and easy to read. Code and Arabic keep theirs.
- **One switch for three places: Studio, Chat and Code.** Studio is the new name of the Projects section, and Code is Sinopis as you know it. Its words stay whole however narrow you make the sidebar.
- **The app has its own bar,** in place of the Windows title bar: the menu, the sidebar, back and forward, the conversation's name, your tabs and the window's buttons, all on one line.
- **Everything beside a conversation opens as a tab:** the browser, files, a terminal, a side chat, background tasks, the AI's changes and the activity. Open several browsers and terminals, and find them again after a reload.
- **The sidebar disappears completely** when you close it. Touch the left edge of the window to see it over the page.
- **The AI's changes are reviewed beside the conversation,** which stays in view.
- **You hear of every conversation wherever you are,** in Studio, Chat or Code: a question, an answer, or a failure, which is no longer announced as done.
- **Conversations are named after their subject,** not their first words. A name you give stays.
- **Up to 100 files in a message.** What could not be attached is named, and a message sent before its files are ready waits for them.
- **Apply asks first when something is not ticked,** as it is then discarded.
- **Compact, and the first start of the AI's version, can be stopped.**
- **In "Edit files", Claude asks before a command it does not know.** Allow it once, or always in this project. The project's own check and setup commands need no question, and the list is in Sinopis settings.

### Fixed

- **Coming back to a conversation at work** again and again could block the whole app, and the time worked started again at zero.
- **When Cræftware's own server stops,** the app starts it again and loads the page you were on. An AI that was at work shows as stopped, with its changes kept. If it keeps stopping, a page says so, with Restart and the log, in place of a window where nothing answers.
- **A short network cut** no longer makes a good Codex answer fail, and after a failure the AI still knows the conversation.
- **Text typed in an artifact** is kept when you close it.
- **Undo apply** could stop halfway and then refuse to go on.
- **Usage** left out Codex's older sessions.
- **Clean up** could remove a file attached to a message you had not sent yet.
- **Claude's to-do list** shows again with the current models.
- **Reviews have colours** for HTML, CSS, Java, PHP and Python.
- **Long conversations stay quick** while an AI writes.
- **Pictures in a conversation,** attached or made by an AI, could show as broken once the page was loaded again.
- **After opening the Browser in Sinopis,** the sidebar folded again as soon as you opened it, the app worked for nothing, and going to another page could leave the old one on screen.
- **Claude's changes stay in its own copy** until you apply them: its file tools could write anywhere on the computer. Only Full access goes outside. Read only no longer runs a command that may write without asking you.
- **Compact keeps the whole conversation,** its beginning too, not only its last pages.
- **Closing the app asks first when an AI is at work,** and so does installing an update. Everything is stopped properly before the app ends.
- **Discard and Delete ask before they remove anything** for good.
- **Work is never taken for nothing:** if a file or Git cannot be read for a moment, your projects, memories and the AI's changes stay as they are.
- **Saving no longer fails** or waits up to two seconds when another program keeps reading the same file.
- **The permission menu says what each mode really does** with commands.
- **A picture made by Codex** can no longer show up in another conversation.

## 0.12.0

### Added

- **See the helpers an AI starts:** when Claude or Codex shares its work among helpers, the conversation shows a card with how many are done and how long it takes. Click it to see what each one was asked, what it did and what it answered. You can stop one of Claude's by itself.
- **The whole output of a command:** click a command to open its output beside the conversation, where you can search and copy it.
- **A project's activity:** Sinopis opens a project on what is at work, what waits for your review, its folder, branch and variables, its instructions, memory and connectors, and what was used. In a conversation, Activity shows the same for that conversation. Instructions and memory are now there.
- **A memory for all your projects:** what the AIs should know of you everywhere. They propose a note and you decide: for all projects, for this one, or not at all. Notes can move between the two memories.
- **Instructions for everyone on a project:** write them once in Sinopis. They are saved in the project's AGENTS.md file, which you commit, and both Claude and Codex read them. Those for you alone stay on your computer.
- **Claude Code's own notes** can be read in Sinopis, beside the project's memory.
- **The Upgrades view shows FrescoKit's own notes** for a client project, beside those of its engine's packages.
- **A Tasks panel:** what is at work in a conversation and what is finished, beside the browser and the files.

### Fixed

- **Fixed in Setup and Settings:** Spring Boot projects need Java 25, which FrescoKit now asks for and installs, also when an older Java is there. It accepted Java 21, and such a project then failed to build. It also looks at `JAVA_HOME` first, as the projects do.

## 0.11.0

### Added

- **Dictate your messages:** press the microphone in the message box and speak. Your words appear as you say them, and wait in the box so you can read and change them before sending. Press again to stop, or Escape to drop what you said.
- **Choose your dictation model:** at the first launch, from the microphone, or in Settings, under Voice. Each one shows its size, its languages and our rating for accuracy, speed and dictation. It runs on your computer: nothing you say leaves it.
- **Downloads that survive a bad connection:** pause a model's download, cancel it, or lose the connection. It goes on by itself, from where it was, when the connection is back.

### Changed

- **Pages show their outline while they load,** with a soft light crossing it, instead of a spinner on an empty page.
- **The first-launch setup is centred** in the window.

## 0.10.0

### Added

- **Open the files an AI names:** click a file in an answer to read or change it beside the conversation, at the right line. What you save joins the AI's changes, so you review it with them. Right-click a name to open it in your editor (VS Code, Cursor or Windsurf), show its folder, copy its path or add it to your message.
- **Archive conversations:** put one away from its menu, with Undo. It stays whole, the search finds it, and writing in it brings it back. A conversation is archived by itself once its pull request is merged and cleaned up; a switch in Sinopis settings turns that off.
- **Plan first:** switch it on in the + of the message box, and the AI answers with a plan and changes nothing. Approve it to start the work, with the same AI or the other one, or write what should be different.
- **Have the changes reviewed by the other AI:** press Review on the changes before you apply or send them. What it finds shows at its line, and you hand one or all to the AI that wrote the code, or dismiss them. A `REVIEW.md` in your project tells it what to look at.
- **Start again from a message:** point at any message and open a new conversation from there, with the files as they were at that moment. Going back before one of your own messages puts it in the box, to write it differently. The first conversation stays whole.
- **Auto-fix a pull request:** a switch on its card. When a check fails or someone of your team comments, the AI handles it and its changes go to the pull request by themselves. It stops and tells you why after three tries, at a usage limit, or as soon as you write in the conversation.
- **Merge when ready:** a second switch merges the pull request once every check has passed. If someone else adds a commit first, it is called off. Both switches are off until you turn them on, for one pull request at a time.

### Fixed

- **A message sent while Claude works** no longer leaves the conversation "at work" long after the answer.
- **Long questions from an AI** wrap, so the answers and the button stay on the screen.
- **The message box lines up** with the cards of the conversation at any window size.

## 0.9.0

### Added

- **Commit after Apply:** once an AI's changes are in the project, Commit proposes a message you can edit and commits those files only. What you had changed or staged yourself stays as it was, and nothing is pushed.
- **Replies as they are written:** Claude's words now appear while it writes them, instead of paragraph by paragraph. Codex still sends whole messages: its command line offers nothing else.
- **Notes on the AI's changes:** in the review, click a line (Shift+click for several, or the arrows and Enter) and write what to change. All your notes go together, as one request.
- **Try the AI's version before you apply it:** a button runs it beside the project and shows it in Sinopis's browser. A client project runs on a copy of its database that is deleted afterwards, so nothing you try there is kept.
- **Longer messages:** a request can now hold 20,000 characters (it was 4,000). A large text you paste becomes an attached file you can open, put back in the message, or remove.
- **The AI sees your pages better:** in Sinopis's browser it can now take a screenshot, switch between phone, tablet and desktop widths or dark mode, wait for something to appear, and read the page's errors. You get the dark mode button too.
- **When an AI reaches its usage limit:** Sinopis says which limit and when it resets, keeps your request, and offers to continue with the other AI or at the reset time. It continues by itself only if you click for it, and you can cancel.
- **Search inside past conversations:** Search in Sinopis and Ctrl+K now look in the messages too, and open the conversation at the one you pick.
- **Name a file with @:** type @ and a few letters to pick one of the project's files, beside @Claude and @Codex. Files with secrets are not offered.
- **Open any connector:** click one, in Settings or in the + of the message box, to see where it stands, disconnect it or use another account. Those of your Claude account are changed on claude.ai, a click away. Each now has its service's own logo, or its initial.
- **Pull requests from Sinopis:** send a conversation's changes to GitHub as a pull request, from the review or after Apply. You see the repository, the account and the files first, and nothing is sent until you press the button. Later changes go to the same pull request. Your folder and branch are not touched. It needs GitHub's `gh` tool, signed in.
- **Follow a pull request in Sinopis:** its checks, comments and conflicts show in the conversation and stay up to date. One click hands the failing checks, the comments you tick or the conflicts to the AI. You see the result before anything is sent to GitHub.
- **Tidier conversations:** the commands an AI runs are now one line, such as "Ran 12 commands". Open it to see each one and its output. The Claude and Codex icons are larger, without a circle.
- **See what an AI is doing:** the command or tool it is on shows while it runs, in plain words, such as "Pulling the project" or "Using the browser".
- **Fixed in Sinopis:** a server that Claude started to check its work could keep its answer "at work" for minutes. The answer now ends when it is written.
- **Usage limits stay honest:** a figure from before the last reset is no longer shown as today's, and an old one says when it was read.
- **Quicker GitHub windows:** creating, updating or merging a pull request opens in 1 to 2 seconds instead of 4 to 6.
- **Tidier in a narrow window:** the review, the browser's bar and the message box no longer squeeze or overlap, and scrollbars are thin everywhere.
- **Merge from Sinopis:** when a pull request is ready, merge it from its conversation, in the way your repository allows. You see first what is still open about it. GitHub's rules are always kept to.
- **Clean up in one click:** after a merge, Sinopis can delete the branch on GitHub and bring your project up to date. Your own changes are never touched: if one is in the way, it tells you which.
- **Start from an issue or a pull request:** pick one from GitHub in a new conversation. On a pull request, the AI works on its branch and your changes go back there, while your project stays as it is.
- **Pull requests in the sidebar:** each conversation that has one shows its icon: open, merged or closed.
- **Ask an AI to pull or to run the project:** it now takes one step, where Codex could try for minutes. A pull never merges and never touches what you have not committed. The project opens in Sinopis's browser and keeps running after the answer. The first time, you are asked to allow its command.
- **Faster, lighter answers:** a connector you switch on is used only when a request needs it. With one on, Claude starts answering in less than half the time, and each message costs far fewer tokens.
- **Local links open in Sinopis:** click an address such as localhost:8080 in a conversation and it shows in the browser beside it. Ctrl+click opens a tab.
- **What comes next:** when an AI is done, it can offer the next step with two answers that fit your conversation. One click sends your answer.
- **Import past conversations from Sinopis settings:** Claude Code and Codex ones, those held in Claude Desktop and ChatGPT's Codex app included, found folder by folder on your computer.
- **Fixed in Settings:** long paths no longer push a box past its border, and nothing slides under the close button.
- **Import any project you already work on:** from New project, paste its GitHub link, or pick its folder or .zip. One made from the FrescoKit template keeps all its tools; any other opens in Sinopis, its files untouched.
- **Fixed when importing a project:** clicking the big box now chooses a folder, in a window with a Select Folder button. A .zip has its own link under it, or can still be dropped there.
- **One sidebar instead of two:** switch between Projects and Sinopis at its top. Each side opens where you left it, and more of the window goes to the conversation.
- **Exact Claude versions:** the model menu names each one (Opus 5.5, Sonnet 5.5) and lists it once.
- **New Claude models appear by themselves:** one that needs a newer Claude Code shows with an Update button, which updates it and picks the model.
- **Claude and Codex see each other’s pictures:** ask one what it thinks of an image the other made, or of a file you sent earlier, and it opens it.
- **A wider browser in Sinopis:** drag its edge further, down to a narrow conversation.
- **Fixed in Sinopis:** a message appears the moment you send it, and a picture you sent opens full screen with a close button.
- **Fixed:** a request could fail as it started when another program (an antivirus, a second FrescoKit window) was reading the same small file at that instant.
- **The computer stays awake while an AI works** (Windows), and can sleep again right after. The screen may still turn off. On battery, Windows may still put it to sleep after a while. A switch in Sinopis settings turns it off.
- **A page of Sinopis shortcuts:** `Ctrl /` opens it from anywhere, and the search (`Ctrl K`) finds it.
- **A warning before sending a secret:** a text that looks like it holds a password or an access key asks before it goes to the AI.
- **Quote a reply:** select words in an answer and click Quote (or `Ctrl Shift 9`) to put them in your message.
- **Your last message again:** `↑` in an empty box brings it back to edit.
- **What each reply changed:** its files and lines are counted under it, and a click shows that step alone.
- **An install that takes too long can be stopped and tried again:** when a new client's install is slower than usual, the page says so and offers Stop, then Try again. You can leave the page and come back, even after closing FrescoKit. A name already taken now says what to do: open that project, finish its install, or change the name.
- **Fixed:** with many projects in the list, or one whose git was slow, FrescoKit stopped answering while it read them. The list now shows what it has and fills in the rest.
- **Safer on your computer:** pages of other local servers, such as a project you are previewing, can no longer use your FrescoKit session.
- **Stop works at once,** also on a request still waiting for its turn, and a program left behind by a crash is stopped at the next start.
- **Fixed in the AI's changes:** files with accents or Arabic in their name, Windows line endings that looked like conflicts, work the AI had committed in its copy, and an Apply that stopped halfway when a file was locked: now nothing is applied and you are told which file.
- **Drafts, preview and Publish in your clients' back office:** saving now keeps a draft: preview it on the site, then press Publish. It also works on a phone, warns when two people edit the same thing, and has a bin to restore what was deleted.
- **A safer back office:** only its own address can use your session, you can sign out everywhere, unsafe links are refused, sign-in limits hold against automated attacks, and new passwords need 12 characters. Everyone signs in once more after upgrading a project.
- **Video heroes and nine new blocks:** pages can open on a video, and the page builder has a hero, banner, gallery, cards, questions, testimonials, figures, logos and map, with six more ready-made pages in French, English and Arabic. They are offered only where the client's site says it draws them; BLOCKS.md gives each one's data and an HTML example.
- **Each client's identity in their back office:** name, logos, icon, colour, font, corners, sign-in page, menu and e-mails come from one file in the project, `custom/brand.json`, and reach the client at the next deployment.
- **A Brand tab in each client project:** set all of that without code or AI. The real sign-in page, menu and an e-mail follow each change beside the form, in light and dark, on computer and phone, in French, English and Arabic. It warns if someone changed the file meanwhile, and each setting can go back to the project's original.
- **The new project wizard** checks the name and logo as you give them, and offers the fonts the back office has.
- **Forgotten passwords and invitations by e-mail** in the back office, once the project has a mailer and `ADMIN_URL`.
- **An easier back office to run:** one list for all pages, a dashboard of what waits for each person, an activity log in plain sentences with filters, and what is still to translate, with the way to it. New projects also have contact details and search settings.
- **An optional limit on the total size of the media** of a project.
- **Environment, allowed commands, notifications, storage and history in Sinopis settings:** variables per project passed only to the AI and the project's setup and check commands, never shown again once saved; Claude Code and Codex now get only the part of the platform's environment they need (a switch brings the whole one back); a list of commands Claude Code may run by itself; system notifications when a run ends or the AI asks something while Sinopis is in the background (off until you turn them on); the space Sinopis's working copies, undo data and kept files take, with Clean up now; and the import of earlier Claude Code and Codex conversations from a project's settings.
- **Working copy, setup, dev and check commands per project in Sinopis settings:** list folders, files or patterns the AI's working copy leaves out (the project's .gitignore is now followed in every copy); a setup command such as `npm ci` or `uv sync` that Sinopis runs in each new working copy before the AI starts, its installs kept out of the changes; a dev command and its address, so a project from scratch gets Run the project and Stop in Sinopis's browser; and a check command the AI is told about, with Run checks in the review before Apply.
- **Sinopis settings:** Settings → Sinopis, or Sinopis settings in Sinopis's column. For all projects or one project: the AI, model, effort, speed, ultracode and permission new conversations start with, and whether the AI may search the web and run commands; for all projects, where Claude Code and Codex are and keep their data, their sign-in, Codex's own configuration, the inactivity limit, the runs at once and the chat sounds. The picks you made in Sinopis move there by themselves.
- **Folders and pins for Sinopis's conversations:** Sinopis's column is now beUI's Chat App sidebar, with New conversation, Search and Import history at its top. File conversations in folders inside each project, pin the ones you use most, drag them between folders or use Move to, and rename conversations and folders in place. A conversation stays in its project. Sinopis's interface sounds are on.
- **Several conversations at once in Sinopis:** start a request in another conversation, on the same project or another, while one is working. The sidebar shows which are running and which have changes to review, and you are told when one finishes.
- **Undo apply:** after applying an AI’s changes in Sinopis, Undo apply puts the files back as they were, as long as nothing changed them since.
- **The Atelier,** the new home of Write with AI: its own place in the sidebar, a project switcher, and one context per project shared by Claude Code and Codex.
- **Model and effort** for each AI, in one menu.
- **Skills:** type / in the message box to use any skill installed for Claude Code or Codex.
- **Instructions and memory per project:** write instructions both AIs follow. They remember what matters by themselves; review, edit or delete every note.
- **Usage:** tokens per message and per conversation, by model.
- **Connectors:** MCP servers for every project (presets for Playwright, Supabase, Neon and GitHub), switched on per conversation.
- **A terminal** in the Atelier, opened where the AI works.
- **Commands:** let the AI run tests and builds in its working copy, when you switch it on.
- **An integrated browser:** see the project's back office or any local server beside the conversation. Pick an element or annotate the page to show the AI what you mean, try phone and tablet widths, start and stop the project, expand, pop out or minimize it.
- **Resizable sidebars:** drag the main sidebar and the conversation list wider or narrower.
- **Browser over terminal:** drag the line between them, or use the arrow keys, to give either more height; the choice is kept.
- **Ultracode:** a switch under the reasoning levels lets Claude work with several agents in parallel, and Codex with helper agents, at the effort you picked (for example Medium with Ultracode); it is kept per AI and shown in the picker's button.
- **The AIs use the browser themselves:** Claude and Codex open the back office, read it, click and type to check their work, with a cursor in their colour showing who is acting.
- **They ask when they need you:** questions with options, and permission requests you allow or deny.
- **Steering:** write to Claude while it works and it takes your message into account without stopping.
- **Two AIs together:** mention @Claude and @Codex in one message; they work in turn on the same copy and hand work over to each other.
- **Progress while they work:** their to-do list, the thinking status and each command with its output.
- **Context, Compact and usage limits** under the message box, and one picker for the AI, its model and its effort.
- **Attachments:** files and pasted images, and picks from the browser with your notes, as cards above the message box.
- **Generated images** can be downloaded or saved into the project.
- **Image viewer:** generated images keep their own proportions; click one to see it full screen (close with the X or Escape), select an area or draw on it, and describe the change: the marked image goes back to the AI with your request.
- **Annotate the browser's page:** pick elements, draw with a pen, rectangles, ellipses and arrows, write notes, choose the colour and width, undo and redo, then Add to chat: a picture of the page with your drawing goes to the AI with the elements you picked.
- **Back office credentials on a scratch card:** in the back office panel, Reveal credentials opens a metal scratch card in the project's own colour. Scratch it, or use Show without scratching, then scroll its strip to go from the e-mail to the password to the sign-in code, and click to copy the one shown.
- **Projects as folders** in the Atelier, each with its own conversations.
- **A database choice** for new projects: the built-in PostgreSQL, Supabase or Neon, with a connection test.
- **Projects from scratch:** New project now asks how to start: from the FrescoKit template, as before, or from scratch with any folder you pick or a new one. A project from scratch opens straight in Sinopis, where Claude Code and Codex work on it with the terminal, the browser on a local address, review and apply, without the template's canvas, modules, upgrades or back office.
- **Bring in earlier AI work:** when you add a folder, or from Instructions and memory in Sinopis, FrescoKit finds the Claude Code and Codex sessions started in that folder on this computer and brings the ones you pick in as Sinopis conversations you can carry on, with its instruction files and a list of its skills. Obvious keys are hidden, nothing leaves your computer unless you ask for a short summary, and it says plainly what it cannot read (Cursor and Windsurf chats, claude.ai and ChatGPT).

### Changed

- **Follow-ups use far fewer tokens:** Claude and Codex now carry on their own session of a conversation, as in their own apps, instead of being sent all of it again. In our measurements a follow-up to Claude wrote 621 to 775 new tokens instead of 4,700 to 8,600. When you discard, apply or undo changes, or the other AI worked meanwhile, the AI is told.
- Compact, and the summary when importing history, no longer load your whole Claude setup.
- **Sinopis's conversation on beUI's chat parts:** each reply shows who answered and when, what the AI read, changed and looked up in one folded list, and the web pages it used as sources; tables and code still draw. The message box keeps everything it had (the + menu, attachments, @mentions, skills, the model picker, writing to the AI while it works) and plays a sound when you send.
- **Faster, lighter AI runs in git projects:** Sinopis now works in a git worktree of the project instead of a full copy, starting from the project exactly as it is, unsaved work included, without touching your branch or files.
- **No more 10-minute cut-off in Sinopis:** an AI run now stops only after 15 minutes without any activity, so long ultracode runs can finish.
- **A safer Apply in Sinopis:** a file you changed while the AI worked is merged with the AI’s change instead of being overwritten. Where both changed the same lines, nothing is written until you choose whose version to keep.
- Write with AI is now called the Atelier everywhere.
- The Atelier can change any part of a project, FrescoKit's core included (with a warning: an upgrade replaces those changes).
- The terminal sits in the right panel with the browser.
- A project's sections (Canvas, Modules, Code…) are in the sidebar under the project, instead of tabs.
- Instructions and memory open in a dialog.
- Borders show better in light mode.
- The Modules tab lists the modules a project came with, and those an AI adds.
- Entering the Atelier folds the sidebar to give it room.
- A short message now uses a fraction of the context it did (about 15K instead of 50K for Claude), and the context meter shows what the conversation really holds.
- The splash screen reveals the name under the logo.
- A new model picker: providers, searchable models with shortcuts, reasoning, Standard or Fast, and permissions from read only to full access.
- The + of the message box adds files, photos or a whole folder, opens slash commands, connectors and the permission mode.
- Any file can be attached, shown as a card with its type; files can be dragged onto the conversation.
- Settings and the other windows open slightly bigger.
- Attached files sit inside the message box and stay with your message in the conversation.
- AI replies are no longer cut short; tables are drawn as tables, and long commands or code no longer stretch the conversation.
- Settings shows a missing tool with Copy and Install buttons.
- A new Connectors page: a catalogue of useful connectors grouped by type, with each service's own icon.
- Long names and paths wrap inside their boxes everywhere.
- A Usage window in the sidebar: cost, tokens and limits of Claude Code and Codex on this computer.
- The AI workspace is now called Sinopis (سينوبيس in Arabic), after the red earth fresco painters sketched with, and clients are now projects.
- Connectors already set up in Claude Code and Codex show as connected; others sign in with your account or a key, with a link to the page that creates it.
- A + beside each project in Sinopis starts a conversation there.
- Fast and the permission mode chosen in the picker now really apply.
- Windows and menus use a neutral grey, without the warm cast.
- The new-client wizard links straight to where Supabase and Neon show the connection string.
- The desktop app grants its permissions to the platform's own page only.
- The model picker offers Claude's real versions (Opus 5.5, Fable 5.2, Sonnet 5.5, Haiku 4.5…) after the aliases, names every reasoning level in words, and shows the session and week limits on tidy lines with room between them.
- Sinopis's conversation list is narrower and runs the full height of the window. The conversation scrolls with a button back to the latest message and a rail of small marks at its side, one per message: hover or focus a mark to preview the message, click it or press Enter to jump there (on the left in Arabic). Code in replies shows with colours, line numbers and its state (Writing, then Ready), and the review shows each file's changes with both line numbers, colours and a fold.

### Fixed

- The cost and tokens under a reply are that reply's own, and Codex's context meter shows what its last call really held.
- **Nothing you type is lost:** each conversation keeps its unsent text and attachments when you open another one, reload or restart. Files attached while the AI works are now sent with your message, and a message the AI never got comes back to the box.
- Messages sent to Codex while it works are now read in the order you sent them.
- **Questions from the AI reach the right conversation:** each shows where it was asked, waits for up to 30 minutes even with FrescoKit's window closed, comes back after a reload, and marks its conversation in the list as needing your answer.
- Opening a conversation that is still working shows its reply as it is written, with Stop, instead of only its end.
- **Your AI's work is no longer lost when FrescoKit closes:** changes waiting for review are still there after a restart, an update or a crash, and a run that was at work comes back as stopped with what it had done.
- **Stopping or a failed run no longer throws work away:** the files the AI changed before it stopped are kept for review, ready to apply or to carry on.
- Project names in Sinopis’s list are no longer cut off on laptops with a touch screen: the + and menu buttons appear when you point at a project.
- When a message mentions both Claude and Codex, or names only the other AI ("give @Codex a prompt for ..."), the second now waits for the first: it runs the whole prompt the first hands it, even over several lines or with the marker in bold, or your message if nothing is handed over, and no longer starts at once with your message.
- Opening or closing the browser no longer restarts the terminal, and opening the terminal no longer reloads the browser.
- With Ultracode on, Claude now gets the tool it needs to run its agents in parallel; before, the switch showed as on but Claude could not start them.
- A project from scratch can no longer be placed on a folder that holds your other projects or inside a FrescoKit project, and its new folder is now always the one the form shows, even when the name contains a slash.
- Bringing in earlier AI work no longer turns Claude Code's compaction summaries into requests, hides keys in session titles too, still brings in the other sessions when one has been deleted meanwhile, shows file names correctly in Arabic, and no longer shows an old import step when Add project is opened again.
- Creating a project works again on computers with npm 12, which had stopped it with "packed.map is not a function".
- In Sinopis, scratch cards and the rail of marks no longer animate when opened from the keyboard, light project colours keep the card's text readable, a failed image change keeps the viewer open with your marks, your message no longer shows the note written for the AI, binary files and SQL comments show correctly in reviews, and an annotated page's picture now matches what you saw when the page or a panel in it was scrolled.

## 0.8.0

### Added

- A first-launch setup: pick the language and theme, check the tools your projects need and install the missing ones in one click (Windows), sign in to Claude Code or Codex, choose the projects folder with the system's folder picker, then start. Open it again from Settings → General → Run setup again.
- Write with AI shows an animation while an image is being generated, then the image itself in the conversation.
- Thinking orbs in the accent colour while the AI works.
- Codex can search the web when you turn on "Search the web", like Claude Code.

### Fixed

- Codex replies no longer include warnings about approvals or errors about MCP servers from your own Codex setup.
- Settings → Updates explains plainly when updates are not published yet, with a link to the Releases page, instead of a technical error.
- After the first message, the AI that answered stays selected.

### Changed

- The image animation has the same size as the finished image, which appears in its place.
- The button that folds the conversation list is now in the list's own header; folded, a slim rail keeps Reopen and New conversation.

## 0.7.3

### Fixed

- The app now starts on a fresh install. Version 0.7.1 stopped at launch with "Cannot find package '@frescokit/cli'": the installer had left out the links to FrescoKit's own packages.
- Running a project now works when FrescoKit is opened with administrator rights. PostgreSQL refuses to start with those rights; the app now starts it in a way that drops them.
- When the local database cannot start, the project's log says why, instead of "undefined".

### Changed

- Modules you promote to the library are kept in your FrescoKit data folder (`%USERPROFILE%\.frescokit\modules`), so updating or reinstalling the app no longer removes them.

### Behind the scenes

- Every release is now installed and tested on a clean Windows machine before it is published: install, open and close the app, create, build and run a project until its back office answers, then uninstall. A release that fails any of these checks is never published.

## 0.7.1

### Fixed

- The app no longer stops at launch with "EISDIR: illegal operation on a directory, lstat 'C:'" (the server was given a Windows path its Node.js could not open).

## 0.7.0

### Added

- First version of the desktop app for Windows: the FrescoKit platform in its own window, with the same screens as the browser version.
- Settings → Updates: check for a new version, install it and restart; optional check when the app opens.
- Settings → This computer: the tools FrescoKit needs (Node.js, npm, git, Java, Claude Code, Codex), found or missing, with the command to install each.
- A folder picker in "Add an existing project".
