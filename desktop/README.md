# Cræftware desktop

The platform as an app you install (DECISIONS.md D111): Tauri 2 (Rust) showing the platform's own screens, so it looks and works exactly like the browser version, with the platform's server running on a Node.js the app carries. Windows first.

## Install it (for colleagues)

You don't need the source code or a build: the app is a Windows installer.

**Before you start**

- Windows 10 or 11, 64-bit.
- Access to the Craeftware repository on GitHub. It is private: ask Luzi to add your GitHub account as a collaborator, then accept the invitation from GitHub's e-mail or your notifications.
- The tools the projects use, installed on your computer (the app carries its own Node.js for itself, but projects are built with yours):
  - **Node.js 22 or later** (with npm) and **git**: every project needs them. `winget install OpenJS.NodeJS.LTS` and `winget install Git.Git`.
  - **Java 25 or later**: only for Spring Boot projects. `winget install EclipseAdoptium.Temurin.25.JDK`.
  - **Claude Code** or **Codex CLI**: optional, for "Write with AI"; the app asks you to sign in to your subscription the first time.

  Settings → This computer, in the app, shows what it finds and the command for anything missing.

**Install**

1. Signed in to GitHub, open the repository's **Releases** page and take the latest release.
2. Download `Craeftware_<version>_x64-setup.exe` from its assets.
3. Run it. Windows may say "Windows protected your PC", because the installer is not signed with a certificate yet: click **More info**, then **Run anyway**.
4. It installs for your Windows account only, no administrator needed, and adds Craeftware to the Start menu.
5. The first time it opens, a short setup checks the tools above and installs the missing ones in one click, signs you in to Claude Code or Codex if you want, and lets you choose the projects folder. Settings → General → Run setup again opens it later.

**Where things go**

- Your projects: `%USERPROFILE%\Craeftware\clients` by default (you choose another folder when you create or add one).
- The app's own data (the project list, conversations, choices, the modules you promote to the library): `%USERPROFILE%\.craeftware`. Updates and uninstalling never touch it.
- Each colleague has their own copy and their own projects; share a project through its git repository.

**Updates**

- Settings → Updates → **Check now**, then **Install and restart**. It also checks each time the app opens; nothing installs without you.
- Until the repository is public and releases carry their update files, the check finds nothing: install a new version by downloading its installer from Releases and running it over the old one. Your projects and settings stay.

**Uninstall**

Windows Settings → Apps → Installed apps → Craeftware → Uninstall. Your projects and `%USERPROFILE%\.craeftware` are kept; delete them yourself if you want them gone.

**If something goes wrong**

- "Cræftware stopped" or "Cræftware could not start": the app's own server ended. When it ends by itself the app starts it again, twice at the most in ten minutes, and the page you were on loads again; after that this page shows, with **Restart**. If it persists, press **Show the log** and send the file to Luzi.
- The log is `%USERPROFILE%\.craeftware\logs\server.log`, with `server.old.log` before it (2 MB in all). Passwords and keys of known shapes are hidden in it, but look through it before you send it. "SYNCHRONOUS TERMINATION NOTICE" at its end comes from the local database's library each time the server ends: it is not the cause.
- Creating or running a project fails: open Settings → This computer and install what is marked missing or too old.
- Another Cræftware already open: the app keeps one window; it is brought to the front instead.
- Closing the window stops the projects you ran from it and their local database.

## How it works

- **The window** shows a splash (the mark, its terracotta bar being cut, and the drawn name), starts the server (`apps/platform/dist/server/main.js` on the bundled `node`, port 4472 when free so the platform's choices are kept), then opens the platform's address. Links to other sites open in the browser.
- **If the server ends by itself** (`src-tauri/src/watch.rs`), the app starts it again on the same port with the same token, and the page loads again where it was. The third time in ten minutes, or when it cannot start, the splash shows its last lines, Restart and the log. A server that was asked to stop (closing, an update) is never started again.
- **Closing** the app asks the server to stop what it runs (projects, the local PostgreSQL) through `/api/quit`, then ends it.
- **Desktop extras**, in the same screens: a folder picker in "Add an existing project", Settings → Updates (check, install and restart; check at launch) and Settings → This computer (the tools Cræftware uses).
- **What it carries** (`scripts/stage.mjs` → `build/runtime`): the built platform and engine packages in the repository's layout, the module library, the starter site, their production dependencies, and this machine's `node` as the sidecar.

## The name

The app is **Cræftware** on screen and **Craeftware** where "æ" is not safe: the installer, its file, the folder, the Start menu and Windows' list of apps (D215). It was FrescoKit until 0.12.0. An installation from then is updated in its own folder: `frescokit.exe` is replaced by `craeftware.exe`, and its shortcuts are made again (`src-tauri/nsis/hooks.nsh`). At its first start the app moves its data and its window's to the new names (`src-tauri/src/old_names.rs`, D218).

`icon.svg` is the app icon's source; `npm run icons -w @craeftware/desktop` makes every size of it (delete the `android` and `ios` folders it adds).

## Commands

From the repository root, after `npm run build`:

```
npm run desktop          # stage, then run the app (tauri dev)
npm run desktop:build    # stage, then build the installer (desktop/src-tauri/target/release/bundle/nsis)
```

`watch.rs` has its own tests, without Tauri: `rustc --edition 2021 --test desktop/src-tauri/src/watch.rs -o <a temporary folder>/watch-test.exe`, then run it.

Needs Rust (`rustup`, stable, MSVC on Windows) and, on Windows, the Visual Studio C++ build tools and WebView2 (both usually there).

## Updates

The app installs only updates signed with Cræftware's updater key (Tauri's own signature, free; separate from a Windows code signing certificate).

- The public key is in `src-tauri/tauri.conf.json` (`plugins.updater.pubkey`).
- The private key is **not** in the repository: `%USERPROFILE%\.tauri\frescokit-updater.key` (no password) on the machine that made it. Keep a copy somewhere safe: without it, no update can reach installed apps.
- To build signed updates locally: `TAURI_SIGNING_PRIVATE_KEY` = the key file's content, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` = empty.
- On GitHub: add the key's content as the `TAURI_SIGNING_PRIVATE_KEY` secret (and an empty `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`). Pushing a tag `v<version>` (the same as `desktop/package.json`) runs `.github/workflows/desktop.yml`: it builds the installer and publishes a release with `latest.json`, which the app reads at `plugins.updater.endpoints`.
- The app reads that address without signing in, so the releases must be readable by anyone: a public repository, or a public releases-only repository the workflow publishes to.

## Signing the installer

Without a code signing certificate, Windows SmartScreen warns the first time someone opens the installer ("More info" → "Run anyway"). With one (Azure Trusted Signing, or a certificate on a hardware token or cloud HSM), set `bundle.windows.signCommand` (or the certificate fields) in `tauri.conf.json` and the workflow's secrets.
