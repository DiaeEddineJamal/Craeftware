# Upgrading @craeftware/cli

Newest first. The CLI's version is the FrescoKit version a project's `core/manifest.json` records.

## 0.10.0

- **FrescoKit is now Craeftware** (D218): the command is `craeftware`, the packages are `@craeftware/*`, the workflow is `.github/workflows/craeftware.yml`, and a Spring Boot project's code is in `craeftware.core`, `craeftware.modules` and `craeftware.custom`.
- **Your own files change this once,** for those names only: the imports in `custom/` and wherever else the project names the core's packages. Read `git diff` before you commit.
- `/api/health` gives the core's version as `version.craeftware`, in place of `version.frescokit`. Change what reads it, if something does.
- The database is not touched: its `frescokit_migrations` table keeps its name, so the version before can still start on it.
- To do: `craeftware upgrade --yes`, then `npm install` and `npm run build`.

## 0.9.0

- **Instructions for the whole team:** `CLAUDE.md` now sends Claude Code to the project's `AGENTS.md` (the line `@AGENTS.md`), which Codex reads by itself. Write there what every AI on the project should know, in Sinopis (Instructions, For everyone) or by hand, and commit it. The file is the client's: an upgrade never creates or changes it, and a project without one goes on as before.
- `CLAUDE.md` itself stays FrescoKit's: instructions written in it are refused by the core check. Put them in `AGENTS.md`.
- Only `CLAUDE.md` and the core's manifest change: no package of the engine moves, and the database is not migrated.
- To do: `frescokit upgrade --yes`, then commit.

## 0.8.0

### Security

- **The back office's security** (`@frescokit/api` 0.9.0, `@frescokit/admin` 0.8.0): read the API's notes. Everyone signs in once more after the upgrade.
- `core/DEPLOY.md` has a section on `TRUST_PROXY`, and `.env.example` puts it near the top; new variable `LOGIN_MAX_PER_ADDRESS`.
- Spring Boot: without a module's permission the list gives published titles only, and malformed input answers 400 instead of 500. Unsafe addresses are refused before they reach the Java side; one returned by a Java hook is stored but never published.
- To do: `frescokit upgrade --yes`, then `npm install` and `npm run build`; set `TRUST_PROXY=1` behind a proxy.

### Drafts, identity and settings

- **The client's identity** in `custom/brand.json`, for Express, Nest and Spring Boot alike: it wins over `brand` in the site definition, field by field, and an upgrade never touches it. New projects have one; an existing project goes on without. `readBrand`, `checkBrand`, `writeBrand` and `saveBrandAsset` read and write it safely. `--logo` takes a file, no longer an address.
- The Docker image holds `custom/`: the logo and the identity were missing from it.
- New variable `ADMIN_URL`, the back office's address, for the links in e-mails. **Set it in production.**
- New variable `UPLOAD_MAX_TOTAL_MB`: room for all the uploaded media. Empty: no limit, as before.
- **Drafts and Publish** on Express, Nest and Spring Boot alike: read the API's notes.
- Nest: the generated services and controllers have `publish`, `unpublish` and `discard`. A service that overrides `update` keeps running on each save; override `publish` too for a check that matters only when an item goes on the site.
- Spring Boot: `CollectionService` has `publish`, `unpublish` and `discard`; `beforeSave` runs for a draft (`published()` false) and again on Publish, `afterSave` not for a draft of an item on the site. `ModuleKit` has the transactions (`tx()`).
- New projects have a video in the hero of their home page, beside the image. An existing project adds the field itself: `custom/site/` is the client's.
- `CLAUDE.md` names the one case in which `core/` may be edited, in Sinopis.
- New projects have two more groups of settings, **Contact details** (phone, WhatsApp, e-mail, address, map, hours, social networks) and **Search and sharing** (title pattern, description, share image), saved and published like the others. The site's front end reads them in `/api/public/bootstrap`; it puts the page's title where the pattern says `{page}`. An existing project copies them from a new one if it wants them.
- New projects declare the links of their menu and footer as address fields.
- To do: `frescokit upgrade --yes`, then `npm install` and `npm run build`. The database is migrated at the next start.

## 0.7.0

- The core servers serve the project's own files, `custom/assets/`, at `/assets` (D108): the logo the wizard saves there, and anything the client adds. Files only, never a listing or a dotfile, with a policy that keeps an SVG from running anything. `create` takes `assets` (file name → bytes) to put files there; the vendored engine moves to `@frescokit/api` 0.7.0.
- To do: `frescokit upgrade --yes`, then `npm install` and `npm run build`.

## 0.6.1

- The generated CI workflow (`.github/workflows/frescokit.yml`) uses the current GitHub Actions: `actions/checkout@v7`, `actions/setup-node@v7`, `actions/setup-java@v6`. The older ones ran on Node 20, which GitHub is retiring.
- To do: `frescokit upgrade --yes` (only that file changes).

## 0.6.0

- **Importing a Legacy-engine site** (D89–D94): `frescokit import --from-legacy-engine <backend> <folder>` and `frescokit import-data <folder> --from <copy> --into <new> [--uploads <folder>]`. Nothing changes in existing projects: their core is the same as 0.5.0's.

## 0.5.0

- **The hand-off** (D83): `core/deploy.json` and `core/DEPLOY.md` describe what the app needs to run: its image, port, health check and start-up time, every environment variable (required, secret, default, meaning), the uploads volume and the database. Generated for the project's stack, fingerprinted, kept current by upgrades.
- The core servers report the project's version and FrescoKit's in `/api/health` (D84); the vendored engine moves to `@frescokit/api` 0.6.0.
- The Spring Boot image copies all of `core/` and `custom/` to build (a project with no module has no `core/modules` in git) and builds its Node part on the same Debian image it runs on.
- The generated CI workflow is unchanged; `.env.example` has comments for `PORT`, `SESSION_TTL` and `LOGIN_*` in new projects (it is the client's file: an upgrade doesn't touch it).
- To do: `frescokit upgrade --yes`, then `npm install` and `npm run build`.

## 0.4.0

- **Spring Boot** (D71–D78): `frescokit create --backend spring` makes a project whose modules are Java on Spring Boot 4.2 (Java 25): the engine forwards the modules' admin routes to a Spring Boot app it starts on a local port (`core/spring.ts`, `core/spring/`), and each module is generated from its spec into `core/modules/<name>/` (a base service and a controller); its service, `custom/modules/<name>/<Name>Service.java`, is the client's, written once. `npm run build` also builds `dist/spring/app.jar` with the Maven wrapper: a JDK 25 is needed to build and run. `frescokit generate` and `upgrade` handle Spring like Nest.
- `frescokit generate` retires the service of a module that was removed, on Nest and Spring Boot (D80): deleted when it was never changed, else renamed `.removed`, so the project still builds.
- The vendored engine moves to `@frescokit/api` 0.5.0.
- To do on Express and Nest: `frescokit upgrade --yes`, then `npm install` and `npm run build`.

## 0.3.0

- **Nest** (D58–D63): `frescokit create --backend nest` makes a Nest project: the engine serves everything but the modules' admin routes, which Nest serves with modules generated from their specs into `core/modules/`; each module's service is the client's code slot in `custom/modules/<name>/<name>.service.ts`, written once. `frescokit generate` writes the modules again after a spec changes (the platform runs it). An upgrade generates them with the new FrescoKit.
- The vendored engine moves to `@frescokit/api` 0.4.0.
- To do on Express: `frescokit upgrade --yes`, then `npm install` and `npm run build`.

## 0.2.0

- **Modules** (D51–D55): `core/server.ts` merges `custom/modules/` (specs and code slots) into the site; `core/tsconfig.json` builds JSON module specs.
- `frescokit upgrade` creates the client files an older project lacks, here `custom/modules/index.ts`, and never overwrites one.
- To do: `frescokit upgrade --yes`, then `npm install` and `npm run build`.

## 0.1.0

First version: `create`, `check`, `upgrade`. Nothing to do.
