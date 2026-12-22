# Upgrading @frescokit/schema

Newest first. Each version says what changed and what a client project must do.

## Next version

- The page builder's own names (blocks, layouts, templates, fields) are in Arabic too.
- Nothing to do.

## 0.3.0

- **New: safe addresses** (`isSafeAddress`, `addressProblems`, `cleanAddresses`): which addresses a link, an image or a video may hold, and finding or emptying the others in a document.
- To do: a default in the site definition with another scheme (`whatsapp:`, `data:`…) is no longer published; the API's log names it at start. Use `https://wa.me/…` for WhatsApp.

## 0.2.0

- **New: module specs** (`ModuleSpec`, `checkModuleSpec`, `withModules`, DECISIONS.md D51–D53): stack-neutral collections made with the platform's module builder, kept in `custom/modules/`.
- A collection can say `editors: false` (editors don't see it) and carries `module` when it comes from a spec. A `Site` keeps its `input`.
- Nothing to do.

## 0.1.0

First version: site definitions (`defineSite`), fields, labels in several languages, the page builder's blocks and templates, privacy declarations for forms. Nothing to do.
