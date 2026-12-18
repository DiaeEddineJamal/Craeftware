# Phase 7 plan: generators (Nest), and spec tests on every stack

Status: **done 2026-12-18**. Questions answered by Luzi's standing instruction (take every recommended answer, DECISIONS D58–D63); D64 lists the calls made while building.

BRIEF §2.4 and §8 step 7: generators turn a module spec into code for each back-end stack, and one test suite per module, written against the spec, runs against every stack. The stack order is **Decided**: Express, then Nest, then Spring Boot, and "don't start a new stack until the previous one runs a real client".

## 1. What exists

- Module specs (`ModuleSpec`, phase 6) and the module builder. On Express a spec is interpreted: `withModules` makes it a collection, and the engine serves the collection contract (`/api/admin/collections/:name`, `/:id`, reorder, duplicate; the public reads) for every collection.
- The back office talks only to that contract, so any stack that serves it works with the one back office.
- A project's `core/` is FrescoKit's (fingerprinted, replaced by upgrades) and `custom/` the client's. The wizard shows Nest and Spring Boot as "later".
- This machine has no Java, Maven or Gradle (and no Docker).

## 2. Questions (answered by the recommended choice, D58–D63)

1. **What phase 7 covers (D58).** Recommended: the spec test suite and the Nest generator. Spring Boot starts once a real client runs on Nest (the brief's rule), as its own phase; the JHipster look is written down now (§5) so that phase starts from it. Alternative: build Spring Boot now too, which the brief rules out and this machine can't build.
2. **What a Nest project is (D59).** Recommended: a Nest app (Nest 12, the current major when built; the plan first said 11) (`@nestjs/platform-express`) that hosts the shared Node engine for everything that isn't a module (sign-in, team and roles, media, pages and the page builder, forms, privacy, the back office), and serves each module as real, generated Nest code: a module, a controller on the same contract URLs, and a service on the engine's shared content store (the same validation, database layer and field model, as the brief asks of Express and Nest). Alternative: generate all of it as Nest code, which duplicates the engine and gives two engines to keep in step.
3. **Where generated code lives (D60).** Recommended: the generation-gap pattern. `core/modules/<name>/` holds what is generated from the spec (regenerated on every change, fingerprinted; `frescokit generate` rewrites it and the manifest's entries). `custom/modules/<name>/<name>.service.ts` subclasses the generated service, is written once and is the client's code slot on Nest (Nest's own way to add behaviour: override a method, inject a provider, add a route). Alternative: generate into `custom/` once, which loses regeneration when the spec changes.
4. **The spec test suite (D61).** Recommended: `packages/spec-tests` (private, never published): `specSuite(spec, target)` builds Vitest tests from a module spec alone (create with every field type, read, list, update, reorder, duplicate, delete; required fields and bad values refused with the catalogue's errors; references to missing items refused; editors refused when `access.editors` is false; each language returned). It runs against a generated Express project and a generated Nest project, from the same spec. Alternative: tests written per stack, which can drift apart.
5. **Express (D62).** Recommended: stays interpreted. On Express the engine is the generated code; `withModules` is its generator. The spec tests prove both stacks behave the same.
6. **Choosing the stack (D63).** Recommended: `frescokit create --backend express|nest` (default express), recorded in the manifest's `stacks`; the wizard's Nest choice turns on; the platform runs `generate` after saving a module in a Nest project. Switching an existing project's stack is not built.

## 3. Order of work (small commits, each passes `npm run check` and `npm run e2e`)

1. `docs`: this plan, D58–D63.
2. `feat(spec-tests)`: `specSuite(spec, target)`; run against the Express starter with a test module.
3. `feat(api)`: what a Nest project needs from the engine as a library (the content store, the context, auth and permission checks callable from a Nest guard), without changing the Express app's behaviour; tests.
4. `feat(cli)`: the Nest generator (`generate` for a spec: module, controller, service), the Nest core template (main.ts, app module hosting the engine), `create --backend nest`, the manifest's stack, `generate` in the CLI; tests.
5. `test`: a generated Nest project installed, built, started and passing the spec suite (next to the Express one).
6. `feat(platform)`: the wizard's Nest choice, `generate` after a module is saved in a Nest project, the stack on the dashboard card.
7. `docs`: DECISIONS, ARCHITECTURE, ROADMAP; push.

## 4. Not in phase 7

- Spring Boot (once a real client runs on Nest; see §5).
- Switching an existing project from Express to Nest.
- Front-end stacks (Next.js, React, plain HTML) beyond what exists.

## 5. JHipster, for the Spring Boot phase

To read before that phase, written down here so it starts from it:

- JHipster (Apache-2.0) generates Spring Boot apps from JDL entity definitions, with Liquibase migrations, Spring Security and DTOs; its generators are Yeoman-based and its blueprints let a project replace parts.
- What to check then: whether a FrescoKit spec maps to JDL (fields, relations, enums; labels in three languages don't), whether a blueprint can make its REST resources serve the FrescoKit contract (paths, error shape, the JSON document per item), and whether its output stays small enough for a client's developers to own. If not, write a small generator of our own and take only ideas.
- The spec suite of step 2 is the test that Spring Boot passes, whichever way.
