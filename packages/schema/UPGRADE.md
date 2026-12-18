# Upgrading @frescokit/schema

Newest first. Each version says what changed and what a client project must do.

## 0.2.0

- **New: module specs** (`ModuleSpec`, `checkModuleSpec`, `withModules`, DECISIONS.md D51–D53): stack-neutral collections made with the platform's module builder, kept in `custom/modules/`.
- A collection can say `editors: false` (editors don't see it) and carries `module` when it comes from a spec. A `Site` keeps its `input`.
- Nothing to do.

## 0.1.0

First version: site definitions (`defineSite`), fields, labels in several languages, the page builder's blocks and templates, privacy declarations for forms. Nothing to do.
