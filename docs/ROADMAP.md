# Roadmap

Engine first, then the platform UI (see `BRIEF.md` §8).

| Phase | What                                                                                                                                                        | Status                                                             |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| 0     | Setup: npm workspaces, TypeScript, lint, tests, CI, docs, `CLAUDE.md`                                                                                       | done                                                               |
| 1     | Engine extraction: `@frescokit/schema`, `@frescokit/api`, `examples/starter` (fr/en/ar), Postgres smoke test                                                | done                                                               |
| 2     | Validation: rebuild Legacy on FrescoKit as client one. **Plus privacy (Moroccan law 09-08 / CNDP):** consent box, retention, export or erase one person's data | done                                                               |
| 3     | `@frescokit/admin`: the generic back office on our UI stack, themed from brand tokens, language tabs, RTL                                                   | done                                                               |
| 4     | Core/custom enforcement: hooks, fingerprint manifest, pre-commit and CI check, generated `CLAUDE.md`                                                        | in progress: back office on beUI done (part A); hooks and CLI next |
| 5     | Platform UI: dashboard, new-client wizard, project workspace, Ctrl+K, upgrades diff                                                                         |                                                                    |
| 6     | Module builder and custom code slots                                                                                                                        |                                                                    |
| 7     | Generators: Nest, then Spring Boot (look at JHipster first); spec tests on every stack                                                                      |                                                                    |
| 8     | Optional AI: detect Claude Code / Codex CLI, headless mode                                                                                                  |                                                                    |
| 9     | Later: DevOps platform hand-off, importing existing projects                                                                                                |                                                                    |

## Deliberately left for later

These are tracked in the code as `TODO(frescokit)` notes. Run `git grep "TODO(frescokit)"` to list them.

- Hooks API (phase 4).
- S3 / R2 storage adapter: interface plus local disk only for now.
- Shared rate limits and lockout counters (Redis or Postgres) for several instances behind a load balancer.
- Leads and CMI payments (business modules, once two clients need them).
- Configurable menu and footer shapes for custom-page links (today Legacy's `header.nav` / `footer.columns` / `footer.legal`).
- Builder form keys from labels in other languages (a form block's keys come from its default-language labels).
- The cookie banner (needs a front end; D21).
- How long closed rights requests are kept (`privacy_requests`).
- Legacy's `img()` paths assume local storage at `/uploads`; an S3 / R2 adapter gives other URLs.

## Phase 3 notes for phase 4

- The back office has no extension point yet: a client's own screens (the car brand test drives…) need phase 4's hooks and `custom/` slots.
- Legacy's patched back-office copy was replaced by `@frescokit/admin` and removed (D33).
- The Arabic interface texts need a native speaker's review (D29).
- Not built on this machine (no Docker): the Dockerfiles, which now also build the back office.
- The live canvas covers blocks added to site pages; new pages use the outline and a preview tab (D35).

## Phase 2 notes for phase 3

- Legacy is a reference only (D22): there is no Legacy data migration and no cut-over. Its rebuild starts from the design content.
- The back office of phase 3 replaces the patched copy of Legacy's back office (done: removed in phase 3). Its privacy screens (person search and export, requests register, processing register) have API routes but no screens yet.
- Neither Dockerfile (starter, Legacy) has been built on this machine (no Docker): build them in CI or on a machine with Docker first.
- For Legacy to check, not code: the privacy page has no CNDP receipt number, promises answers within 30 days (the law asks for access without delay and 10 days for corrections), keeps audience cookies 13 months (D-939 says 6), and mentions attachments the membership form does not take. The CNDP receipt numbers and retention periods in `clients/legacy/src/site/privacy.ts` are to be confirmed against Legacy's declaration.
