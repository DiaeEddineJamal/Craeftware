# Hooks and custom routes

A client's own logic lives in its project's `custom/` folder, never in `core/` (BRIEF §2.2, DECISIONS.md D39, D40). Craeftware calls it at fixed points:

- **hooks** around saves (`custom/hooks.ts`);
- **custom routes**, the client's own endpoints under `/api/custom/` (`custom/routes.ts`).

The generated `core/server.ts` loads both and passes them to `createApi(site, { hooks, routes })`.

## Hooks

```ts
// custom/hooks.ts
import { defineHooks, HookError } from '@craeftware/api';

export default defineHooks({
  'submission.afterSave': async ({ type, data, ref }) => {
    if (type === 'test-drive') await notifyDealer(data, ref);
  },
  'entry.beforeSave': ({ collection, data }) => {
    if (collection === 'models' && !data.price)
      throw new HookError({ fr: 'Prix requis.', en: 'Price required.', ar: 'السعر مطلوب.' }, 'price');
    return data;
  },
});
```

### The rules

- **`before…` hooks** run before anything is stored.
  - They may **change** what is saved: return the new data. Returning nothing keeps it as it is. The engine cleans the returned data again against the fields' definitions, so a hook cannot store a shape the site doesn't declare.
  - They may **refuse** the save: `throw new HookError(message, field?)`. The message is a label in the site's languages (`{ fr, en, ar }` or one string); the reader gets it in their language, as `{ "error": "…", "field": "…" }` with status 400. A refusal in the back office is written to the activity log (`hook.refuse`).
  - **Anything else they throw, or a hook that takes longer than 5 s**, also refuses the save, with status 500 and a reference that is in the server log (`[hook <ref>]`). A broken check never lets data through.
- **`after…` hooks** run once the data is stored, after the answer has been sent.
  - A failure or a time-out is logged with a reference; **the save stands**.
  - Use them to tell a team, or send data to another system (a CRM, a ticketing service).
- Every hook gets `site` (the site definition), `log` (the engine's logger) and `user` (the signed-in back-office user, or `null` for a visitor's form).
- **Drafts and Publish.** Saving keeps a draft; the site changes on Publish.
  - `before…Save` hooks run when a draft is saved (`published: false`) and again when it is published (`published: true`), so nothing goes online unchecked. Refuse early what is always wrong; keep for `published: true` what a draft may still lack. They see their own output again: a change they make must give the same result twice.
  - `after…Save` hooks tell of what the site shows. They run on Publish, and when an item is taken off the site or saved while off it (`published: false`). They do **not** run for a draft of something online.
  - `…beforeSave` hooks do not run when something is taken off the site: that is always possible.
  - `…beforePublish` hooks run when something that was off the site goes online, not when a change to something online is published: `entry.beforeSave` with `published: true` sees that one.
- The time limit is `hookTimeoutMs` in `createApi`'s options (default 5000).

### Every hook

| Hook                       | When                                                                            | Arguments (besides `site`, `log`, `user`)                                      | May return |
| -------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ---------- |
| `entry.beforeSave`         | saving a collection entry, and publishing it                                    | `collection`, `id` (`null` when new), `data`, `published` (it goes online now) | the data   |
| `entry.beforePublish`      | an entry that was off the site goes online                                      | `collection`, `id`, `data` (after `beforeSave`)                                | nothing    |
| `entry.afterSave`          | after an entry is created, published, taken off the site, or saved while off it | `collection`, `id`, `data`, `published`, `created`                             | nothing    |
| `entry.afterDelete`        | after an entry is deleted                                                       | `collection`, `id`, `data` (as it was)                                         | nothing    |
| `page.beforeSave`          | saving a site page's fields, and publishing it                                  | `page` (its slug), `data`, `seo`, `published`                                  | the data   |
| `page.afterSave`           | after a site page is published, its added blocks with it                        | `page`, `data`, `seo`                                                          | nothing    |
| `settings.beforeSave`      | saving a settings group, and publishing it                                      | `key`, `data`, `published`                                                     | the data   |
| `settings.afterSave`       | after a settings group is published                                             | `key`, `data`                                                                  | nothing    |
| `submission.beforeSave`    | a visitor sends a form, once the engine's own checks passed                     | `type` (`form` for a page-builder form), `data`, `locale`                      | the data   |
| `submission.afterSave`     | after a visitor's form is stored                                                | `type`, `id`, `ref` (the reference the visitor got), `data`, `locale`          | nothing    |
| `customPage.beforePublish` | a built page that was off the site goes online                                  | `id`, `title`, `route`, `locale`, `doc`                                        | nothing    |
| `customPage.afterDelete`   | after a built page is deleted                                                   | `id`, `title`, `route`, `locale`                                               | nothing    |

Not hooked (on purpose, for now): duplicating an entry or a page (it makes a draft copy), restoring one from the bin (it comes back off the site), discarding a draft, reordering a collection, blocks added to site pages, media, users. Ask for one when two clients need it.

### Visitors' forms

`submission.beforeSave` sees the answer after the engine kept only the form's declared fields, checked required fields and e-mails, and the consent. A refusal comes back to the site as `{ "error", "field" }`: show `error` next to `field`. Personal data rules still apply (law 09-08): an `after…` hook that sends an answer elsewhere must be covered by the form's declared purpose and recipients.

## Custom routes

```ts
// custom/routes.ts
import { defineRoutes, HookError } from '@craeftware/api';

export default defineRoutes((r, { signedIn, need, db }) => {
  r.get('/stock/:model', async (req, res) => {
    res.json(await stockFor(req.params.model)); // public
  });
  r.get('/leads/count', signedIn, need('submissions'), async (_req, res) => {
    const row = await db.one<{ n: number }>('SELECT count(*)::int AS n FROM submissions');
    res.json({ n: row?.n ?? 0 });
  });
});
```

- Mounted under **`/api/custom/`**, after the engine's routes: they can't replace one.
- **`signedIn`** lets only signed-in back-office users through (`req.admin` is their session); **`need(permission)`** checks one of the site's permission keys (`pages`, `submissions`, `collection:news`…). Without them a route is public: check what it returns.
- JSON bodies up to 100 kB are parsed. A thrown `HookError` is sent translated, like a hook's; any other error is a 500 with a logged reference.
- `db` is the engine's database (`q`, `one`). Keep the client's own data in its own tables, created by its own migrations; never change the engine's tables' structure.
