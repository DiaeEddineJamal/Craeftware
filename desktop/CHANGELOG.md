# Changelog

What changes in the FrescoKit desktop app, version by version. Each release on GitHub shows its version's section (the release workflow takes it from here).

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
