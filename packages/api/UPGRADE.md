# Upgrading @frescokit/api

Newest first. Each version says what changed and what a client project must do.

## 0.8.0

- **The back office can be shown in a frame by the FrescoKit platform on the same machine** (D110): `adminFrameAncestors` (env `ADMIN_FRAME_ANCESTORS`, comma-separated) names local origins (`http://localhost:…`, `127.0.0.1`, `[::1]`) that may frame /admin; anything else is ignored, and without it the back office still refuses every frame (`frame-ancestors 'none'`, `X-Frame-Options: DENY`). Only the platform sets it, when it runs a project here.
- Nothing to do.

## 0.7.0

- **New option `assets: { dir }`** (D108): serves that folder at `/assets`, files only (no listing, no dotfiles, an hour in caches), each with `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox` so an SVG opened on its own runs nothing. FrescoKit 0.7.0's core servers pass `custom/assets`.
- Nothing to do: without the option nothing changes.

## 0.6.1

- The activity log (list, CSV, filters) waits for the log lines still being written, so an action done just before always shows (DECISIONS.md D106).
- Nothing to do.

## 0.6.0

- **`/api/health` says more** (D84): `{ ok, db, version?, modules? }`, and **503** instead of 500 when the database (or, with `upstream`, the process serving the modules) doesn't answer. `createApi` takes `version: { app, frescokit }` to report what is deployed. `upstreamReady` is exported.
- To do: a probe that expected `{ ok: true }` exactly should read `ok`. FrescoKit 0.5.0's core servers pass the version.

## 0.5.0

- **New: external collections served by another process** (D72): `createApi` takes `upstream: { url, secret }`; the admin requests of `externalCollections` are then forwarded there, after the session check, with the user, the message language and the client's address in `x-frescokit-*` headers (`UPSTREAM_HEADERS`) and rich text sanitised. The upstream's `{ key }` errors are translated. A Spring Boot project's core uses it.
- New export: `translate(key, locale, params?)`, the engine's message catalogue.
- New message: `module_unavailable` (502, the upstream is down or broken).
- Nothing to do on Express or Nest.

## 0.4.0

- **New: the engine as a library for another Node stack** (D59): `createApi` returns `engine` (the session and permission checks, the collection actions, the error answers), and takes `externalCollections`, collections whose admin routes the engine passes on to the app hosting it. A Nest project's core uses both.
- The collection routes' work moved to `collectionActions`; the routes behave as before.
- Nothing to do on Express.

## 0.3.0

- **Migration 3** (`permission_keys`): a permission new since the last start, such as a module added to the site, is given to the built-in roles that would have it; a permission a superadmin removed stays removed. Runs with `migrate()`.
- **New: module code slots** (`composeHooks`, `composeRoutes`, `defineSlot`, D54): a module's hooks run after the project's, its routes answer under `/api/custom/<module>/`.
- The editor role doesn't get a module that says editors don't see it.
- Nothing to do: the core server of FrescoKit 0.2.0 wires it all.

## 0.2.0

- **New: hooks and custom routes** (`createApi(site, { hooks, routes })`, see `docs/hooks.md`). A generated project's `core/server.ts` loads them from `custom/hooks.ts` and `custom/routes.ts`. Nothing to do unless you want them.
- `api.flush()` also waits for the `after…` hooks still running.
- New message `hook_failed`.

## 0.1.0

First version. Nothing to do.
