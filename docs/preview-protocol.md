# Preview protocol: the back office and a client's site

The back office (`@frescokit/admin`) shows a client's own site, in a frame, to preview edits and to edit
the blocks of an existing page in place (DECISIONS.md D30). The site implements this page; the back
office implements the other side. Legacy's site and back office used the same messages with a `legacy:`
prefix; FrescoKit names them `fk:`.

A site that implements nothing still works: the back office falls back to its outline canvas, and
"view on the site" links to the published page.

## Addresses

`SITE_URL` (sent to the back office as `siteUrl` in `/api/admin/schema`) is the site's address.

| What                                         | The back office opens      | The site does                                                                                                                                                                                                        |
| -------------------------------------------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unsaved edits of a site page                 | `<route>?fk-draft=<token>` | Reads the page with `GET /api/public/pages/:slug?draft=<token>`, which returns the draft instead of the saved content (valid two hours).                                                                             |
| An unsaved new page (page builder)           | `<previewRoute>?t=<token>` | Reads `GET /api/public/custom-pages/preview/:token` and shows it. `previewRoute` comes from the site definition (`builder.previewRoute`, default `/preview`); its first segment is reserved, so no page can take it. |
| Blocks added to a site page, edited in place | `<route>?fk-edit=1`        | Inside a frame and with `fk-edit`, turns the page into the live canvas below. Anywhere else, renders nothing extra.                                                                                                  |

## Security

- The site listens only to messages whose `origin` is the back office's address (the API's address,
  where `/admin` is served) **and** whose `source` is `window.parent`. It sends only to that origin.
- The back office listens only to messages from the frame's window and the site's origin.
- Every value received is checked (ids match `^[\w-]{1,80}$`, numbers are integers, texts are
  trimmed to 20,000 characters) before it changes anything. The site never writes: only the back
  office saves.
- The back office's CSP allows the site's origin in `frame-src` only (`createApi` option `siteUrl`).

## Messages (live canvas, `?fk-edit=1`)

### Back office → site

| Message    | Payload                                                                    | Meaning                                                                                                                                         |
| ---------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `fk:state` | `sections: CPSection[]`, `sel: { kind: 'block' \| 'section', id } \| null` | The page's added sections as they are being edited, and what is selected. Sent on every change. The site renders them in their zones (`place`). |
| `fk:drag`  | `on: boolean`                                                              | A new block is being dragged from the back office's block list: show the drop targets.                                                          |

### Site → back office

| Message          | Payload                                                                                                                                     | Meaning                                                                                          |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `fk:ready`       | `zones: { id, label }[]`, `slug`                                                                                                            | The canvas is ready. `zones` are the page's spots in order: `top`, `after:<section key>`, `end`. |
| `fk:zones`       | `zones`                                                                                                                                     | The spots changed (a tab of the page was opened).                                                |
| `fk:select`      | `sel: { kind, id } \| null`                                                                                                                 | The user clicked a block or a section (or outside: `null`).                                      |
| `fk:act`         | `act: 'up' \| 'down' \| 'dup' \| 'hide' \| 'del'`, `kind: 'block' \| 'section'`, `id`                                                       | A toolbar button on a block or section.                                                          |
| `fk:add-section` | `zone`, `index`                                                                                                                             | "+ Section" at a position of a zone: the back office asks for a layout.                          |
| `fk:add-block`   | `sid`, `col`, `index`                                                                                                                       | "+ Block" in a column: the back office asks which block.                                         |
| `fk:drop`        | `what: { kind: 'new', type } \| { kind: 'block' \| 'section', id }`, `to: { kind: 'col', sid, col, index } \| { kind: 'gap', zone, index }` | A drag ended on a target.                                                                        |
| `fk:edit`        | `id` (block), `f` (`title`, or `items.2.title` in a list), `value`                                                                          | Text typed directly in the page.                                                                 |
| `fk:key`         | `key`, `mod`, `shift`                                                                                                                       | A shortcut pressed while the frame has the focus (Ctrl+S, Ctrl+Z, Delete…).                      |
| `fk:page-link`   | none                                                                                                                                        | A link of the page was clicked: links are off while editing.                                     |
| `fk:pv-scroll`   | `y`                                                                                                                                         | Preview frames report their scroll, so a reload keeps the position.                              |

## For a client's front end

1. Read `fk-draft` and pass it to the page request as `draft` (Legacy does it in a middleware, as a
   request header, so every page gets it).
2. Serve `previewRoute` (Legacy: `/apercu`) for unsaved new pages.
3. Optionally, mount the live canvas when framed with `fk-edit` (Legacy: `components/custom/EditCanvas.tsx`
   in `clients/legacy/front`, loaded only then).
