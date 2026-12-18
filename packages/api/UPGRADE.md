# Upgrading @frescokit/api

Newest first. Each version says what changed and what a client project must do.

## 0.2.0

- **New: hooks and custom routes** (`createApi(site, { hooks, routes })`, see `docs/hooks.md`). A generated project's `core/server.ts` loads them from `custom/hooks.ts` and `custom/routes.ts`. Nothing to do unless you want them.
- `api.flush()` also waits for the `after…` hooks still running.
- New message `hook_failed`.

## 0.1.0

First version. Nothing to do.
