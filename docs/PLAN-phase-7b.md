# Phase 7b plan: Spring Boot

Status: **in progress 2026-12-18**. Luzi answered questions 1 and 6 (the recommended answers); the others take the recommended answer (D71–D78).

BRIEF §2.4 and §8 step 7: the same module spec comes out as Express, Nest or Spring Boot code, and "Spring Boot is the genuinely separate build". The brief's order rule ("don't start a new stack until the previous one runs a real client") was put to Luzi on 2026-12-18; he chose to start Spring Boot now (D71).

## 1. What exists

- Module specs (phase 6) and the collection contract (`/api/admin/collections/<name>`) that the back office talks to. Content lives in one table, `entries` (`collection`, `slug`, `data` JSONB per item, `sort`, `published`), with revisions and the audit log beside it.
- Nest (phase 7): an Express host runs the shared Node engine for everything that isn't a module (sign-in, team and roles, media, pages and the page builder, forms, privacy, the back office). Each module is generated Nest code in `core/modules/<name>/`, and the client's code goes in a service under `custom/` that is written once (generation gap). The engine passes module requests on (`externalCollections`) after it has checked the session.
- `packages/spec-tests`: `specSuite(spec, target)` runs against any running API. Spring Boot passes it like Express and Nest.
- **This machine has no Java, Maven, Gradle or Docker.** winget is here.

## 2. JHipster, checked (PLAN-phase-7 §5)

- JHipster 9.2 (July 2026, Apache-2.0) generates Spring Boot 4.0 apps from JDL: one JPA entity and one table per entity, Liquibase migrations, DTOs and mappers, its own REST shape (`/api/<entities>`, paging headers), its own sign-in (JWT or OAuth2) and its own front end.
- How FrescoKit maps onto it:
  - **Items.** FrescoKit items are JSON documents in `entries`, with text in three languages and field types that JDL doesn't have (group, list, link, video, labels in three languages).
  - **Contract and errors.** The contract and its error shape (`{ error, message }` in the request's language) are not JHipster's.
  - **Sign-in.** Sign-in, roles and the back office are the engine's.
- A blueprint would have to replace almost every part. The generated app is hundreds of files, which is too much for a client's developers to own.
- **Recommendation:** a small generator of our own, in `packages/cli` like the Nest one. It takes JHipster's ideas, not its code (Apache-2.0 would allow the code; it just doesn't fit):
  - the Maven wrapper;
  - a service the client extends;
  - Testcontainers-style tests are not needed: the spec suite already runs against a live app.

## 3. Questions

1. **What a Spring Boot project is (D72). Needs Luzi.**
   - **Recommended:** the same split as Nest.
     - **The Node engine.** It still runs sign-in, team and roles, media, pages and the page builder, forms, privacy and the back office.
     - **The Java app.** Each module is generated Java code in a Spring Boot app that reads and writes the same `entries` table. Because the table is shared, references between collections, the page builder's lists, public reads, revisions and privacy exports keep working with no change to the engine.
     - **Sign-in.** The Node host is the front door. After its session check it forwards module requests to the Spring app on a local port, with the signed-in user (id, email, permissions) and a shared internal secret in headers. Spring trusts nothing else and listens on localhost only, so sign-in is written once.
     - **What the client writes.** The client's code goes in Java: `custom/modules/<name>/<Name>Service.java` extends the generated service.
   - **Alternative A:** Spring is the front door and forwards everything else to Node. This is more code in Java (uploads, cookies, origin checks).
   - **Alternative B:** all of it in Java, with no Node. This is a second engine to keep in step: auth with 2FA, roles, media, pages, page builder, forms, privacy, the audit log. It would be months of work, and the Express and Nest stacks share one engine precisely to avoid that.
2. **Versions (D73).** Recommended:
   - Java 25 (the current LTS);
   - Spring Boot 4.1 (the current stable line; 4.0 support ends 31 December 2026);
   - Spring Web MVC and `JdbcClient` on PostgreSQL;
   - no JPA, since the item is a JSON document;
   - Jackson for JSON.
   - Alternative: Spring Boot 4.0, which is what JHipster 9.2 uses, but its support ends now.
3. **Build tool (D74).** Recommended: Maven with the Maven wrapper (`mvnw`) in the project, so the only thing a developer needs installed is a JDK. This is JHipster's default, and the most common choice in client teams. Alternative: Gradle.
4. **What is generated (D75).** Recommended:
   - **In `core/` (regenerated, fingerprinted):**
     - `core/spring/`: `pom.xml`, `mvnw`, the application class, the internal-header filter, the error handler that answers in the contract's shape, the language-aware message lookup and the `entries` store.
     - `core/modules/<name>/`: one record type for the item, its validation generated from the spec (required fields, field types, select options, references that must exist), a base service and a controller on the contract URLs.
     - Error messages come from the engine's catalogue, written as `messages_{fr,en,ar}.properties` when a project is created or upgraded, so they never drift.
   - **In `custom/`:** `<Name>Service.java`, written once.
   - **Unchanged:** the audit log and revisions are written to the same tables as the engine's, in the same shape.
5. **How it runs (D76).** Recommended:
   - `npm start` starts the Node host, which starts `java -jar` as a child process (a port and the internal secret in its environment), waits for it to be ready, and stops it on exit;
   - `npm run build` also runs `mvnw package`;
   - the core Dockerfile adds a Java runtime;
   - deployment stays phase 9.
   - Alternative: two processes started separately, which makes a client wire up both.
6. **Java on this machine (D77). Needs Luzi.**
   - **Recommended:** install Eclipse Temurin JDK 25 with winget (`winget install EclipseAdoptium.Temurin.25.JDK`). The Spring tests then run here like the Node ones; they are skipped when no JDK is found, and CI gets Java from `actions/setup-java`.
   - **Alternative:** no local JDK, and the Java build and spec tests run only in CI. Every Java change would then be tested only after a push.
7. **Choosing it (D78).** Recommended:
   - `frescokit create --backend spring`;
   - the wizard's Spring Boot choice turns on;
   - the platform runs `generate` after a module is saved, as for Nest;
   - the Modules tab names the Java service file instead of the Express slot;
   - "Help me write this" works unchanged; `custom/` Java files are allowed, `core/` is refused.
   - Switching an existing project's stack is still not built.

## 4. Order of work (small commits; each passes `npm run check` and `npm run e2e`)

1. `docs`: this plan, D71–D78.
2. `feat(api)`: the engine forwards `externalCollections` to an upstream address when one is set, with the user in internal headers, and the public reads of those collections stay the engine's. Tests use a fake upstream.
3. `feat(cli)`: the Spring core template (`core/spring/`), the Java module generator, the catalogue written as `.properties`, `create --backend spring`, `generate` and `upgrade` for Spring. Unit tests check the generated files.
4. `test`: a generated Spring project built with `mvnw`, started under the Node host, and passing the spec suite next to Express and Nest. Skipped without a JDK; CI adds `setup-java`.
5. `feat(platform)`: the wizard's Spring Boot choice, `generate` after a module save, the Modules tab note, the stack on the dashboard.
6. `docs`: DECISIONS, ARCHITECTURE, ROADMAP; push.

## 5. Not in phase 7b

- The engine itself in Java (question 1, alternative B).
- Switching an existing project's stack.
- Moving a Spring project to a newer Spring Boot on upgrade. This is the same gap as Nest's dependencies, marked `TODO(frescokit)`.
- Deployment (phase 9).
