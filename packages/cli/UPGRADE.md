# Upgrading @frescokit/cli

Newest first. The CLI's version is the FrescoKit version a project's `core/manifest.json` records.

## 0.2.0

- **Modules** (D51–D55): `core/server.ts` merges `custom/modules/` (specs and code slots) into the site; `core/tsconfig.json` builds JSON module specs.
- `frescokit upgrade` creates the client files an older project lacks, here `custom/modules/index.ts`, and never overwrites one.
- To do: `frescokit upgrade --yes`, then `npm install` and `npm run build`.

## 0.1.0

First version: `create`, `check`, `upgrade`. Nothing to do.
