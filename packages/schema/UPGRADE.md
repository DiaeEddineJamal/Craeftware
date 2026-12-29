# Upgrading @craeftware/schema

Newest first. Each version says what changed and what a client project must do.

## 0.4.0

- The package is `@craeftware/schema`, before `@frescokit/schema` (D218). Nothing else changes.

## 0.3.0

### Safe addresses

- **New: safe addresses** (`isSafeAddress`, `addressProblems`, `cleanAddresses`): which addresses a link, an image or a video may hold, and finding or emptying the others in a document.
- To do: a default in the site definition with another scheme (`whatsapp:`, `data:`…) is no longer published; the API's log names it at start. Use `https://wa.me/…` for WhatsApp.

### Identity, blocks and templates

- **The client's identity** (`Brand`): `logoDark`, `favicon`, `radius`, `theme`, `signIn` (title, text, image), `menu` (order, names, hidden entries) and `email` (sender, logo, last line), all optional; `font` is used at last, and takes one of `BRAND_FONTS` (eight open-licence families with Latin and Arabic) or a `.woff2` of `/assets`. `parseBrandFile`, `checkBrandFile`, `mergeBrand`, `brandLook` and `checkBrandAsset` read, check and apply `custom/brand.json`, which wins over the site definition's `brand` field by field.
- A `logo` with an address of another site is no longer shown: the back office's policy always blocked it. Put the file in `custom/assets/`.
- `untranslated` and `translatedTexts`: the texts a document lacks in a language, and those it has, by their path (`slides.0.title`).
- The colour maths (`accentFor`, `contrast`…) lives here; `@frescokit/ui` still exports it.
- The page builder's own names (blocks, layouts, templates, fields) are in Arabic too.
- **Nine new blocks** in four groups, **off in an existing project**: `hero`, `banner`, `gallery`, `cards`, `faq`, `testimonials`, `figures`, `logos`, `map`. What each one holds, with an accessible HTML example, is in `BLOCKS.md`. They come with `builder: { library: 'full' }` in the site definition, which new projects have. A block of yours with one of these names takes the place of the default one, and a site with `categories` of its own keeps them (the new groups are added after).
- **Six new templates** (home, about, services, landing, contact, questions), with sample text in the page's language: `build` gets it as a third argument. A template is offered only where all its blocks exist.
- **Video heroes**: the header of a built page may have `video`, `align`, `height` and `overlay` (`CPHero`), each absent until an editor sets it, with the full library too. A video value may have `alt`, `playback` (`auto` or `click`) and `loop`. `videoSource(address)` says whether it is a file, YouTube or Vimeo.
- A field may name the `part` of the form it belongs to.
- `ALL_BLOCKS` is every ready-made block; `DEFAULT_BLOCKS` stays the simple ones, so an upgrade never offers editors a block the site may not draw. A page that holds one anyway keeps it, and the back office says that visitors may not see it (`builder.undrawn`).
- To do: nothing breaks if you do nothing. To offer the new blocks, make the site's front end draw them all and the header's video, then set `builder: { library: 'full' }`. To put a video in the hero of an existing site page, add `f.video('video', …)` to its section: see the starter's home page.

## 0.2.0

- **New: module specs** (`ModuleSpec`, `checkModuleSpec`, `withModules`, DECISIONS.md D51–D53): stack-neutral collections made with the platform's module builder, kept in `custom/modules/`.
- A collection can say `editors: false` (editors don't see it) and carries `module` when it comes from a spec. A `Site` keeps its `input`.
- Nothing to do.

## 0.1.0

First version: site definitions (`defineSite`), fields, labels in several languages, the page builder's blocks and templates, privacy declarations for forms. Nothing to do.
