/*
 * A document as a page to print (DECISIONS.md D199): the same text and look as in Word, and the browser of this
 * computer that prints it, which writes every alphabet as it should be.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Parser, Renderer, type Tokens } from 'marked';
import { dataUrl, escapeHtml, isRtl, OfficeError, PAGE_BREAK, plain, type Pictures, readText, stray } from './text.js';

/** Nothing of the network, nor of this computer: a page made by an AI is printed as it is given. */
export const POLICY = (scripts: boolean) =>
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:${scripts ? "; script-src 'unsafe-inline'" : ''}">`;

const cssText = (text: string) => `"${text.replace(/[\\"\n<>]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `)}"`;

export function textPage(source: string, pictures: Pictures): string {
  const { meta, tokens, rtl } = readText(source);
  const renderer = new Renderer();
  const dir = (text: string) => ` dir="${isRtl(text) ? 'rtl' : 'ltr'}"`;
  let headings = 0;
  renderer.heading = function ({ tokens: words, depth, text }: Tokens.Heading) {
    return `<h${Math.min(depth, 4)} id="h${headings++}"${dir(text)}>${this.parser.parseInline(words)}</h${Math.min(depth, 4)}>`;
  };
  renderer.paragraph = function ({ tokens: words, text, raw }: Tokens.Paragraph) {
    if (PAGE_BREAK.test(raw)) return '<div class="break"></div>';
    const alone = words.length === 1 && words[0]!.type === 'image';
    return `<p${dir(text)}${alone ? ' class="picture"' : ''}>${this.parser.parseInline(words)}</p>`;
  };
  const drawList = renderer.list;
  renderer.list = function (t: Tokens.List) {
    return drawList.call(this, t).replace(/^<([ou]l)/, `<$1${dir(t.raw)}`);
  };
  renderer.html = ({ raw }) =>
    PAGE_BREAK.test(raw)
      ? '<div class="break"></div>'
      : /^<br\s*\/?>$/i.test(raw.trim())
        ? '<br>'
        : escapeHtml(stray(raw));
  renderer.image = ({ href, text }: Tokens.Image) => {
    const p = pictures(href);
    return p
      ? `<img src="${dataUrl(p)}" alt="${escapeHtml(text)}">`
      : text
        ? `<em class="quiet">[${escapeHtml(text)}]</em>`
        : '';
  };
  const link = renderer.link;
  renderer.link = function (t: Tokens.Link) {
    return /^(https?:|mailto:)/i.test(t.href) ? link.call(this, t) : this.parser.parseInline(t.tokens);
  };
  const body = new Parser({ renderer }).parse(tokens);
  const heads = tokens.filter((t): t is Tokens.Heading => t.type === 'heading');
  const contents =
    meta.contents && heads.length
      ? `<nav>${heads
          .map((h, i) =>
            h.depth <= 3
              ? `<a href="#h${i}" class="l${h.depth}"${dir(h.text)}>${escapeHtml(plain(h.text).replace(/[*_`]/g, ''))}</a>`
              : '',
          )
          .join('')}</nav><div class="break"></div>`
      : '';
  const by = [meta.author, meta.date].filter(Boolean).join('  ·  ');
  const foot = [meta.footer ? cssText(meta.footer) : '', meta.numbers ? 'counter(page)' : '']
    .filter(Boolean)
    .join(' "  ·  " ');
  return `<!doctype html><html dir="${rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${POLICY(false)}<title>${escapeHtml(meta.title ?? '')}</title><style>
@page{size:${meta.paper} ${meta.landscape ? 'landscape' : 'portrait'};margin:23mm;${meta.header ? `@top-left{content:${cssText(meta.header)};font:9pt "${meta.font}",Arial,sans-serif;color:#767676}` : ''}${foot ? `@bottom-center{content:${foot};font:9pt "${meta.font}",Arial,sans-serif;color:#767676}` : ''}}
*{box-sizing:border-box}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;font:11pt/1.45 "${meta.font}",Carlito,Arial,sans-serif;color:#000;overflow-wrap:break-word}
h1,h2,h3,h4{color:${meta.accent};line-height:1.2;break-after:avoid;text-align:start}
.title{font-size:26pt;margin:0 0 5pt}h1{font-size:17pt;margin:18pt 0 6pt}h2{font-size:13.5pt;margin:14pt 0 4.5pt}
h3{font-size:11.5pt;margin:11pt 0 3.5pt;color:#333}h4{font-size:11pt;margin:9pt 0 3pt;color:#555}
p{margin:0 0 7pt;text-align:start;orphans:3;widows:3}.subtitle{font-size:14pt;color:#666;margin-bottom:6pt}.by{font-size:10pt;color:#767676;margin-bottom:16pt}
ul,ol{margin:0 0 7pt;padding-inline-start:25pt}li{margin-bottom:3pt}li>p{margin:0}
li:has(>input){list-style:none;margin-inline-start:-14pt}
table{border-collapse:collapse;width:100%;font-size:10pt;margin:2pt 0 12pt}th,td{border:.5pt solid #d0d0d0;padding:3.5pt 5.5pt;text-align:start;vertical-align:middle}
th{background:${meta.accent};color:#fff}tbody tr:nth-child(even){background:color-mix(in srgb,${meta.accent} 6%,#fff)}thead{display:table-header-group}tr{break-inside:avoid}
[align=center]{text-align:center}[align=right]{text-align:end}
blockquote{margin:0 0 7pt;padding-inline-start:12pt;border-inline-start:2.25pt solid ${meta.accent};color:#555;font-style:italic}
pre{background:#f5f5f5;padding:7pt 9pt;font:9.5pt/1.35 Consolas,monospace;white-space:pre-wrap;direction:ltr;text-align:left}code{font-family:Consolas,monospace;background:#f2f2f2}pre code{background:none}
img{max-width:100%;max-height:160mm}.picture{text-align:center}a{color:#0563c1}hr{border:0;border-top:.5pt solid #d0d0d0;margin:12pt 0}
.break{break-after:page}.quiet{color:#767676}nav a{display:block;color:#000;text-decoration:none;margin-bottom:4pt}.l2{padding-inline-start:12pt}.l3{padding-inline-start:24pt}
@media screen{body{max-width:46rem;margin-inline:auto;padding:48px 24px;font-size:12pt}img{height:auto;max-height:none}}
</style></head><body>${meta.title ? `<h1 class="title"${dir(meta.title)}>${escapeHtml(meta.title)}</h1>` : ''}${meta.subtitle ? `<p class="subtitle"${dir(meta.subtitle)}>${escapeHtml(meta.subtitle)}</p>` : ''}${by ? `<p class="by"${dir(by)}>${escapeHtml(by)}</p>` : ''}${contents}${body}</body></html>`;
}

/** Edge or Chrome of this computer, which prints without a window. */
export function printer(env: NodeJS.ProcessEnv = process.env): string | null {
  const roots = [env['ProgramFiles(x86)'], env.ProgramFiles, env.LOCALAPPDATA].filter((x): x is string => !!x);
  const found =
    process.platform === 'win32'
      ? ['Microsoft/Edge/Application/msedge.exe', 'Google/Chrome/Application/chrome.exe'].flatMap((p) =>
          roots.map((r) => path.join(r, p)),
        )
      : process.platform === 'darwin'
        ? ['Google Chrome', 'Microsoft Edge', 'Chromium', 'Brave Browser'].map(
            (n) => `/Applications/${n}.app/Contents/MacOS/${n}`,
          )
        : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'].map(
            (n) => `/usr/bin/${n}`,
          );
  return found.find((f) => fs.existsSync(f)) ?? null;
}
export class NoPrinter extends Error {}

const LIMIT = 60_000;
/** The page printed as a PDF, or drawn as a picture of this size. */
export async function print(html: string, picture?: { width: number; height: number }): Promise<Buffer> {
  const program = printer();
  if (!program) throw new NoPrinter();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-print-'));
  try {
    const page = path.join(dir, 'page.html');
    const out = path.join(dir, picture ? 'out.png' : 'out.pdf');
    fs.writeFileSync(page, html);
    const args = [
      ...['--headless', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-extensions'],
      ...['--disable-background-networking', '--disable-sync', '--hide-scrollbars'],
      // a profile of its own: the person's browser, open or not, is not touched
      `--user-data-dir=${path.join(dir, 'profile')}`,
      ...(picture
        ? [
            `--screenshot=${out}`,
            `--window-size=${picture.width},${picture.height}`,
            '--force-device-scale-factor=2',
            '--default-background-color=00000000',
          ]
        : ['--no-pdf-header-footer', '--virtual-time-budget=3000', `--print-to-pdf=${out}`]),
      pathToFileURL(page).href,
    ];
    await new Promise<void>((resolve, reject) => {
      const child = spawn(program, args, { windowsHide: true, stdio: 'ignore' });
      const late = setTimeout(() => child.kill(), LIMIT);
      child.once('error', reject);
      child.once('exit', () => (clearTimeout(late), resolve()));
    });
    if (!fs.existsSync(out)) throw new OfficeError('It could not be printed.');
    return fs.readFileSync(out);
  } finally {
    // the browser may hold its profile a moment longer
    await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
  }
}
