# Plan: phase 2 (Legacy on FrescoKit, plus privacy under law 09-08)

Status: **draft, waiting for Luzi's OK** (2026-12-18). Nothing in this plan has been coded.

Based on Legacy as of 2026-12-15 (`Legacy-BackEnd@93d07e3`, `Legacy-BackOffice@d4b876e`, `Legacy-Front@f67edd6`), read-only in `C:\Users\Luziv\reference\`.
Five readers mapped Legacy against FrescoKit (site definition, back-office API use, front API use, backend leftovers, 09-08 law), and a second reader checked each report against the code and the sources.

**The goal (BRIEF §7):** Legacy runs on FrescoKit and behaves the same, with no Legacy code in any `@frescokit/*` package. Every privacy feature is built once in the engine, so every client gets it.

---

## 1. What the investigation found

### Legacy fits the engine, with a short list of gaps

All 21 Legacy pages, 7 collections, 3 settings groups, 17 builder blocks and 4 templates can be written with `defineSite` as it is.
About **4,400 lines** move into the Legacy project. Most of it is French default content, not schema.

Every route the Legacy back office and site call exists in FrescoKit with the same path and the same response keys. These are the differences that matter:

| #   | Difference                                                                                                                                                 | What breaks                                                               | Fix                                                                                               |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 1   | Bootstrap returns `{settings:{site,header,footer}}`; Legacy read `{site,header,footer}`                                                                       | Site edits silently don't show (the front falls back to design defaults)  | Legacy front reads `settings.*`                                                                      |
| 2   | Builder form on a site page is addressed `page:<slug>:<locale>` (D12); Legacy front sends `page:<slug>`                                                       | Every form on an existing page answers 404                                | Legacy front sends `page:<slug>:fr`                                                                  |
| 3   | Unknown block types and section backgrounds are dropped on save                                                                                            | Legacy content would be deleted on the first save                            | Legacy site definition declares all 17 blocks, its 4 hero styles and 4 backgrounds                   |
| 4   | A localized `slug` field becomes `{fr:…}`, so the slug is rebuilt from the title                                                                           | `/evenements/impact-creative-awards` breaks                               | `localized:false` on slugs (and ~55 other non-text fields: hrefs, prices, dates, phones, e-mails) |
| 5   | A save turns plain strings into `{fr:…}` maps                                                                                                              | Legacy's back office shows `[object Object]` or crashes after the first save | See question 2                                                                                    |
| 6   | Permission labels come back as `{fr,en,ar}` maps                                                                                                           | Legacy's Roles tab crashes                                                   | Engine resolves labels to the request language                                                    |
| 7   | Search: type label from `singular`; no `data.href` for collections without a route                                                                         | Search chips count 0; agenda and studies results link to `/`              | Engine: optional `searchLabel` and `hrefField` on a collection                                    |
| 8   | Reserved routes keep the query string (`/recherche?q=…` reserves `recherche?q=…`)                                                                          | A custom page could take `/recherche` or `/inscription`                   | Engine bug fix                                                                                    |
| 9   | `/custom-pages/targets` lists template pages and gives custom pages no group                                                                               | Link picker shows example routes like `/membres/example-bank-bank`        | Engine: skip `blocks:false` pages, add a group label                                              |
| 10  | Builder forms stored as type `form` with keys `form`/`consent`; page-block history under `slug:locale`                                                     | Legacy back office "Formulaires" tab is empty; block history is empty        | Data migration + Legacy back office renames                                                          |
| 11  | Activity-log sender name ignores `prenom`/`nom`/`entreprise`                                                                                               | Membership entries show the e-mail instead of the name                    | Engine: optional `senderFields` per form                                                          |
| 12  | Env names changed (`MAIL_*` → `SMTP_*`); `OTP_MAX_ATTEMPTS`, `OTP_MAX_PER_WINDOW` and `SMTP_STARTTLS_REQUIRED` are not read; `CORS_ORIGINS` has no default | Legacy's `.env` doesn't work unchanged                                       | Engine reads the three missing ones; Legacy `.env.example` uses the new names                        |
| 13  | No design-asset import into the media library; no `--reset`                                                                                                | A fresh Legacy database has no images                                        | Legacy project script                                                                                |
| 14  | No sanitising of stored content at boot                                                                                                                    | Only matters for data written outside FrescoKit                           | Run once in the data migration                                                                    |
| 15  | The sign-in e-mail has no logo                                                                                                                             | Legacy's e-mail showed its logo                                              | Engine: use `brand.logo` in the e-mail                                                            |

The migration cannot run the engine on Legacy's existing database: migration 1 would fail with "table already exists". The safe path is **a new UTF8 database, then copy and transform** (§4).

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

## 2. Questions before coding

1. **Where does the Legacy rebuild live?**
   - **Recommended: `clients/legacy/` in this repo** (a new workspace folder, not a `@frescokit/*` package). It uses the packages directly and runs in the same CI. It moves to its own repo in phase 4, when generated projects with `core/`/`custom/` exist.
   - Alternative: a separate private repo now. It would need the packages published or linked, which means publishing, which needs your OK each time.
   - Either way this copies about 4,400 lines of the agency's Legacy content into the FrescoKit repo on your personal account. Please confirm that's fine.
2. **What happens to Legacy's current back office?** It breaks as soon as a text value is saved as `{fr:…}` (difference 5).
   - **Recommended:** the engine accepts `?locale=fr` on page, settings and collection writes and **merges** a plain string into that language. This is what the phase 3 back office needs anyway (one language tab at a time), and it stops any single-language editor from wiping translations. Legacy's back office then needs small changes (send `?locale=fr`, read one language) in a patched copy under `clients/legacy/backoffice/`.
   - Alternative: Legacy's site definition sets `localizeByDefault:false` until phase 3. No engine work, but it contradicts "fr/en/ar from day one", and Legacy would need a content migration later.
3. **How far does "the same behaviour" go?**
   - **Recommended:** prove it at the API. Run Legacy's own backend (copied to a scratch folder, never into this repo) and FrescoKit with the Legacy site definition on the same seeded data, send every request Legacy's site and back office make, and compare the answers. Plus patched copies of Legacy-Front and Legacy-BackOffice in `clients/legacy/` that you can run locally against FrescoKit to click through.
   - Lighter: API comparison only; the site and back office are switched over later by whoever deploys Legacy.
4. **Legacy's languages.** Legacy is French only today.
   - **Recommended:** declare fr only now, with labels in French. Adding en/ar later is content work, not code.
   - Alternative: declare fr/en/ar now, with empty translations falling back to French.
5. **Error language.** D15 picks the error language from `?locale=` or the browser's language across fr/en/ar. So a French-only site shows English errors to an English browser.
   - **Recommended:** negotiate errors only among **the site's** languages. Legacy would then always answer in French. This amends D15.
6. **Privacy scope.** Recommended in phase 2: everything in §3 below. Left for later, with a `TODO(frescokit)`: a register of rights requests with deadlines, the cookie banner (front end, phase 3+), a warning when a form field looks like an ID-card number, and retention clocks driven by a status (e.g. "3 years after membership ends").
7. **The real Legacy cut-over** (copying the production database, switching the live site) is **not** in this plan. The migration script is written and tested on a synthetic Legacy-shaped database. Running it on real data is a separate step you'd schedule.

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
    retention: { days: null },      // null = until unsubscribe; or { days: 365, from: 'created' | 'updated' }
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

---

## 4. The Legacy client project (`clients/legacy/`, if question 1 is approved)

```
clients/legacy/
  package.json            @legacy/site (private, never published)
  src/site/               defineSite: pages, collections, settings, builder (17 blocks, Phosphor icon names), forms + privacy
  src/server.ts           like the starter: env config, migrate, seed, daily purge
  scripts/import-assets.ts   design images → media library through the storage adapter
  scripts/migrate-from-legacy.ts  Legacy database → new FrescoKit database
  Dockerfile  .env.example
  test/                   parity, migration and privacy tests
  front/  backoffice/     patched copies of Legacy-Front and Legacy-BackOffice (question 3)
```

**Data migration** (new UTF8 database, then copy, in one run):

1. `migrate()` on the new database.
2. Copy `admins`, `roles` (replacing the defaults), `settings`, `pages`, `entries`, `audit_logs` as they are.
3. `media` with `storage_key = filename`; `custom_pages` with `locale='fr'` and a new translation group; `page_blocks` with `locale='fr'`; page-block revisions to `slug:fr`.
4. Builder submissions: type `formulaire` → `form`, keys `formulaire`/`consentement` → `form`/`consent`, plus `locale='fr'`, and flagged **legacy consent** (no proof exists for them). Site-form keys stay as Legacy sent them.
5. Block alignment `left`/`right` → `start`/`end`.
6. Reset sequences, sanitise all stored HTML once, skip sign-in challenges and previews.
7. Print a report (row counts per table, anything it could not convert). It refuses to write into a database that isn't empty.

**Legacy content fixes found on the way** (your call, they're Legacy's legal text, not code): the privacy page shows no CNDP receipt number, promises answers in 30 days (the law says no delay for access, 10 days for rectification), keeps audience cookies 13 months (D-939 says 6), and mentions attachments the membership form doesn't collect.

---

## 5. Order of work (small commits, each passes `npm run check`)

**Engine fixes**

1. `fix(schema)`: reserved routes ignore `?…` and `#…`.
2. `feat(schema,api)`: collection `searchLabel` and `hrefField` for search.
3. `feat(api)`: link targets skip `blocks:false` pages and group custom pages; admin labels resolved to the request language.
4. `feat(api)`: `?locale=` on page, settings and collection writes merges one language (question 2); page-block revisions take `?locale=`.
5. `feat(api)`: form `senderFields`; read `OTP_MAX_ATTEMPTS`, `OTP_MAX_PER_WINDOW`, `SMTP_STARTTLS_REQUIRED`; brand logo in the sign-in e-mail; error language among the site's languages (question 5).

**Privacy**

6. `feat(schema)`: `privacy` and the form privacy fields, with checks in `defineSite`.
7. `feat(api)`: migration 2, public notice route, enforced consent with stored proof, marketing opt-in.
8. `feat(api)`: retention, `api.purge()`, activity-log anonymisation.
9. `feat(api)`: per-person search, export, rectify, erase; unsubscribe and suppressions.
10. `feat(api)`: processing register; audited reads; public custom pages stop exposing editor e-mails.
11. `feat(starter)`: privacy config in fr/en/ar and a daily purge.

**Legacy**

12. `feat(legacy)`: site definition (pages, collections, settings).
13. `feat(legacy)`: builder config, templates, forms with privacy; server, Dockerfile, `.env.example`, asset import.
14. `feat(legacy)`: data migration script and its test on a synthetic Legacy database.
15. `test(legacy)`: API comparison against Legacy's own backend (question 3).
16. `feat(legacy)`: patched front and back-office copies (question 3).

**Docs**

17. `docs`: D16+ in DECISIONS, ARCHITECTURE (privacy, purge), ROADMAP (phase 2 done, what's left), a Legacy cut-over runbook.

---

## 6. Not in phase 2

- The real Legacy production cut-over (question 7).
- The new back office (phase 3). Legacy's own back office is only patched to keep working.
- CMI payments (Legacy's payment step is UI only).
- Cookie banner, rights-request register, sensitive-field warning, status-driven retention (question 6).
- English and Arabic content for Legacy (question 4).
- Building any Dockerfile (no Docker on this machine): the CI could do it if you want a `docker build` step.
