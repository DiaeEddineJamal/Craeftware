# Roadmap

Engine first, then the platform UI (see `BRIEF.md` §8).

| Phase | What                                                                                                                                                            | Status |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 0     | Setup: npm workspaces, TypeScript, lint, tests, CI, docs, `CLAUDE.md`                                                                                           | done   |
| 1     | Engine extraction: `@craeftware/schema`, `@craeftware/api`, `examples/starter` (fr/en/ar), Postgres smoke test                                                  | done   |
| 2     | Validation: rebuild Legacy on Craeftware as client one. **Plus privacy (Moroccan law 09-08 / CNDP):** consent box, retention, export or erase one person's data | done   |
| 3     | `@craeftware/admin`: the generic back office on our UI stack, themed from brand tokens, language tabs, RTL                                                      | done   |
| 4     | Core/custom enforcement: hooks, fingerprint manifest, pre-commit and CI check, generated `CLAUDE.md`                                                            | done   |
| 5     | Platform UI: dashboard, new-client wizard, project workspace, Ctrl+K, upgrades diff                                                                             | done   |
| 6     | Module builder and custom code slots                                                                                                                            | done   |
| 7     | Generators: Nest; spec tests on every stack                                                                                                                     | done   |
| 7b    | Spring Boot (PLAN-phase-7b; started before a real client on Nest, D71)                                                                                          | done   |
| 8     | Optional AI: detect Claude Code / Codex CLI, headless mode                                                                                                      | done   |
| 9     | DevOps hand-off and importing: A (ready to hand off) and C (importing Legacy-engine sites) done; B (the hand-off) waits (PLAN-phase-9)                          |        |

## Design pass (D95)

Both apps follow the lime plaster and terracotta design language (D95): Geist, a warm-neutral ramp, terracotta on the platform, the client's colour in the back office, the core seal, the block canvas in fresco pigments, real plurals. Done on 2026-12-19.

## Design maturity pass (D96–D99)

Both apps on one frame after Linear and Supabase: the sidebar with its fold toggle and search, one header row per screen, Settings in a dialog, the step-list wizard, cards or list on the platform's home, filtered tables in the back office, skeletons, and components from Rare UI, Beautiful UI, libraries.dev and beUI. Done on 2026-12-19 (`docs/PLAN-design-maturity.md`). Open: Rare UI's redistribution clause for `@craeftware/admin` copied into client projects (D99).

## Desktop app (D111, D113)

The platform also comes as a Windows app in `desktop/`: Tauri 2 and Rust (never Electron), showing the platform's own screens, with updates from GitHub releases and Settings → Updates and This computer. Versions 0.7.0 to 0.7.3 are tagged (`v0.7.0`…`v0.7.3`); `desktop/CHANGELOG.md` also has a 0.8.0 section, which has no tag. Since D113 each installer is tested as installed before a release is published. Version 0.9.0 has its changelog section ready in `desktop/CHANGELOG.md` and is released only when Luzi says so.

Open: a code-signing certificate (SmartScreen warns on first run), a public place for releases so the updater can read them while the repository is private, and macOS and Linux builds. All are Luzi's calls.

## Sinopis, the AI harness (D114–D125)

"Help me write this" (phase 8, D103–D105) grew into Sinopis (formerly the Atelier, then Forge; routes still `/atelier`): its own place under Create in the sidebar, with a tree of projects and their conversations, one context shared by Claude Code and Codex, instructions and memory per project, the model picker (models, reasoning, Ultracode, Standard or Fast, permissions), the + menu and attachments, the integrated browser that the AIs drive through the `atelier-browser` MCP server, a terminal, connectors (a catalogue and the ones already set up in Claude Code and Codex), context, Compact and limits, a Usage window, and two AIs working together with @mentions and hand-overs. The first-launch onboarding (D114) and the wizard's database choice (D117) came with it.

Done on 2026-12-20, from HANDOVER §6.3 to §6.8 (committed locally, not pushed): the browser and terminal share the right panel's height by a drag (D118), Claude's real model versions and readable reasoning names (D119), Ultracode (D120), a second AI mentioned waits for the first one's hand-over (D121), the full-height conversation list with beUI's Message Scroller, Code Block and File Diff (D122), the image viewer with marks and a grid reveal (D123), annotating a page in the browser (D124), back office credentials on Rare UI's scratch cards, one per value (D125). Their review fixes are D128.

HANDOVER §6.1, projects from scratch, built on 2026-12-21 as D126 with the plan's recommended answers (`docs/PLAN-projects-from-scratch.md`): New project starts with the template or from scratch, and a project from scratch is any folder that opens in Sinopis, with the template's routes refused. HANDOVER §6.2, bringing a folder's earlier AI work into Sinopis, built on 2026-12-21 as D127 with the plan's recommended answers (`docs/PLAN-import-ai-history.md`): its Claude Code and Codex sessions become Sinopis conversations, its instruction files can join the project's instructions, its skills are listed, and what cannot be read is said.

`docs/PLAN-sinopis-back-office.md` (approved 2026-12-21) step 2, Sinopis's foundations, built on 2026-12-22: the name (D137), work that survives a restart (D138), questions in their own conversation (D139), drafts (D140) and each AI resuming its own session (D141). The Arabic name, سينوبيس, waits for a native reader.

Its steps 4 (the packages' half) and 5, built on 2026-12-22: the client's identity in `custom/brand.json` (D159), forgotten passwords and invitations (D160), what is left to translate (D161), one list of pages, the log in sentences and the dashboard (D162), new settings in new projects (D163), room for the media (D164) and blocks offered only where they are drawn (D165). The rest of step 4, the Brand tab in the platform, was built the same day (D167). The new Arabic texts wait for a native reader.

Step 6 of the same plan, what was worth bringing from T3 Code, built on 2026-12-22 as D148 to D158: Commit after Apply, live reply text, notes on the review's lines, the AI's version before Apply, longer messages, better browser tools, usage limits, search in messages, files with @, and smaller things. Going back to an earlier turn is left out, with what it would need (D158).

Chat, beside Code (`docs/PLAN-sinopis-chat.md`), built on 2026-12-27 as D198, for 0.13.0: chats with no project, artifacts, their memory, private chats. Its second version (Spaces, research, styles) has no plan yet.

Helpers, activity and the shared memory (`docs/PLAN-sinopis-activity.md`), built on 2026-12-26 as D195 to D197, for 0.12.0. The plan is done; what was not tried with a real AI is in HANDOVER §0.

Not verified yet: several Claude Code paths were tested only with the fake CLIs, because Claude Code was not signed in on the machine where they were built (D120, D123, D124); D119's model ids were since checked against the real Claude Code (2026-12-20); the Usage window's "Check Claude's limits" was not tried against a real account. Rare UI's Grid Reveal and Scratch Card are Rare UI's own, read from rareui.com's component pages in the integrated browser and copied with Rare UI's notice (D123, D125 amended); neither has been looked at in the built platform yet (D128).

## Deliberately left for later

These are tracked in the code as `TODO(craeftware)` notes. Run `git grep "TODO(craeftware)"` to list them.

- S3 / R2 storage adapter: interface plus local disk only for now.
- Shared rate limits and lockout counters (Redis or Postgres) for several instances behind a load balancer.
- Leads and CMI payments (business modules, once two clients need them).
- Configurable menu and footer shapes for custom-page links (today Legacy's `header.nav` / `footer.columns` / `footer.legal`).
- Builder form keys from labels in other languages (a form block's keys come from its default-language labels).
- The cookie banner (needs a front end; D21).
- How long closed rights requests are kept (`privacy_requests`).
- Legacy's `img()` paths assume local storage at `/uploads`; an S3 / R2 adapter gives other URLs.

## Phase 9 notes for what comes next

- Part A is done: `/api/health` with versions and 503 (D84), `core/deploy.json` and `core/DEPLOY.md` (D83), the three stacks' images built and run in CI (D86, `e2e/docker-smoke.mjs`), the deployed version on the dashboard.
- Part B (deploying from the platform, "last deploy", the deploy history) starts from D82: what the DevOps engineer's platform is and how an app reaches it.
- Part C is done (D89–D94): `craeftware import --from-legacy-engine` and `craeftware import-data`. Legacy's design content, imported from a scratch copy of its backend, answers page by page and collection by collection like Legacy's own backend. Only Legacy runs on Legacy's engine today (D89): the next Legacy-engine site is its first real user. The platform has no import screen yet.
- D94 lists the calls made while building part C, open to review.
- D88 lists the calls made while building part A, open to review.

## Phase 7b notes for what comes next

- Spring Boot runs the same spec suite as Express and Nest (the starter with two modules, in `projects.test.ts`), on this machine (Temurin JDK 25) and in CI (`actions/setup-java`). The Docker image is written but not built: there is no Docker here.
- Removing a module on Nest or Spring Boot retires its service (D80): deleted when the client never changed it, else renamed `.removed`, out of the build. Other files the client added for that module are not looked at.
- A Spring Boot project's `pom.xml` is core: an upgrade moves its Spring Boot version with Craeftware's (unlike Nest's dependencies, in the client's `package.json`).
- D79 lists the calls made while building phase 7b, open to review.

## Phase 8 notes for what comes next

- Phase 8's "Help me write this" has since become Sinopis (see above); these notes are kept as they were written.
- "Help me write this" works on a project's files, in a copy, approved file by file. AI in the wizard or the module builder's fields is not built, nor an `AGENTS.md` in generated projects (the preamble gives Codex the rules).
- Tests use fake CLIs; nothing has been tried against a real run in CI. Try one by hand before relying on it: a real CLI's output format can change (the activity log would get poorer, the diff wouldn't).
- D70 lists the calls made while building phase 8, open to review.

## Phase 7 notes for what comes next

- Spring Boot was started before a real client on Nest, on Luzi's word (D71): phase 7b.
- A Nest project's own Nest dependencies are not moved by an upgrade yet (TODO in `packages/cli/src/upgrade.ts`).
- D64 lists the calls made while building phase 7, open to review.

## Phase 6 notes for phase 7

- A module spec is the input phase 7's generators read: `packages/schema/src/modules.ts` (`ModuleSpec`, `spec: 1`). Field types, relations and the screen are stack-neutral; a code slot is TypeScript and Express-only today, so another stack needs its own slot shape.
- A project reads its modules on the Node engine only; the canvas shows them through the project's build.
- Upgrading a project's copy of a shared module when Craeftware's copy changes is not built (the spec records `shared.version` for it).
- D57 lists the calls made while building phase 6, open to review.

## Phase 5 notes for phase 6

- The canvas shows a project's real blocks; the module builder adds new kinds of block, and the wizard's modules list grows with it.
- The platform reads a project through its own build: a project must be installed (npm install) for its canvas.
- D50 lists the calls made while building the platform, and the brief's components left out for now, open to review.
- The platform's Arabic texts need a native speaker's review, like the back office's.

## Phase 4 notes for phase 5

- The platform UI drives `@craeftware/cli` as a library (`create`, `planUpgrade`, `applyUpgrade`, `readManifest`); `planUpgrade` already returns the changed files, a diff and the upgrade notes for an upgrades screen.
- The CLI runs from this checkout (it packs the workspace packages). Publishing it, or the engine, to a registry is not done and needs Luzi's OK (D38).
- A generated project's Dockerfile has not been built (no Docker on this machine), like the starter's.
- The back office's lists stay on beUI; ReUI's self-contained parts are taken when a screen needs one (D37).
- D43 lists calls made while building hooks and the CLI, open to review.

## Phase 3 notes for phase 4

- The back office has no extension point yet: a client's own screens (the car brand test drives…) need phase 4's hooks and `custom/` slots.
- Legacy's patched back-office copy was replaced by `@craeftware/admin` and removed (D33).
- The Arabic interface texts need a native speaker's review (D29).
- Not built on this machine (no Docker): the Dockerfiles, which now also build the back office.
- The live canvas covers blocks added to site pages; new pages use the outline and a preview tab (D35).

## Phase 2 notes for phase 3

- Legacy is a reference only (D22): there is no Legacy data migration and no cut-over. Its rebuild starts from the design content.
- The back office of phase 3 replaces the patched copy of Legacy's back office (done: removed in phase 3). Its privacy screens (person search and export, requests register, processing register) have API routes but no screens yet.
- Neither Dockerfile (starter, Legacy) has been built on this machine (no Docker): build them in CI or on a machine with Docker first.
- For Legacy to check, not code: the privacy page has no CNDP receipt number, promises answers within 30 days (the law asks for access without delay and 10 days for corrections), keeps audience cookies 13 months (D-939 says 6), and mentions attachments the membership form does not take.
