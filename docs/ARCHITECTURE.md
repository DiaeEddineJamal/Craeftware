# Architecture

This document describes what exists in the repo today. For where it's going, see `BRIEF.md` and `ROADMAP.md`.

## Layout

```
packages/
  schema/    @frescokit/schema  the content model: fields, defineSite, languages, page-builder core
  api/       @frescokit/api     the Express engine: createApi(site, options)
examples/
  starter/   a small fr / en / ar site built on both packages
apps/        the FrescoKit platform UI (phase 5)
docs/        BRIEF, ARCHITECTURE, DECISIONS, ROADMAP
```

Each package builds with `tsc -b` to `dist/`. Tests run with Vitest against the TypeScript sources.
