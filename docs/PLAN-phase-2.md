# Plan: phase 2 (Legacy on FrescoKit, plus privacy under law 09-08)

Status: **questions answered 2026-12-18** (see §2 and DECISIONS D16–D22). Waiting for the go-ahead to start coding.

Based on Legacy as of 2026-12-15 (`Legacy-BackEnd@93d07e3`, `Legacy-BackOffice@d4b876e`, `Legacy-Front@f67edd6`), read-only in `C:\Users\Luziv\reference\`.
Five readers mapped Legacy against FrescoKit (site definition, back-office API use, front API use, backend leftovers, 09-08 law), and a second reader checked each report against the code and the sources.

**The goal (BRIEF §7):** Legacy runs on FrescoKit and behaves the same, with no Legacy code in any `@frescokit/*` package. Every privacy feature is built once in the engine, so every client gets it.

---

## 1. What the investigation found

### Legacy fits the engine, with a short list of gaps

All 21 Legacy pages, 7 collections, 3 settings groups, 17 builder blocks and 4 templates can be written with `defineSite` as it is.
About **4,400 lines** move into the Legacy project. Most of it is French default content, not schema.

Every route the Legacy back office and site call exists in FrescoKit with the same path and the same response keys. These are the differences that matter:

| #   | Difference                                                                                                                                                 | What breaks                                                                  | Fix                                                                                               |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 1   | Bootstrap returns `{settings:{site,header,footer}}`; Legacy read `{site,header,footer}`                                                                    | Site edits silently don't show (the front falls back to design defaults)     | Legacy front reads `settings.*`                                                                   |
| 2   | Builder form on a site page is addressed `page:<slug>:<locale>` (D12); Legacy front sends `page:<slug>`                                                    | Every form on an existing page answers 404                                   | Legacy front sends `page:<slug>:fr`                                                               |
| 3   | Unknown block types and section backgrounds are dropped on save                                                                                            | Legacy content would be deleted on the first save                            | Legacy site definition declares all 17 blocks, its 4 hero styles and 4 backgrounds                |
| 4   | A localized `slug` field becomes `{fr:…}`, so the slug is rebuilt from the title                                                                           | `/evenements/impact-creative-awards` breaks                                  | `localized:false` on slugs (and ~55 other non-text fields: hrefs, prices, dates, phones, e-mails) |
| 5   | A save turns plain strings into `{fr:…}` maps                                                                                                              | Legacy's back office shows `[object Object]` or crashes after the first save | Per-language saves (D17)                                                                          |
| 6   | Permission labels come back as `{fr,en,ar}` maps                                                                                                           | Legacy's Roles tab crashes                                                   | Engine resolves labels to the request language                                                    |
| 7   | Search: type label from `singular`; no `data.href` for collections without a route                                                                         | Search chips count 0; agenda and studies results link to `/`                 | Engine: optional `searchLabel` and `hrefField` on a collection                                    |
| 8   | Reserved routes keep the query string (`/recherche?q=…` reserves `recherche?q=…`)                                                                          | A custom page could take `/recherche` or `/inscription`                      | Engine bug fix                                                                                    |
| 9   | `/custom-pages/targets` lists template pages and gives custom pages no group                                                                               | Link picker shows example routes like `/membres/example-bank-bank`           | Engine: skip `blocks:false` pages, add a group label                                              |
| 10  | Builder forms stored as type `form` with keys `form`/`consent`; page-block history under `slug:locale`                                                     | Legacy back office "Formulaires" tab is empty; block history is empty        | Legacy back-office copy renames `formulaire` → `form` and asks for `slug:fr`                      |
| 11  | Activity-log sender name ignores `prenom`/`nom`/`entreprise`                                                                                               | Membership entries show the e-mail instead of the name                       | Engine: optional `senderFields` per form                                                          |
| 12  | Env names changed (`MAIL_*` → `SMTP_*`); `OTP_MAX_ATTEMPTS`, `OTP_MAX_PER_WINDOW` and `SMTP_STARTTLS_REQUIRED` are not read; `CORS_ORIGINS` has no default | Legacy's `.env` doesn't work unchanged                                       | Engine reads the three missing ones; Legacy `.env.example` uses the new names                     |
| 13  | No design-asset import into the media library; no `--reset`                                                                                                | A fresh Legacy database has no images                                        | Legacy project script                                                                             |
| 14  | No sanitising of stored content at boot                                                                                                                    | Only matters for data written outside FrescoKit                              | Nothing: no Legacy data is imported (D22)                                                         |
| 15  | The sign-in e-mail has no logo                                                                                                                             | Legacy's e-mail showed its logo                                              | Engine: use `brand.logo` in the e-mail                                                            |

The engine cannot start on Legacy's existing database (migration 1 would fail with "table already exists"). That doesn't matter here: Legacy is a reference only (D22), and the rebuild starts from an empty database.

### Privacy: law 09-08 asks for more than a consent box

Checked against the official text (adala.justice.gov.ma) and the CNDP deliberations of 28/11/2025 (D-939 cookies, D-940 newsletters). The parts that touch the software:

- **Art. 5 and 19:** every form must itself show who collects, why, who receives it, the rights contact and **the CNDP receipt number**. A link to the privacy page is not enough.
- **Art. 4, 56:** consent given "indubitablement", never a pre-ticked box. Collecting without it is a criminal offence. FrescoKit enforces consent only on builder forms today, and stores no proof.
- **Art. 3, 55:** data kept no longer than **the period declared to the CNDP**. Keeping it longer is a criminal offence, so purging must actually happen. FrescoKit never purges submissions or the activity log.
- **Art. 7, 8, 9:** access (no delay), rectification or erasure of non-compliant data (**10 clear days**), opposition. FrescoKit has no per-person search, export, edit or erase.
- **Art. 10, 59:** newsletter needs prior consent and an unsubscribe in every message. Processing after an opposition is a criminal offence. FrescoKit has no unsubscribe.
- **Art. 43–44:** hosting outside Morocco needs an adequate country (EU, UK, Canada, Switzerland… not the US) and a CNDP notification or authorisation. A deployment matter, recorded per site.
- **No GDPR-style right to erasure, no portability, no breach notification** in 09-08. A reform bill reached the government secretariat in November 2026; no text is public.

---

## 2. Decisions (Luzi, 2026-12-18)

1. **The Legacy rebuild lives in `clients/legacy/`** in this repo: a workspace folder, not a `@frescokit/*` package. It moves to its own repo in phase 4. (D16)
2. **Per-language saves.** The engine accepts `?locale=fr` on page, settings and collection writes and merges that one language into the stored values, without wiping the others. A copy of Legacy's back office in `clients/legacy/backoffice/` is patched to send it. (D17)
3. **Same behaviour is proven two ways:** Legacy's own backend, copied to a scratch folder outside this repo, runs next to FrescoKit on the same seeded local data, and their answers to every Legacy request are compared. Patched copies of Legacy's site and back office in `clients/legacy/` run locally against FrescoKit for clicking through. (D18)
4. **Legacy declares French only** for now, labels in French. (D19)
5. **Errors are in one of the site's own languages**, chosen from `?locale=` or the browser among the languages the site declares. Legacy always answers in French. Amends D15. (D20)
6. **All the privacy work goes in phase 2**, including the rights-request register, the sensitive-field warning and status-based retention (§3). Only the cookie banner waits for a front end. (D21)
7. **Legacy is a reference only.** Nothing touches Legacy's production: no database copy, no cut-over, no change to the agency's repos. The patched site and back office are local copies under `clients/legacy/` and are never pushed to Legacy's repos. So there is **no Legacy data-migration script** in this phase; the rebuild starts from Legacy's design defaults and its design images. (D22)

---

## 3. Privacy in the engine (09-08)

### Site definition (`@frescokit/schema`)

```ts
defineSite({
  privacy: {
    controller: { name, address, email },     // who collects (art. 5)
    rightsContact: 'dpo@…',                    // where to send access / rectification requests
    hosting: { country: 'MA', processors: [...] },  // art. 43–44, shown in the register
  },
  forms: [{
    type: 'newsletter',
    purpose: { fr, en, ar },
    recipients: { fr, en, ar },
    legalBasis: 'consent',          // consent | contract | legal | legitimate
    cndpReceipt: 'D-NL-123/2026',   // shown in the notice
    retention: { days: null },      // null = until unsubscribe; see below for the other clocks
    consent: { text: { fr, en, ar } },
    marketing: false,               // true adds a separate, unticked prospection box
    senderFields: ['prenom', 'nom'],
    unsubscribe: true,
  }],
})
```

`defineSite` refuses a form with `legalBasis:'consent'` but no consent text, and a `retention` it can't read. Builder forms take their privacy settings from a site-level `forms` entry of type `form`. The consent text stays editable per block.

### Database (migration 2)

- `submissions` gets: `locale`, `subject` (normalised e-mail, indexed, for per-person search), `consent` (JSONB proof: time, text hash, notice version, locale), `marketing` (JSONB proof or null), `retain_until`, `unsubscribe_token`.
- New `suppressions` table: a hash of each unsubscribed e-mail per form type, so a newsletter address can't come back without a new consent.

### API (`@frescokit/api`)

- `GET /api/public/forms/:type/notice?locale=`: the notice (controller, purpose, recipients, rights contact, CNDP receipt, which fields are required) and the consent text with its version hash. The front renders it next to the form.
- `POST /api/public/submissions/:type` and `/forms/:block`: refuse a consent-based form without `consent: true` **and the current version hash**, then store the proof. The client can no longer write `consent` itself.
- `POST /api/public/unsubscribe/:token`: erase the subscriber, record a suppression, audit it with counts only.
- `api.purge()`: delete submissions past `retain_until`, anonymise IPs and user agents in the activity log after a configurable time (default 12 months), delete used sign-in challenges. The engine has no timer (D4); the client's `server.ts` calls it on an interval (the starter does it daily).
- Admin, permission `submissions`:
  - `GET /privacy/subject?email=`: every submission of one person, across all forms.
  - `GET /privacy/subject/export?email=&locale=`: JSON with field labels, purpose, recipients and source, in the requester's language (art. 7).
  - `PATCH /submissions/:id`: also edit answers (system keys stay read-only), audited.
  - `POST /privacy/subject/erase`: delete that person's submissions and scrub their name and e-mail from the activity log.
  - `GET /privacy/register`: the processing register built from the site definition (one row per form: purpose, data, recipients, retention, hosting, receipt), JSON and CSV. It feeds the CNDP declarations and the privacy page.
- Listing and exporting submissions are now audited too.
- `/api/public/custom-pages/resolve` stops exposing `updatedBy` (an editor's e-mail), `createdAt` and placements.
- Every new message in fr/en/ar.

### Retention clocks

`retention` on a form says when its data must go:

- `{ days: 365 }`: counted from the submission (`from: 'created'`, the default) or from its last change (`from: 'updated'`, e.g. "1 year after our last exchange").
- `{ days: 1095, from: 'status', status: 'closed' }`: the clock starts when the submission reaches that status (e.g. "3 years after membership ends"). Until then it is kept.
- `{ days: null }`: kept until the person unsubscribes or is erased (newsletter).
- `legalHoldDays`: a minimum the site must keep for another law (e.g. 10 years for invoices). An erasure request inside that period anonymises the person's identity and keeps the held fields (`heldFields`), instead of deleting.

`retain_until` is recomputed on every change of status or answers; `api.purge()` only reads it.

### Rights-request register

- New table `privacy_requests`: kind (access, rectification, opposition, erasure), subject, received, due date, status, outcome, notes, who handled it.
- Due dates: rectification and opposition 10 clear days (art. 8); access "without delay", shown as due the same day. Both configurable per site.
- It records that the identity was checked, **never the ID-card copy itself** (the decree asks requesters for one; it stays outside FrescoKit).
- Admin routes under `/privacy/requests` (list, create, update), permission `submissions`, every change audited. The subject's export and erase actions can be run from a request and are linked to it.
- Purged with the activity log's retention once closed.

### Sensitive-field warning

- `defineSite` and builder form saves check field keys and labels (fr/en/ar) for things that move a form into the CNDP **authorisation** regime: ID-card or passport numbers, health, religion, political or union opinions, criminal records, biometrics (art. 12, 21).
- A site form must then declare `sensitive: { authorisation: '<CNDP number>' }` or `defineSite` refuses it. A builder form save succeeds but returns a `warnings` list the back office shows, and the register flags it.

---

## 4. The Legacy client project (`clients/legacy/`)

```
clients/legacy/
  package.json            @legacy/site (private, never published)
  src/site/               defineSite: pages, collections, settings, builder (17 blocks, Phosphor icon names), forms + privacy
  src/server.ts           like the starter: env config, migrate, seed, daily purge
  scripts/import-assets.ts   Legacy's design images → media library through the storage adapter
  Dockerfile  .env.example
  test/                   API comparison and privacy tests
  front/  backoffice/     patched local copies of Legacy-Front and Legacy-BackOffice (D18, D22)
```

- The site definition is written fresh from Legacy's `@legacy/cms` (Legacy's own code; permission to reuse it is in BRIEF §7). No Legacy name, page or colour goes into a `@frescokit/*` package.
- **API comparison:** Legacy-BackEnd is copied to the scratch folder (outside this repo and outside `reference/`), installed there and started against its own local embedded Postgres; FrescoKit with the Legacy site runs against another. Both are seeded from the same design defaults. A test sends every request the Legacy site and back office make and compares the answers, after normalising the differences this plan accepts on purpose (listed in the test, each with its decision number). The comparison runs locally, not in CI, because it needs the Legacy copy.
- **Patched copies:** `front/` and `backoffice/` are copies of Legacy-Front and Legacy-BackOffice at the commits above, with only the changes listed in §1 (bootstrap reading, form address, `?locale=fr`, `formulaire` → `form`, labels). Their `@legacy/cms` copy is replaced by the Legacy site definition. They stay local: not built in CI, never pushed to Legacy's repos.

**Legacy content fixes found on the way** (your call, they're Legacy's legal text, not code): the privacy page shows no CNDP receipt number, promises answers in 30 days (the law says no delay for access, 10 days for rectification), keeps audience cookies 13 months (D-939 says 6), and mentions attachments the membership form doesn't collect.

---

## 5. Order of work (small commits, each passes `npm run check`)

**Engine fixes**

1. `fix(schema)`: reserved routes ignore `?…` and `#…`.
2. `feat(schema,api)`: collection `searchLabel` and `hrefField` for search.
3. `feat(api)`: link targets skip `blocks:false` pages and group custom pages; admin labels resolved to the request language.
4. `feat(api)`: `?locale=` on page, settings and collection writes merges one language (D17); page-block revisions take `?locale=`.
5. `feat(api)`: form `senderFields`; read `OTP_MAX_ATTEMPTS`, `OTP_MAX_PER_WINDOW`, `SMTP_STARTTLS_REQUIRED`; brand logo in the sign-in e-mail; error language among the site's languages (D20).

**Privacy**

6. `feat(schema)`: `privacy` and the form privacy fields, with checks in `defineSite`.
7. `feat(api)`: migration 2, public notice route, enforced consent with stored proof, marketing opt-in.
8. `feat(api)`: retention, `api.purge()`, activity-log anonymisation.
9. `feat(api)`: per-person search, export, rectify, erase; unsubscribe and suppressions.
10. `feat(api)`: processing register; audited reads; public custom pages stop exposing editor e-mails.
11. `feat(starter)`: privacy config in fr/en/ar and a daily purge.

**Privacy, continued**

12. `feat(api)`: retention clocks (`updated`, `status`, legal hold with anonymised erasure).
13. `feat(api)`: rights-request register.
14. `feat(schema,api)`: sensitive-field check and warnings.

**Legacy**

15. `feat(legacy)`: site definition (pages, collections, settings); `clients/*` joins the npm workspaces and the TypeScript build.
16. `feat(legacy)`: builder config, templates, forms with privacy; server, Dockerfile, `.env.example`, asset import.
17. `test(legacy)`: API comparison against Legacy's own backend.
18. `feat(legacy)`: patched local copies of Legacy's site and back office.

**Docs**

19. `docs`: DECISIONS for anything new while building, ARCHITECTURE (privacy, purge), ROADMAP (phase 2 done, what's left).

---

## 6. Not in phase 2

- Anything on Legacy's production: its database, its servers, its repos (D22). No Legacy data-migration script either.
- The new back office (phase 3). Legacy's back office is only patched, locally, to keep working.
- CMI payments (Legacy's payment step is UI only).
- The cookie banner (needs a front end; phase 3+).
- English and Arabic content for Legacy (D19).
- Building any Dockerfile (no Docker on this machine): CI could do it if you want a `docker build` step.
