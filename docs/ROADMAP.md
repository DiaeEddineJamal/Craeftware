# Roadmap

Engine first, then the platform UI (see `BRIEF.md` §8).

| Phase | What                                                                                                                                                        | Status      |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| 0     | Setup: npm workspaces, TypeScript, lint, tests, CI, docs, `CLAUDE.md`                                                                                       | in progress |
| 1     | Engine extraction: `@frescokit/schema`, `@frescokit/api`, `examples/starter` (fr/en/ar), Postgres smoke test                                                | in progress |
| 2     | Validation: rebuild Legacy on FrescoKit as client one. **Plus privacy (Moroccan law 09-08 / CNDP):** consent box, retention, export or erase one person's data | next        |
| 3     | `@frescokit/admin`: the generic back office on our UI stack, themed from brand tokens, language tabs, RTL                                                   |             |
| 4     | Core/custom enforcement: hooks, fingerprint manifest, pre-commit and CI check, generated `CLAUDE.md`                                                        |             |
| 5     | Platform UI: dashboard, new-client wizard, project workspace, Ctrl+K, upgrades diff                                                                         |             |
| 6     | Module builder and custom code slots                                                                                                                        |             |
| 7     | Generators: Nest, then Spring Boot (look at JHipster first); spec tests on every stack                                                                      |             |
| 8     | Optional AI: detect Claude Code / Codex CLI, headless mode                                                                                                  |             |
| 9     | Later: DevOps platform hand-off, importing existing projects                                                                                                |             |

## Deliberately left for later

These are tracked in the code as `TODO(frescokit)` notes. Run `git grep "TODO(frescokit)"` to list them.

- Hooks API (phase 4).
- S3 / R2 storage adapter: interface plus local disk only for now.
- Shared rate limits and lockout counters (Redis or Postgres) for several instances behind a load balancer.
- Leads and CMI payments (business modules, once two clients need them).
