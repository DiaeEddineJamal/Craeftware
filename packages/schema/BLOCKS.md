# The page builder's blocks, for a site's front end

Craeftware ships no front-end code: the site draws the blocks. This page gives, for each ready-made block, the data
it receives and an accessible HTML example. The class names are examples; the look is the site's.

A built page is `GET /api/public/custom-pages/resolve?path=/about`: `{ title, locale, dir, doc }`. `doc` has a `hero`
(the page header), `sections` (each with `columns` of blocks: `{ id, type, data, hidden? }`) and `seo`.

## Which blocks editors are offered

`builder: { library: 'full' }` in the site definition offers them all, with the ready-made pages and the header's video,
alignment, height and veil. Without it, editors have the simple blocks only: heading, text, buttons, image, video, form
and divider. Turn it on when the site draws everything on this page: a block it doesn't draw is published and visitors
see nothing, without an error anywhere. New projects start with it on, so their front end must draw them.

## Rules for every block

- **Skip** a block or a section with `hidden: true`, a block whose `type` the site doesn't know, an item with nothing
  in it, and an image whose `src` is empty. Any field may be missing: an older page doesn't have the newer ones.
- **Text** is plain: escape it, and turn line breaks of `title`, `lead`, `text`, `quote`, `address` and `details` into
  `<br>` or `white-space: pre-line`. Only `faq` answers (and the `text` block's `body`) are HTML, sanitised by the API.
- **Addresses** come checked: http, https, mailto, tel, a path of the site, or `#`. For an address on another site, add `rel="noopener"`.
- **Files** start with `/uploads/` and are on the API's address: put it in front.
- **Images**: `{ src, alt?, position? }`. `position` is the CSS `object-position` of the point to keep visible.
  Always write `alt`, empty when there is none.
- **Titles**: a page has one `h1`. It is the page header's title. When `doc.hero.style` is `none`, the first `hero`
  block's title is the `h1`; block titles are `h2` otherwise, and titles of items `h3`.
- **Direction**: set `lang` and `dir` on `<html>` and use logical CSS (`margin-inline-start`, `text-align: start`).
  `start` and `end` in the data follow the reading direction.
- **Columns** (`columns`: `"2"`, `"3"`…) are for a large screen: one or two on a phone.
- **Buttons**: `[{ label, href }]`. The first is the main one, the others secondary. They are links: `<a>`.

## Video

A video value is `{ src, poster?, alt?, playback?, loop? }`. `videoSource(src)` from `@craeftware/schema` says what it is:

| Result                                  | Draw                                               |
| --------------------------------------- | -------------------------------------------------- |
| `{ kind: 'file', src }`                 | A `<video>`                                        |
| `{ kind: 'youtube' \| 'vimeo', embed }` | A button; the frame only after the visitor's click |
| `null`                                  | Nothing: show the image                            |

The still picture is `poster`, else the image beside it. `alt` says what the video shows.

**A file, `playback: 'auto'`**: muted, with no sound to turn on, and a button to pause it (WCAG 2.2.2). When the visitor
prefers reduced motion, don't start it: the still picture stays. Start it from a script, so that this is always respected.

```html
<div class="hero-media">
  <video
    src="…/uploads/tour.mp4"
    poster="…/uploads/tour.jpg"
    muted
    loop
    playsinline
    preload="metadata"
    aria-label="The workshop, from above"
  ></video>
  <button type="button" class="hero-pause">Pause the video</button>
</div>
<script type="module">
  const video = document.querySelector('.hero-media video');
  const button = document.querySelector('.hero-pause');
  const name = () => (button.textContent = video.paused ? 'Play the video' : 'Pause the video');
  video.addEventListener('play', name);
  video.addEventListener('pause', name);
  button.addEventListener('click', () => (video.paused ? video.play() : video.pause()));
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) video.play().catch(() => {});
  name();
</script>
```

Write `loop` only when `loop` is true. **`playback: 'click'`, or no `playback`**: `<video controls preload="none" poster="…">`, no autoplay.

**YouTube or Vimeo**: always on click, whatever `playback` says. Loading the frame, or even its thumbnail, sends the
visitor's IP address to that company, which needs their agreement (law 09-08). Show the still picture and a button that
says so; create the frame on the click.

```html
<div class="video-consent">
  <img src="…/uploads/tour.jpg" alt="" />
  <button type="button" data-embed="https://www.youtube-nocookie.com/embed/…">Play the video (loads YouTube)</button>
  <p>YouTube will receive your IP address.</p>
</div>
<script type="module">
  for (const b of document.querySelectorAll('[data-embed]'))
    b.addEventListener('click', () => {
      const f = document.createElement('iframe');
      f.src = b.dataset.embed;
      f.title = 'The workshop, from above'; // the video's alt
      f.allow = 'fullscreen; picture-in-picture';
      f.referrerPolicy = 'strict-origin-when-cross-origin';
      b.closest('.video-consent').replaceChildren(f);
      f.focus();
    });
</script>
```

## The page header (`doc.hero`)

`{ style, eyebrow, title, lead, image, crumbs, buttons, video?, align?, height?, overlay? }`. `style` is one of the site's
header styles; `none` shows no header. `video` takes the place of the image, which stays its still picture. `align`
(`start`, `center`), `height` (`sm`, `md`, `full`) and `overlay` (`none`, `light`, `strong`) are there only when an
editor chose them: otherwise the site's own design applies. Drawn like the `hero` block below, with an `h1`.

## Hero and banner

### `hero`

`{ eyebrow, title, lead, buttons, image, video, media, align, height, overlay }`

- `media`: `background` (behind the text), `end` or `start` (beside it). Without an image or a video, only the text.
- `height`: `sm`, `md`, `full` (the screen's height: `min-height: 100svh`, never a fixed height, so long text fits).
- `overlay`: a dark layer between a background and its text: `none`, `light` (about 35 % black), `strong` (about 60 %). With a
  background, the text is white. Only for `media: 'background'`.

```html
<section class="hero hero--background" aria-labelledby="b-x1">
  <img class="hero-media" src="…/uploads/front.jpg" alt="Our shop front in Fez" />
  <div class="hero-text">
    <p class="eyebrow">Since 1998</p>
    <h1 id="b-x1">Zellige made by hand</h1>
    <p>From our workshop to your walls.</p>
    <p class="buttons">
      <a class="button" href="#contact">Ask for a quote</a> <a class="button-secondary" href="/work">See our work</a>
    </p>
  </div>
</section>
```

### `banner`

`{ title, text, buttons, tone, align }`. `tone`: `accent` (the brand's colour), `muted`, `inverse` (dark). Text on each must reach a contrast of 4.5:1.

```html
<section class="banner banner--accent" aria-labelledby="b-x2">
  <h2 id="b-x2">Shall we talk about your project?</h2>
  <p>The first conversation commits you to nothing.</p>
  <p class="buttons"><a class="button" href="#contact">Contact us</a></p>
</section>
```

## Gallery and cards

### `gallery`

`{ items: [{ image, caption }], layout, columns, zoom }`. `layout`: `grid` (same proportions), `masonry` (each its own height),
`carousel` (one row that scrolls). `zoom`: a click enlarges the image, in a `<dialog>` that Escape closes and that gives the focus back.

```html
<ul class="gallery gallery--grid" data-columns="3">
  <li>
    <figure>
      <button type="button" aria-label="Enlarge: Blue tiles, drying">
        <img src="…/uploads/tiles.jpg" alt="Blue tiles, drying" loading="lazy" />
      </button>
      <figcaption>Drying takes two days</figcaption>
    </figure>
  </li>
</ul>
```

A carousel is the same list with `overflow-x: auto; scroll-snap-type: x proximity`, in a `<div role="region" aria-label="…" tabindex="0">`
so the keyboard can scroll it. It never moves by itself.

### `cards`

`{ items: [{ title, text, image, link: { label, href } }], columns }`. No link when `href` is empty; when `label` is empty, the title is the link.

```html
<ul class="cards" data-columns="3">
  <li>
    <img src="…/uploads/floor.jpg" alt="" loading="lazy" />
    <h3>Floors</h3>
    <p>Made to measure, laid by our team.</p>
    <a href="/floors">See the floors</a>
  </li>
</ul>
```

## Questions and testimonials

### `faq`

`{ items: [{ question, answer }], firstOpen }`. `answer` is sanitised HTML. `firstOpen`: write `open` on the first one.

```html
<div class="faq">
  <details open>
    <summary>Do you deliver outside Morocco?</summary>
    <div><p>Yes, within three weeks.</p></div>
  </details>
</div>
```

### `testimonials`

`{ items: [{ quote, name, role, photo }], layout, columns }`. `layout`: `grid` or `carousel`, as for the gallery.

```html
<ul class="testimonials" data-columns="3">
  <li>
    <figure>
      <blockquote><p>On time, and exactly the blue we wanted.</p></blockquote>
      <figcaption>
        <img src="…/uploads/salma.jpg" alt="" />
        <span>Salma B.</span> <span>Architect, Rabat</span>
      </figcaption>
    </figure>
  </li>
</ul>
```

## Figures, logos and map

### `figures`

`{ items: [{ value, label, note }], columns }`. `value` is a text (`1,200`, `98%`): show it as it is. If it counts up, only without reduced motion.

```html
<dl class="figures" data-columns="4">
  <div>
    <dt>projects delivered</dt>
    <dd>1,200</dd>
    <dd class="note">since 1998</dd>
  </div>
</dl>
```

Use `flex-direction: column-reverse` or `order` to show the number above what it counts.

### `logos`

`{ items: [{ image, name, href }], grey }`. The image's `alt` is `image.alt`, else `name`. Without an image, show the name. `grey`: `filter: grayscale(1)`.

```html
<ul class="logos logos--grey">
  <li>
    <a href="https://partner.example" rel="noopener"
      ><img src="…/uploads/partner.svg" alt="Partner" loading="lazy"
    /></a>
  </li>
</ul>
```

### `map`

`{ title, address, details, directions, embed, image }`

- Always shown: the address, the details, and the link to `directions` when there is one. They load nothing.
- `embed` is another company's page. **It must not load before the visitor asks for it** (law 09-08): it sends them the visitor's
  IP address. This is the site's responsibility. Show `image`, or a plain panel, with a button that names the company (the host
  of the address), and create the frame on the click, as for a video.
- Accept only an `https:` address for the frame, and give it `sandbox="allow-scripts allow-same-origin allow-popups"`.
  The site's own CSP must allow that host in `frame-src`.

```html
<section class="map" aria-labelledby="b-x9">
  <h2 id="b-x9">Our workshop</h2>
  <address>12 rue des Potiers<br />30000 Fez</address>
  <p>Monday to Friday, 9:00 to 18:00</p>
  <p><a href="https://www.openstreetmap.org/…" rel="noopener">Directions</a></p>
  <div class="map-consent">
    <img src="…/uploads/workshop.jpg" alt="The workshop's blue door" />
    <button type="button" data-embed="https://www.openstreetmap.org/export/embed.html?…">
      Show the map (loads openstreetmap.org)
    </button>
    <p>openstreetmap.org will receive your IP address.</p>
  </div>
</section>
```

## The simple blocks

| Block     | Data                                                                                                        |
| --------- | ----------------------------------------------------------------------------------------------------------- |
| `heading` | `{ eyebrow, level, title, subtitle, align }`, `level`: `h2`, `h3`, `h4`                                     |
| `text`    | `{ body, size? }`, `body` is HTML sanitised by the API                                                      |
| `buttons` | `{ items: [{ label, href }], align }`                                                                       |
| `image`   | `{ image, caption, href }`                                                                                  |
| `video`   | `{ video, caption }`: see Video above                                                                       |
| `form`    | `{ title, intro, fields, consent, consentText, consentLink, submitLabel, successTitle, successText, name }` |
| `divider` | `{ style }`: `line` or `space`                                                                              |
