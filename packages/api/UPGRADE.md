# Upgrading @frescokit/api

Newest first. Each version says what changed and what a client project must do.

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
