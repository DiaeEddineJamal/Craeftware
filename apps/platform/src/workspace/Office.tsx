/*
 * A chat's Word, PDF, PowerPoint and Excel files as they are (DECISIONS.md D199): the Word document and the PDF are
 * the very files one takes, drawn page by page; the slides and the sheets, what those files are made of.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Loader } from '@craeftware/ui/loader';
import { cn } from '@craeftware/ui/lib/utils';
import { useTheme } from '@craeftware/ui/theme/theme';
import { api, errorKey, PlatformError } from '@/api';
import { useI18n } from '@/i18n/i18n';
import type { Artifact, Look } from './chats';

const at = (cid: string, a: Pick<Artifact, 'id'>) => `/api/chats/${cid}/artifacts/${a.id}`;

export const useLook = (cid: string, a: Pick<Artifact, 'id' | 'kind'>, n: number | undefined, on = true) =>
  useQuery({
    queryKey: ['artifact-look', cid, a.id, n],
    queryFn: () => api<Look>(`${at(cid, a)}/look${n === undefined ? '' : `?n=${n}`}`),
    enabled: on && (a.kind === 'slides' || a.kind === 'sheet'),
    staleTime: Infinity,
    retry: false,
  });

export async function bytesOf(url: string) {
  const r = await fetch(url);
  if (r.ok) return r.arrayBuffer();
  const e = (await r.json().catch(() => null)) as { error?: string } | null;
  throw new PlatformError(r.status, e?.error ?? 'server');
}

/** Draws a Word document in a place of its own, whose styles stay there. */
async function drawWord(place: HTMLElement, bytes: ArrayBuffer) {
  const { renderAsync } = await import('docx-preview');
  const root = place.shadowRoot ?? place.attachShadow({ mode: 'open' });
  const [styles, body] = [document.createElement('div'), document.createElement('div')];
  await renderAsync(bytes, body, styles, {
    inWrapper: true,
    breakPages: true,
    ignoreLastRenderedPageBreak: true,
    renderAltChunks: false,
  });
  const own = document.createElement('style');
  own.textContent =
    '.docx-wrapper{background:none!important;padding:24px 16px!important;gap:20px}.docx-wrapper>section.docx{box-shadow:0 1px 3px rgb(0 0 0/.25)!important;margin:0!important;max-width:none}';
  root.replaceChildren(styles, own, body);
  // a page is wider than most panels: drawn smaller, whole
  const fit = () => {
    const page = body.querySelector<HTMLElement>('section.docx');
    if (page) body.style.zoom = String(Math.min(1.25, (place.clientWidth - 32) / (page.offsetWidth || 794)));
  };
  fit();
  const seen = new ResizeObserver(fit);
  seen.observe(place);
  return () => seen.disconnect();
}

/** Draws a PDF's pages, sharp at the width there is; each when it comes near. */
async function drawPdf(place: HTMLElement, bytes: ArrayBuffer) {
  const [pdf, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url').then((m) => m.default),
  ]);
  pdf.GlobalWorkerOptions.workerSrc = worker;
  const loading = pdf.getDocument({ data: bytes });
  const doc = await loading.promise;
  const near = new IntersectionObserver(
    (all) => {
      for (const e of all) if (e.isIntersecting) void draw(e.target as HTMLElement);
    },
    { root: place, rootMargin: '600px' },
  );
  const drawn = new WeakMap<Element, number>();
  const draw = async (box: HTMLElement) => {
    const width = Math.round(box.clientWidth);
    if (!width || drawn.get(box) === width) return;
    drawn.set(box, width);
    const page = await doc.getPage(Number(box.dataset.page));
    const viewport = page.getViewport({
      scale: (width / page.getViewport({ scale: 1 }).width) * Math.min(3, window.devicePixelRatio || 1),
    });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    canvas.style.cssText = 'display:block;inline-size:100%;block-size:100%';
    await page.render({ canvas, viewport }).promise;
    if (drawn.get(box) === width) box.replaceChildren(canvas);
  };
  const boxes: HTMLElement[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const { width, height } = (await doc.getPage(i)).getViewport({ scale: 1 });
    const box = document.createElement('div');
    box.dataset.page = String(i);
    box.style.cssText = `inline-size:100%;max-inline-size:${Math.round(width * 1.6)}px;aspect-ratio:${width}/${height};margin-inline:auto;background:#fff;box-shadow:0 1px 3px rgb(0 0 0/.25)`;
    boxes.push(box);
  }
  const all = document.createElement('div');
  all.style.cssText = 'display:grid;gap:20px;padding:24px 16px';
  all.append(...boxes);
  place.replaceChildren(all);
  for (const b of boxes) near.observe(b);
  const wide = new ResizeObserver(() => {
    for (const b of boxes) {
      near.unobserve(b);
      near.observe(b);
    }
  });
  wide.observe(place);
  return () => {
    near.disconnect();
    wide.disconnect();
    void loading.destroy();
  };
}

/** Draws a presentation the person attached, one slide under another. */
async function drawSlides(place: HTMLElement, bytes: ArrayBuffer) {
  const { PptxViewer, RECOMMENDED_ZIP_LIMITS } = await import('@aiden0z/pptx-renderer');
  const inside = document.createElement('div');
  inside.style.cssText = 'max-inline-size:1100px;margin-inline:auto;padding:24px 16px';
  const slides = document.createElement('div');
  inside.append(slides);
  place.replaceChildren(inside);
  const viewer = await PptxViewer.open(bytes, slides, {
    scrollContainer: place,
    zipLimits: RECOMMENDED_ZIP_LIMITS,
    // nothing is asked of the network for a file that is only looked at
    externalMedia: 'block',
    pdfjs: false,
    listOptions: { windowed: true, initialSlides: 3 },
  });
  if (!viewer.slideCount) throw new Error('no slide');
  return () => viewer.destroy();
}

const DRAW = { docx: drawWord, pdf: drawPdf, pptx: drawSlides };

/** A file's pages, drawn from its bytes. A passage selected in one that is `quotable` can be asked about (Quote.tsx). */
export function DrawnFile({
  bytes,
  format,
  label,
  quotable,
  failed,
}: {
  bytes: ArrayBuffer | undefined;
  format: keyof typeof DRAW;
  label: string;
  quotable?: string;
  /** In its place when it cannot be drawn. */
  failed: ReactNode;
}) {
  const { t } = useI18n();
  const place = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'drawing' | 'done' | 'failed'>('drawing');
  useEffect(() => {
    if (!bytes || !place.current) return;
    let gone = false;
    let end: (() => void) | undefined;
    // a copy: the reader of PDFs takes what it is given
    DRAW[format](place.current, bytes.slice(0)).then(
      (stop) => {
        if (gone) return stop();
        end = stop;
        setState('done');
      },
      () => !gone && setState('failed'),
    );
    return () => {
      gone = true;
      end?.();
    };
  }, [bytes, format]);
  if (state === 'failed') return failed;
  return (
    <div className="relative flex min-h-0 flex-1 flex-col bg-muted/50">
      {state === 'drawing' ? (
        <div className="absolute inset-0 grid place-items-center" role="status" aria-label={t('art_making')}>
          <Loader />
        </div>
      ) : null}
      <div
        ref={place}
        data-quotable={quotable}
        tabIndex={0}
        role="region"
        aria-label={label}
        // a link of the file opens beside the app, and only one to a site does
        onClickCapture={(e) => {
          const link = e.nativeEvent.composedPath().find((x) => x instanceof Element && x.closest('a'));
          const href = (link as Element | undefined)?.closest('a')?.getAttribute('href');
          if (!href || href.startsWith('#')) return;
          e.preventDefault();
          e.stopPropagation();
          if (/^https?:/i.test(href)) window.open(href, '_blank', 'noopener,noreferrer');
        }}
        className="min-h-0 flex-1 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      />
    </div>
  );
}

function Drawn({ cid, a, n }: { cid: string; a: Artifact; n: number }) {
  const { t } = useI18n();
  const format = a.kind === 'word' ? 'docx' : 'pdf';
  const file = useQuery({
    queryKey: ['artifact-file', cid, a.id, n, format],
    queryFn: () => bytesOf(`${at(cid, a)}/as/${format}?n=${n}`),
    staleTime: Infinity,
    gcTime: 60_000,
    retry: false,
  });
  const failed = (
    <p className="p-6 text-sm text-pretty text-muted-foreground">
      {t(file.error ? errorKey(file.error) : 'error_artifact_broken')}
    </p>
  );
  if (file.error) return failed;
  return <DrawnFile bytes={file.data} format={format} label={a.title} quotable={a.name} failed={failed} />;
}

const letter = (n: number): string =>
  (n < 26 ? '' : letter(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26));
const MAX_ROWS = 1000;
export function Sheets({ sheets, title }: { sheets: NonNullable<Look['sheets']>; title: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(0);
  const [cell, setCell] = useState<[number, number] | null>(null);
  const s = sheets[Math.min(open, sheets.length - 1)]!;
  const left = Math.max(0, s.rows.length - MAX_ROWS) + (s.more ?? 0);
  const chosen = cell && s.rows[cell[0]]?.[cell[1]];
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <p className="flex h-8 shrink-0 items-center gap-3 border-b px-3 text-xs" dir="ltr">
        <span className="w-10 shrink-0 font-mono text-muted-foreground">
          {chosen ? `${letter(cell[1])}${cell[0] + 2}` : ''}
        </span>
        <span className="truncate font-mono">
          {chosen ? (chosen.formula ? `=${chosen.formula}` : chosen.text) : ''}
        </span>
      </p>
      <div
        className="min-h-0 flex-1 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        tabIndex={0}
        role="region"
        aria-label={title}
        dir={s.rtl ? 'rtl' : 'ltr'}
      >
        <table className="border-separate border-spacing-0 text-[13px]">
          <thead className="sticky top-0 z-10">
            <tr aria-hidden className="text-[11px] text-muted-foreground">
              <td className="border-e border-b bg-muted" />
              {s.head.map((_, i) => (
                <td key={i} className="border-e border-b bg-muted px-2 py-0.5 text-center">
                  {letter(i)}
                </td>
              ))}
            </tr>
            <tr>
              <td aria-hidden className="border-e border-b bg-muted px-2 text-center text-[11px] text-muted-foreground">
                1
              </td>
              {s.head.map((h, i) => (
                <th
                  key={i}
                  scope="col"
                  className={cn(
                    'border-e border-b bg-accent px-3 py-1.5 font-medium whitespace-nowrap',
                    s.rows.some((r) => r[i]!.number) ? 'text-end' : 'text-start',
                  )}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {s.rows.slice(0, MAX_ROWS).map((r, y) => (
              <tr key={y}>
                <td
                  aria-hidden
                  className="border-e border-b bg-muted px-2 text-center text-[11px] text-muted-foreground tabular-nums"
                >
                  {y + 2}
                </td>
                {r.map((c, x) => (
                  <td
                    key={x}
                    onClick={() => setCell([y, x])}
                    className={cn(
                      'max-w-md border-e border-b px-3 py-1 tabular-nums',
                      c.number ? 'text-end whitespace-nowrap' : 'text-start',
                      c.bold && 'font-semibold',
                      s.totals && y === s.rows.length - 1 && 'border-t-2 border-t-border-strong',
                      cell?.[0] === y && cell[1] === x && 'outline-2 -outline-offset-2 outline-primary',
                    )}
                  >
                    {c.text}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {left > 0 ? <p className="p-3 text-xs text-muted-foreground">{t('art_rows_more', { n: left })}</p> : null}
      </div>
      {sheets.length > 1 ? (
        <div
          role="group"
          aria-label={t('art_sheets')}
          className="flex shrink-0 gap-1 overflow-x-auto border-t px-2 py-1.5"
        >
          {sheets.map((x, i) => (
            <button
              key={x.name}
              type="button"
              aria-pressed={i === open}
              onClick={() => {
                setOpen(i);
                setCell(null);
              }}
              className={cn(
                'shrink-0 rounded-md px-2.5 py-1 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring',
                i === open ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <bdi>{x.name}</bdi>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function OfficePreview({ cid, a, n }: { cid: string; a: Artifact; n: number }) {
  const { t } = useI18n();
  const look = useLook(cid, a, n);
  const { dark } = useTheme();
  if (a.kind === 'word' || a.kind === 'pdf') return <Drawn key={`${a.id}:${n}`} cid={cid} a={a} n={n} />;
  if (look.error) return <p className="p-6 text-sm text-pretty text-muted-foreground">{t(errorKey(look.error))}</p>;
  if (!look.data)
    return (
      <div className="grid flex-1 place-items-center">
        <Loader />
      </div>
    );
  if (look.data.sheets) return <Sheets key={`${a.id}:${n}`} sheets={look.data.sheets} title={a.title} />;
  return (
    <div className="flex min-h-0 flex-1 bg-muted/50 p-4">
      <iframe
        key={n}
        title={a.title}
        // no script, no origin: slides only
        sandbox=""
        // the ground between the slides, the panel's own
        srcDoc={`${look.data.page}<style>html{background:${dark ? '#262626' : '#ededed'}}::-webkit-scrollbar{width:10px}::-webkit-scrollbar-thumb{background:#8888;border-radius:5px}</style>`}
        className="min-h-0 w-full flex-1 border-0"
      />
    </div>
  );
}
