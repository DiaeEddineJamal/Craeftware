# Upgrading @craeftware/admin

Newest first. Each version says what changed and what a client project must do.

## 0.9.0

- The package is `@craeftware/admin`, before `@frescokit/admin` (D218). Nothing else changes.

## 0.8.0

### Security

- "Sign out everywhere" in My account. Changing the password says the other sessions are signed out. New passwords take 12 characters.
- Needs `@frescokit/api` 0.9.0.
- In development (`npm run dev`), the proxy keeps the back office's own address, so `CORS_ORIGINS` no longer needs it.

### Drafts, identity, pages and blocks

- **The client's identity**: logo (and one for the dark theme), icon, colour, font, corners, starting theme, sign-in page and menu, from `custom/brand.json`. The page comes with its look, so nothing flashes; fonts are served by this package, with their licences in `licences/fonts.txt`. Hiding a menu entry is presentation, never a permission: its address keeps working for whoever may use it.
- **Forgotten password** and **invitations by e-mail** (Team), when the API has a mailer and `ADMIN_URL`.
- **What is left to translate** shows in the lists (a mark per language, a filter), on the language tabs and over a translation being edited, with a button that goes to the next text.
- **One list of pages**: the site's pages and the ones built here, one row per page with its state, languages, address and last change. The old address of built pages leads to it; same permission as before.
- The media library keeps its shape while it loads, and shows the room left when the project has a limit.
- **The activity log in sentences**, day by day ("Sara published the page Home"), with the way to what changed, and filters by person, kind and date. Actions of your own code show their code.
- **A dashboard of what waits**: content to publish, new submissions, data requests and their date, texts to translate, the last changes, and shortcuts according to the person's rights.
- **Draft, Preview, Publish** in every editor, with where the content is in words: online, unpublished changes, never published, taken off the site.
- A preview that follows each edit, in the language edited, for pages, news, the menu and footer, and built pages, at every width. It says so when the site doesn't show drafts.
- The back office works on a phone and a tablet.
- A warning when someone else changed the same content, versions that say what changed, and a bin (Corbeille) that gives back deleted items and pages.
- One link picker everywhere; links to a built page at the top level of the menu.
- Blocks added to a page are reached from the page and the list of pages, and edited on an outline when the site has no live canvas.
- **Video heroes, nine new blocks and six page templates** (`@frescokit/schema`, once the site definition says `library: 'full'`; a page holding a block the site is not known to draw says so): a block list with previews and a search, templates shown as small plans, long forms in parts.
- A video field has a thumbnail, a description, automatic or on-click playback, and looping. The code YouTube, Vimeo or a map gives to embed it can be pasted whole. The media library shows videos.
- Lists of images take several at once; items show their picture, and say in the interface's language what the keyboard moves.
- Needs the matching `@frescokit/api`.

## 0.7.1

- A plain spinner instead of the thinking orbs while something loads, and the Arabic font served as files: no more font errors under the content security policy (DECISIONS.md D106).
- Nothing to do.

## 0.7.0

- A new sign-in page (DECISIONS.md D102): the form beside a panel in the client's colour, equal e-mail and password fields with the strength bar, a language switch, and the code's six slots across the form. Dates are picked in the interface's language. Empty screens say what to do next.
- Nothing to do: same screens, same addresses, same API.

## 0.6.0

- Notifications are Rare UI's toast (DECISIONS.md D101): same messages, a new look, at the end corner in the reading direction.
- Nothing to do.

## 0.5.0

- More Rare UI inputs (DECISIONS.md D100): the password field with its strength meter in My account, deleting an item from its editor asks in place, and the Settings dialog's section list. Credit unchanged (Settings → About).
- Nothing to do: same screens, same addresses, same API.

## 0.4.0

- The back office's frame of DECISIONS.md D96–D99: the site and its fold toggle at the top of the sidebar (`[` folds it), search as its first row, one header row per screen (breadcrumb and actions), Settings in a dialog (Ctrl+,) with theme previews and language, collection lists as a filtered table, the sign-in code in six slots.
- Rare UI components are inside (MIT + Commons Clause + attribution): the credit link to rareui.com is in Settings → About. Keep it.
- Nothing to do: same screens, same addresses, same API.

## 0.3.0

- The design language of DECISIONS.md D95: Geist instead of Inter, a warm-neutral ramp, the client's colour kept as the one accent, a home screen titled by its place and the date instead of a greeting, real plurals in every language, built-in role names in the interface language.
- Nothing to do: same screens, same addresses, same API.

## 0.2.0

- The back office is drawn with beUI's components instead of stock shadcn ones (DECISIONS.md D36, D37); dark mode is on `#191919`. Same screens, same addresses, same API.
- Nothing to do: the back office is built from the site definition at run time.

## 0.1.0

First version. Nothing to do.
