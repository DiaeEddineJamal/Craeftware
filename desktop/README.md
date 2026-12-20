# FrescoKit desktop

The platform as an app you install (DECISIONS.md D111): Tauri 2 (Rust) showing the platform's own screens, so it looks and works exactly like the browser version, with the platform's server running on a Node.js the app carries. Windows first.

## How it works

- **The window** shows a splash (the mark, its terracotta passing from tile to tile), starts the server (`apps/platform/dist/server/main.js` on the bundled `node`, port 4472 when free so the platform's choices are kept), then opens the platform's address. Links to other sites open in the browser.
- **Closing** the app asks the server to stop what it runs (projects, the local PostgreSQL) through `/api/quit`, then ends it.
- **Desktop extras**, in the same screens: a folder picker in "Add an existing project", Settings → Updates (check, install and restart; check at launch) and Settings → This computer (the tools FrescoKit uses).
- **What it carries** (`scripts/stage.mjs` → `build/runtime`): the built platform and engine packages in the repository's layout, the module library, the starter site, their production dependencies, and this machine's `node` as the sidecar.

## Commands

From the repository root, after `npm run build`:

```
npm run desktop          # stage, then run the app (tauri dev)
npm run desktop:build    # stage, then build the installer (desktop/src-tauri/target/release/bundle/nsis)
```

Needs Rust (`rustup`, stable, MSVC on Windows) and, on Windows, the Visual Studio C++ build tools and WebView2 (both usually there).

## Updates

The app installs only updates signed with FrescoKit's updater key (Tauri's own signature, free; separate from a Windows code signing certificate).

- The public key is in `src-tauri/tauri.conf.json` (`plugins.updater.pubkey`).
- The private key is **not** in the repository: `%USERPROFILE%\.tauri\frescokit-updater.key` (no password) on the machine that made it. Keep a copy somewhere safe: without it, no update can reach installed apps.
- To build signed updates locally: `TAURI_SIGNING_PRIVATE_KEY` = the key file's content, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` = empty.
- On GitHub: add the key's content as the `TAURI_SIGNING_PRIVATE_KEY` secret (and an empty `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`). Pushing a tag `v<version>` (the same as `desktop/package.json`) runs `.github/workflows/desktop.yml`: it builds the installer and publishes a release with `latest.json`, which the app reads at `plugins.updater.endpoints`.
- The app reads that address without signing in, so the releases must be readable by anyone: a public repository, or a public releases-only repository the workflow publishes to.

## Signing the installer

Without a code signing certificate, Windows SmartScreen warns the first time someone opens the installer ("More info" → "Run anyway"). With one (Azure Trusted Signing, or a certificate on a hardware token or cloud HSM), set `bundle.windows.signCommand` (or the certificate fields) in `tauri.conf.json` and the workflow's secrets.
