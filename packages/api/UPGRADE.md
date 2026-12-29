# Upgrading @craeftware/api

Newest first. Each version says what changed and what a client project must do.

## 0.10.0

- The package is `@craeftware/api`, before `@frescokit/api` (D218), and `/api/health` says `version.craeftware`. Nothing else changes, the database included.

## 0.9.0

### Security

The back office's security, after an audit that attacked a generated project.

- **Migration 4** (`sessions`): sessions can be ended. Signing out ends that session, a password change ends the person's others, an administrator's reset or a deleted account ends all of them, and `POST /api/auth/logout-everywhere` does it on request. **Everyone signs in once more after the upgrade**, scripts holding a bearer token too; accounts and passwords stay.
- **CORS is for the public API only, without credentials**: `/api/public`, `/api/custom`, `/api/health` and the files. The session cookie is accepted from the API's own address only, for reads and writes: `corsOrigins` no longer lets the site (or a back office on another address) use it. Bearer tokens work as before from scripts and servers, but no longer from a browser on another origin to `/api/admin` or `/api/auth`.
- **Unsafe addresses are refused**: links, menus, images, videos and builder blocks accept http, https, mailto, tel, paths of the site and `#`. Any other is refused when saved, with the field named (400, `code: 'address_refused'`). One stored before stays visible in the back office and is no longer published; the first start after the upgrade lists them in the log. A hook that returns one is refused too.
- **Sign-in limits hold under parallel requests**, and there is a new one per address: 30 failed sign-ins per 15 minutes (`signIn`, env `LOGIN_MAX_PER_ADDRESS`), which doesn't stop people who signed in from that address in the last 30 days.
- **New passwords**: 12 characters, not a common one, nor the person's name or e-mail. The ones in use keep working. `ADMIN_PASSWORD` must follow the rule when it creates the first administrator (an empty database only).
- One warning in the log when forwarded headers arrive and `TRUST_PROXY` is not set.
- Malformed input answers 400 instead of 500, a malformed cookie counts as signed out, and unknown addresses under `/api` answer 404 in JSON.
- `GET /api/admin/collections/<name>` without the collection's permission gives the ID, slug and title of its published items only.
- To do: behind HTTPS, set `TRUST_PROXY` (usually 1). Read the log of the first start for addresses to correct. If `custom/routes.ts` has routes the site calls **with cookies** from another origin, set their CORS headers there. An app that adds routes under `/api` to `api.app` after `createApi` must use `routes` (`/api/custom`) instead: `/api` now ends with a 404.

### Drafts, identity, accounts and translations

**The client's identity.** New option `brandFile` (`custom/brand.json`), read once at start: logo, font, colour, corners, theme, sign-in page, menu, e-mails. A mistake in it is logged and the rest applies. `GET /api/auth/brand` gives the sign-in page's look. No route changes any of it. The sender name and logo it holds win over `MAIL_FROM_NAME` and `MAIL_LOGO`.

**Forgotten passwords and invitations.**

- **Migration 6** (`account links`): two new tables, nothing else changes.
- New option `adminUrl` (env `ADMIN_URL`), the back office's own address: links in e-mails are built from it, never from the request. **Set it in production**, or both stay off and people are told to ask an administrator; the log says so at start.
- `POST /api/auth/password/forgot`, `/password/check`, `/password/reset`, `/invitation/check`, `/invitation/accept`, `GET /api/auth/options`; `GET` and `POST /api/admin/invitations`, `POST …/:id/resend`, `DELETE …/:id` (super administrators). A link works once: 30 minutes for a password, 3 days for an invitation. Neither signs in: the person does it after, with their code.
- An invitation stops working when the person who sent it is gone or is no longer a super administrator.

**What is left to translate.** Migration 7 (`translation checks`): one new table. `GET /api/admin/translations` (`kind`, and `collection` or `ref`) and `/translations/summary` say, by language, which texts are missing or older than the default language's, from the content and its versions; `POST /translations/checked` says a translation still fits. Each person hears only about what they may open. Same on the three stacks.

**Room for the media.** New option `maxStorage` (bytes; env `UPLOAD_MAX_TOTAL_MB`), off by default: past it an upload is refused (413) and nothing of it is kept.

**The dashboard.** `GET /api/admin/dashboard`: what is saved and not published, the last changes and the data requests open, each limited to what the person may open. `GET /logs` takes several kinds of action at once (`action=page.,cpage.`).

**Drafts and Publish everywhere.** Saving a page, a settings group, a collection item or a built page keeps a draft; the public site changes only on Publish.

- **Migration 5** (`drafts`): adds the drafts beside what is online. What was published stays published, what was a draft stays one; nothing to publish again after the upgrade. An item taken off the site is told from one never published by the activity log.
- **New admin routes**: `POST …/publish` and `…/discard` for `/pages/:slug`, `/settings/:key`, `/collections/:name/:id` and `/custom-pages/:id`, and `…/unpublish` for the last two. A page's texts, SEO and added blocks (`/page-blocks/:slug`, every language) are published together. No new permission: who may edit something may publish it.
- **`PUT` and `POST` save a draft.** For a collection item (`_published`) and a built page (`published`), `true` still publishes at once and `false` takes off the site. **A script that creates items without `_published` now creates drafts**: send `_published: true`. A script that writes pages or settings must call `/publish` after.
- **Two people editing**: a read gives `base` (`_base` for an item); sent back with a save or a publication, it answers 409 (`code: 'edit_conflict'`, with `by`, `at`, `changes` and the new `base`) when someone else saved in between. A script that reads an item and sends it back whole carries `_base` with it; leave it out to overwrite.
- **Hooks** (docs/hooks.md): `entry.beforeSave`, `page.beforeSave` and `settings.beforeSave` run when a draft is saved and again on Publish, with `published` saying which (new for pages and settings). `page.afterSave` and `settings.afterSave` run on Publish only, and `entry.afterSave` no longer runs for a draft of an item that is online: they still mean "this is what the site shows". `entry.beforePublish` and `customPage.beforePublish` run, as before, when something that was off the site goes online. No `…beforeSave` hook runs when something is taken off the site: that is always possible (D170).
- **Versions**: each save keeps one, with what changed, its language and the SEO; the first save keeps the original too. `GET /revisions/…` gives `changes`, `locale`, `original`, `published` and `current`.
- **The bin**: `GET /bin`, `POST /bin/:id/restore` for deleted items and built pages, what older versions deleted included.
- **Previews**: `POST /preview` replaces `/pages/:slug/draft` and `/custom-pages/preview`, for pages, items, settings and built pages. The public API takes `?draft=<token>` on `/bootstrap`, `/pages/:slug`, `/collections/:name` and `/collections/:name/:slug`, answers in the language edited when the request names none, and forbids caching.
- **Links to built pages** go where the site's own menu and footer hold links: a flat list of footer links works, not only columns.
- `GET /links`: what the back office's link picker offers.
- **Built pages** start in their own language: a template's sample text is written in it. `GET /schema` gives each template's `header` and `outline` (the blocks it is made of).
- To do: check hooks that relied on `page.afterSave` or `settings.afterSave` at each save, and scripts that write content. In the site's front end, pass `fk-draft` on to every public request as `draft`, and show the language in `fk-locale` (docs/preview-protocol.md).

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
