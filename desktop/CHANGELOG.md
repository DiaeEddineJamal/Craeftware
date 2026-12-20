# Changelog

What changes in the FrescoKit desktop app, version by version. Each release on GitHub shows its version's section (the release workflow takes it from here).

## 0.9.0

### Added

- **The Atelier,** the new home of Write with AI: its own place in the sidebar, a project switcher, and one context per project shared by Claude Code and Codex.
- **Model and effort** for each AI, in one menu.
- **Skills:** type / in the message box to use any skill installed for Claude Code or Codex.
- **Instructions and memory per project:** write instructions both AIs follow. They remember what matters by themselves; review, edit or delete every note.
- **Usage:** tokens per message and per conversation, by model.
- **Connectors:** MCP servers for every project (presets for Playwright, Supabase, Neon and GitHub), switched on per conversation.
- **A terminal** in the Atelier, opened where the AI works.
- **Commands:** let the AI run tests and builds in its working copy, when you switch it on.
- **An integrated browser:** see the project's back office or any local server beside the conversation. Pick an element or mark a region to show the AI what you mean, try phone and tablet widths, start and stop the project, expand, pop out or minimize it.
- **Resizable sidebars:** drag the main sidebar and the conversation list wider or narrower.

### Changed

- Write with AI is now called the Atelier everywhere.
- The desktop app grants its permissions to the platform's own page only.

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
