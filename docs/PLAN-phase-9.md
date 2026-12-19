# Phase 9 plan: DevOps hand-off, importing existing projects

Status: **parts A and C done 2026-12-19**. Luzi took every recommended answer (D81, D83–D87, D91–D93) and answered part C's questions (D89, D90); question 2, the DevOps platform, stays open (D82), so part B waits. D88 and D94 list the calls made while building.

BRIEF §8 step 9: "Later: DevOps platform hand-off, importing existing projects." BRIEF §2.5: integration with the DevOps engineer's platform "is out of scope for now… Just make sure every generated project has a clean `Dockerfile`, a `.env.example` and a documented health check." BRIEF §2.6: importing is "Later, not now. For now FrescoKit only works with projects it created." BRIEF §1: "He owns where it runs; FrescoKit owns what runs."

## 1. What exists

- Every generated project has a `core/Dockerfile` (Express, Nest and Spring Boot each have their own), a `.env.example` and `GET /api/health`.
  - **Health check:** it answers `{ ok: true }` when the database replies. It doesn't report the version, and on Spring Boot it doesn't look at the Java app.
  - **Docker:** **no image has ever been built.** There is no Docker on this machine, and CI doesn't build images.
- The dashboard checks each project's health at an address you type in. "Last deploy" is shown empty on purpose (D47): it waits for this phase.
- The platform can add a project from a folder (`POST /api/projects` with a path), but only one FrescoKit created: it needs `core/manifest.json`.
- `clients/legacy` is Legacy rebuilt on FrescoKit (phase 2). Legacy's production is never touched (D22), and there is no Legacy data migration.
- **Not known here:** what the DevOps engineer's platform is (Kubernetes, Coolify, Dokploy, a portal of his own…), how it receives an app, and what it can tell FrescoKit back.

## 2. Questions

1. **Start phase 9 now? (D81) Needs Luzi.** The brief says "later, not now" for both halves. As with Spring Boot (D71), it's his call.
   - **Recommended:** build only part A (§3) now. It has no outside dependency, and it's the brief's own minimum for deployment: images proven to build, a documented health check and a hand-off file. Parts B and C wait until question 2 has an answer.
   - **Alternative:** nothing now.
2. **The DevOps platform (D82). Needs Luzi, and probably the DevOps engineer.** What it is, and how an app reaches it:
   - an image in a registry;
   - a repository it builds itself;
   - a compose file or a Helm chart;
   - its API, if it has one.

   Also: can it tell FrescoKit "version X deployed at time T", by webhook or by an API FrescoKit polls? Without these answers, FrescoKit can only describe the app well (part A); it can't deploy it or show "last deploy".

3. **What FrescoKit hands over (D83).** Recommended: a file every project carries, `core/deploy.json`, generated and fingerprinted like the rest of `core/`. Any platform can read it, whatever question 2's answer:
   - the image's Dockerfile, port and health path;
   - each environment variable: required or optional, secret or not, its meaning (from `.env.example`);
   - the volume for uploads;
   - "needs one PostgreSQL 14+ database in UTF8";
   - the stack (Express, Nest or Spring Boot) and the start-up time to allow (longer on Spring Boot).

   A generated `DEPLOY.md` explains the same for a person. The alternative is to write the hand-off format once the DevOps platform is known (question 2), which may mean redoing this file.

4. **Health and version (D84).** Recommended:
   - `GET /api/health` answers `{ ok, version, db }` (version: the project's own version and FrescoKit's). On Spring Boot it also answers `modules`, whether the Java app replies.
   - It answers 503 when something is down, so a platform's probe sees it.
   - The dashboard shows the version it reads, the first real piece of "what is deployed". "Last deploy" stays empty until part B.
   - Alternative: keep `/api/health` as it is.
5. **What "importing an existing project" means (D85). Needs Luzi.** Options:
   - **(a)** Sites built on Legacy's engine before FrescoKit (the "festival-type sites" of BRIEF §1): their site configuration becomes a FrescoKit site definition, and their content moves into a new database. Pages, collections, settings, media and form answers are all copied from a dump, never from production (D22).
   - **(b)** A project created by FrescoKit whose files were changed outside it (lost manifest, edited core): FrescoKit adopts it back. It reports the core changes and moves them into `custom/` as hooks, by hand or with the AI helper (phase 8).
   - **(c)** Any Express, Nest or Spring app. **Not recommended:** there's no reliable way to map arbitrary code onto modules, and the result would be a project FrescoKit can't upgrade.

   **Recommended, if importing is wanted now:** (a) first, as `frescokit import`. It produces a draft site definition to finish by hand, and a data copy that is run against a copy of the database. (b) is small and could come with it.

6. **Building the images (D86).** Recommended: CI builds the Docker image of the starter on each stack (Express, Nest, Spring Boot), starts it with a database, and checks `/api/health`. GitHub's runners have Docker, so the Dockerfiles stop being untested and nothing is installed here.
   - **Alternative A:** Docker Desktop here. Its free licence is limited to small companies, so the agency's size decides it.
   - **Alternative B:** Podman here (free).
7. **Registry (D87).** Recommended: none in part A. Where images are pushed is the DevOps platform's side (question 2). CI builds them to prove they work, then drops them.

## 3. Order of work

**Part A: ready to hand off.** No outside dependency; recommended for now.

1. `docs`: this plan, the answers as D81–D87.
2. `feat(api)`: `/api/health` with the version and the database, 503 when down; the Spring Boot host adds the Java app's status. Tests.
3. `feat(cli)`: `core/deploy.json` and `DEPLOY.md` generated for each stack, from `.env.example` and the stack. Fingerprinted, and moved by upgrades. Tests.
4. `ci`: build the starter's image on each stack, run it with Postgres, check `/api/health`.
5. `feat(platform)`: the dashboard card shows the deployed version from the health check; the project view shows the hand-off file.
6. `docs`: DECISIONS, ARCHITECTURE, ROADMAP; push.

**Part B: the hand-off itself.** Waits for question 2. Deploy from the platform (behind Bencho's "slide to confirm", BRIEF §4), "last deploy" on the dashboard, and the deploy history (ReUI timeline, BRIEF §4).

**Part C: importing.** Waits for question 5. If (a): `frescokit import --from-legacy-engine <copy of the repository> [--dump <file>]`, a draft site definition, a data copy into a new database, and a report of what wasn't mapped.

## 4. Not in phase 9

- Running or hosting client apps: that's the DevOps platform's job (BRIEF §1).
- Secrets: FrescoKit says which variables are secret, but never holds their values.
- Importing arbitrary apps (question 5, option c).

## 5. Part C in detail: importing Legacy-engine sites

Answered 2026-12-19: only Legacy runs on its engine today, build it anyway (D89); data only from the owner's copy, D22 stands for Legacy (D90); the rest as recommended (D91–D93).

### What a Legacy-engine site is

- A copy of Legacy's backend. Its content model is `packages/cms/src`: pages, collections, settings and their default content, exported as `PAGES`, `COLLECTIONS` and the settings list. FrescoKit's schema was lifted from this model, so the field types are the same.
- Its database uses Legacy's tables, mostly the shape FrescoKit inherited:
  - `settings`, `pages`, `entries`, `media`, `submissions`, `revisions`, `admins`, `roles`, `audit_logs`;
  - `custom_pages` and `page_blocks`, which have no language column;
  - `login_challenges`.
- Its uploaded files are in an `uploads/` folder.
- Phase 2 did this import by hand for Legacy (`clients/legacy`). It copied the model, then wrote an adapter that assembles it with `defineSite`, plus Legacy's own choices:
  - which text is shared across languages;
  - the layout pages;
  - search labels;
  - forms and privacy (law 09-08);
  - logical alignments (D25).

### Questions

C1. **Which sites need it? Needs Luzi.** The brief's rule: nothing goes into FrescoKit until two real client projects need it. Legacy is already rebuilt by hand (phase 2), and its production is off limits (D22). If no other site runs on Legacy's engine today, the importer has no real user yet.

C2. **Where the data comes from. Needs Luzi.** D85 says from a dump, never from production. D22 also says no copy of Legacy's database. Recommended:

- the importer reads only a database copy that the site's owner provides (restored from their dump);
- for Legacy, D22 stands: the importer is tested on Legacy's design content, seeded by Legacy's own setup script in a scratch copy (as D18 does), never on Legacy's data.

C3. **The command (D89).** Recommended:

```
frescokit import --from-legacy-engine <copy of the backend> <new folder> [--database <copy's URL> --uploads <folder>]
```

- **Project:** it creates a normal FrescoKit project on Express. Its `custom/site/` holds the site's model, copied as is, plus a generated `index.ts` that assembles it. Languages default to French only, as in Legacy (D19).
- **Hand work:** whatever needs a person is marked `TODO(import)` and listed in `IMPORT.md`: the brand, privacy and forms, shared text fields, layout pages and search labels.

C4. **The data copy (D90).** Recommended: into the new project's database, after its migrations:

- **content:** settings, pages, entries, media (rows and files);
- **pages and blocks:** custom pages and page blocks, put in the default language;
- **team:** administrators and roles (Legacy's password hashes work as they are);
- **form answers:** their Legacy keys renamed (`formulaire` → `form`, `consentement` → `consent`);
- **history:** revisions.

Not copied: sign-in codes, previews and the activity log (the log stays in the old database). The copy runs once into an empty database, and refuses one that already has content. It writes a report: rows per table, and anything it couldn't map.

C5. **Tests (D91).** Recommended:

- **In CI:** a small Legacy-engine site written for the test, with no Legacy content (CI has no access to Legacy's repositories). It is imported, built and started; the test checks that its pages, entries, media and form answers read back through FrescoKit's API.
- **Locally, when the Legacy scratch copy is set:** Legacy's design content is imported, then compared with `clients/legacy`, the hand-made import.

### Order of work, once answered

1. `docs`: D89–D91.
2. `feat(cli)`: `import`, part one: the site definition and `IMPORT.md`. Tests.
3. `feat(cli)`: `import`, part two: the data copy and its report. Tests.
4. `test`: the made-up Legacy-engine site in CI, and the local check against `clients/legacy`.
5. `docs`: push.

The platform's "add project" screen gets an "Import a Legacy-engine site" entry only once a real site has been imported by the command.
