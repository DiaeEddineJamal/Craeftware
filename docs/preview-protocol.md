# Preview protocol: the back office and a client's site

The back office (`@craeftware/admin`) shows a client's own site, in a frame, to preview edits and to edit
the blocks of an existing page in place (DECISIONS.md D30). The site implements this page; the back
office implements the other side. Legacy's site and back office used the same messages with a `legacy:`
prefix; Craeftware names them `fk:`.

A site that implements nothing still works: the back office falls back to its outline canvas when
`fk:ready` doesn't come (three seconds after the page loaded, twelve at most), says that the preview
isn't there, and "view on the site" links to the published page.

## Addresses

`SITE_URL` (sent to the back office as `siteUrl` in `/api/admin/schema`) is the site's address.

| What                                                                                 | The back office opens                                                                                                                                 | The site does                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What is being edited, saved or not: a site page, a collection item, a settings group | `<page>?fk-draft=<token>&fk-locale=<language>`: the page's route, the item's (`/news/<slug>`), or the home page for settings and items without a page | Passes the token as `draft` to **every** public request it makes (`/api/public/bootstrap`, `/pages/:slug`, `/collections/:name`, `/collections/:name/:slug`): the answer holds the edited content in place of what is online. Shows the page in `fk-locale`.                            |
| A page built with the page builder                                                   | `<previewRoute>?t=<token>&fk-draft=<token>&fk-locale=<language>`                                                                                      | Reads `GET /api/public/custom-pages/preview/:token` and shows it, with `draft` on `/bootstrap` for its links in the menu and footer. `previewRoute` comes from the site definition (`builder.previewRoute`, default `/preview`); its first segment is reserved, so no page can take it. |
| Blocks added to a site page, edited in place                                         | `<route>?fk-edit=1&fk-locale=<language>`                                                                                                              | Inside a frame and with `fk-edit`, turns the page into the live canvas below. Anywhere else, renders nothing extra.                                                                                                                                                                     |

## Tokens

- A token is valid two hours. Every edit gets a new one, so a site or a proxy that keeps answers by address never shows an old draft. Answers to `draft` say `Cache-Control: no-store` and `X-Robots-Tag: noindex`; the site should not cache them either.
- Without a `?locale=` in the request, a draft is answered in the language being edited.
- **Whether a site supports the preview** is not declared: the API notes that a token was asked for. When a page loaded and nobody asked within about five seconds, the back office says "this site does not show drafts yet" instead of showing what is online as if it were the draft.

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

| Message     | Payload                                                                    | Meaning                                                                                                                                                      |
| ----------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `fk:state`  | `sections: CPSection[]`, `sel: { kind: 'block' \| 'section', id } \| null` | The page's added sections as they are being edited, and what is selected. Sent on every change. The site renders them in their zones (`place`).              |
| `fk:scroll` | `y`                                                                        | Preview frames: after an edit the page is loaded again; go back to where the last one was (what it sent with `fk:pv-scroll`). Sent once the page has loaded. |
| `fk:drag`   | `on: boolean`                                                              | A new block is being dragged from the back office's block list: show the drop targets.                                                                       |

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

## Blocks, videos and maps

Craeftware ships no front-end code: a client's site draws the blocks itself. `BLOCKS.md` in
`@craeftware/schema` gives, for each block and for the page header, the data it receives and an accessible
HTML example.

- **Nothing of another company loads before the visitor asks for it** (law 09-08). A YouTube or Vimeo
  video and the `map` block's `embed` send the visitor's IP address to that company. The site first shows
  its own picture, or a plain panel, with a button that names the company; the frame is created on that click.
  This click-to-load is the site's responsibility: the API gives the address and cannot enforce it. The address
  and the link to directions are shown without any consent.
- **Automatic playback** is for files only: muted, with a pause button, and not at all when the visitor
  prefers reduced motion (the still picture is shown).
- An unknown block type is skipped, never an error: a site may be older than the back office.
- In the live canvas, `fk:edit` reaches the items of the new blocks too (`items.2.title`). Only plain texts are
  typed in the page; formatted ones (`faq` answers) are edited in the back office's panel.

## For a client's front end

1. Read `fk-draft` and pass it to every public request as `draft`, uncached (Legacy does it in a
   middleware, as a request header, so every page gets it), and show the language in `fk-locale`.
2. Serve `previewRoute` (Legacy: `/apercu`) for unsaved new pages.
3. Optionally, mount the live canvas when framed with `fk-edit` (Legacy: `components/custom/EditCanvas.tsx`
   in `clients/legacy/front`, loaded only then).
4. Draw the blocks and the header's video from `BLOCKS.md` (`@craeftware/schema`). Until the site draws the ready-made
   blocks, set `builder: { blocks: BASIC_BLOCKS }` in the site definition.
