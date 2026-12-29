'use client';
/*
 * Craeftware's own (D133): the Markdown an AI answers with, drawn inside beUI's Streaming Response
 * (agents/streaming-response.tsx, `contentStyles={false}`), which takes rendered children and brings no
 * renderer. Written for Forge's replies, not copied: paragraphs, headings, quotes, lists, **tables** (the
 * AIs often answer with one; D116), fenced code in beUI's Code Block (D122), inline code (a file or folder
 * reads apart from other code), bold, italics, links (http, mailto and in-page only), bare addresses and
 * @Claude / @Codex in their colours. While the reply streams, an unclosed marker counts as closed (no raw
 * asterisks flash, then reflow), an unclosed fence is code to the end, and a dot follows the last word.
 * Logical sides only (`ps`, `border-s`, `text-start`/`text-end`); each block takes the direction of its own
 * words (`dir="auto"`), so an English reply reads left to right in the Arabic interface, and the reverse.
 */

import { createContext, Fragment, useContext, type ReactNode } from 'react';
import type { AgentCodeLanguage } from '@craeftware/ui/agents/agent-code';
import { CodeBlock } from '@craeftware/ui/agents/code-block';
import { cn } from '@craeftware/ui/lib/utils';

export interface ReplyMarkdownLabels {
  /** The header word of a fence without a language. */
  code: string;
  /** Code Block's state while it is written, and once it is. */
  writing: string;
  ready: string;
  copy: string;
  copied: string;
}

export interface ReplyMarkdownProps {
  /** The reply as the AI wrote it so far. */
  text: string;
  /** The reply is still arriving: a dot after the last word, open markers read as closed. Default: false */
  streaming?: boolean;
  labels: ReplyMarkdownLabels;
  className?: string;
}

type Align = 'start' | 'center' | 'end';
type Block =
  | { kind: 'p'; text: string }
  | { kind: 'h'; level: 1 | 2 | 3; text: string }
  | { kind: 'quote'; text: string }
  | { kind: 'list'; ordered: boolean; start: number; items: string[] }
  | { kind: 'code'; lang: string; text: string; open: boolean }
  | { kind: 'table'; head: string[]; align: Align[]; rows: string[][] }
  | { kind: 'rule' };

const FENCE_OPEN = /^\s*(```+|~~~+)\s*([\w+#.-]*)/;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const QUOTE = /^\s*>\s?(.*)$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
const NUMBERED = /^\s*(\d+)[.)]\s+(.*)$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const ROW = /^\s*\|.*\|\s*$/;
const DIVIDER = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

const splitRow = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());

const alignOf = (cell: string): Align => {
  const left = cell.startsWith(':');
  const right = cell.endsWith(':');
  return left && right ? 'center' : right ? 'end' : 'start';
};

/** Starts something other than a paragraph line. */
const opensBlock = (line: string) =>
  FENCE_OPEN.test(line) ||
  HEADING.test(line) ||
  QUOTE.test(line) ||
  BULLET.test(line) ||
  NUMBERED.test(line) ||
  ROW.test(line) ||
  RULE.test(line);

/** The reply's blocks, line by line. Exported for tests. */
export function parseReply(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i += 1;
      continue;
    }
    const fence = FENCE_OPEN.exec(line);
    if (fence) {
      const marker = fence[1]!;
      const body: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i]!.trim().startsWith(marker)) body.push(lines[i++]!);
      const open = i >= lines.length;
      i += 1;
      blocks.push({ kind: 'code', lang: fence[2] ?? '', text: body.join('\n'), open });
      continue;
    }
    if (ROW.test(line) && i + 1 < lines.length && DIVIDER.test(lines[i + 1]!)) {
      const head = splitRow(line);
      const align = splitRow(lines[i + 1]!).map(alignOf);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && ROW.test(lines[i]!)) rows.push(splitRow(lines[i++]!));
      blocks.push({ kind: 'table', head, align, rows });
      continue;
    }
    if (RULE.test(line)) {
      blocks.push({ kind: 'rule' });
      i += 1;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({ kind: 'h', level: Math.min(heading[1]!.length, 3) as 1 | 2 | 3, text: heading[2]! });
      i += 1;
      continue;
    }
    if (QUOTE.test(line)) {
      const body: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i]!)) body.push(QUOTE.exec(lines[i++]!)![1]!);
      blocks.push({ kind: 'quote', text: body.join('\n') });
      continue;
    }
    const ordered = NUMBERED.test(line);
    if (ordered || BULLET.test(line)) {
      const pattern = ordered ? NUMBERED : BULLET;
      const start = ordered ? Number(NUMBERED.exec(line)![1]) : 1;
      const items: string[] = [];
      while (i < lines.length) {
        const current = lines[i]!;
        const item = pattern.exec(current);
        if (item) {
          items.push(item[item.length - 1]!);
          i += 1;
        } else if (items.length && /^\s{2,}\S/.test(current) && !opensBlock(current)) {
          // an indented line carries on the item above
          items[items.length - 1] += `\n${current.trim()}`;
          i += 1;
        } else break;
      }
      blocks.push({ kind: 'list', ordered, start, items });
      continue;
    }
    const body = [line];
    i += 1;
    while (i < lines.length && lines[i]!.trim() && !opensBlock(lines[i]!)) body.push(lines[i++]!);
    blocks.push({ kind: 'p', text: body.join('\n') });
  }
  return blocks;
}

/** A fence's word as Code Block's language; anything it does not highlight stays plain. */
export function codeLanguage(lang: string): AgentCodeLanguage {
  const l = lang.trim().toLowerCase();
  if (l === 'tsx' || l === 'jsx') return 'tsx';
  if (['ts', 'typescript', 'js', 'javascript', 'mjs', 'cjs'].includes(l)) return 'typescript';
  if (l === 'json' || l === 'jsonc') return 'json';
  if (['bash', 'sh', 'shell', 'zsh', 'console'].includes(l)) return 'bash';
  if (l === 'diff' || l === 'patch') return 'diff';
  if (['html', 'css', 'scss', 'java', 'php'].includes(l)) return l as AgentCodeLanguage;
  if (l === 'python' || l === 'py') return 'python';
  return 'text';
}

const SAFE_LINK = /^(https?:|mailto:|#|\/(?!\/))/i;
const BARE_URL = /^https?:\/\/[^\s<>"]*[^\s<>".,;:!?)]/;
const MENTION = /^@(claude|codex)\b/i;
/** A code span that names a file or a folder. */
/** With its line when it names one: `src/a.ts:12`. */
const LINE = /:\d+(?:[-:–]\d+)*$/;
const PATH_LIKE =
  /^(\.{0,2}\/)?[\w@.-]+(\/[\w@.[\]-]+)+\/?$|^[\w.-]+\.(tsx?|jsx?|mjs|cjs|json|md|css|html|png|jpe?g|svg|toml|ya?ml|env|py|rs|go|java|sql)$/;
const LINK_CLASS =
  'font-medium text-[#2f6fde] underline decoration-[#2f6fde]/40 underline-offset-4 hover:decoration-[#2f6fde] dark:text-[#7aa7f0] dark:decoration-[#7aa7f0]/40';
const MENTION_COLOUR = { claude: '#c96442', codex: '#2f6fde' } as const;

/** One written as plain words, "index.html:9": an ending of a file, and not a name such as Node.js. */
const BARE_FILE =
  /^(?![A-Z]\w*\.js(?![\w:]))(?:@?[\w.-]+\/)*[\w.-]*\w\.(?:tsx?|jsx?|mts|mjs|cjs|json|md|css|scss|html|vue|svelte|astro|php|svg|toml|ya?ml|py|rs|go|java|sql|sh|ps1)(?::\d+(?:[-:–]\d+)*)?(?![\w/-]|\.\w)/;
/**
 * How a file's name in a reply is drawn (Craeftware): the app that knows the files makes it open one. Without it, a
 * name is only words.
 */
export const ReplyFiles = createContext<((name: string, drawn: ReactNode) => ReactNode) | null>(null);

/**
 * A web page's title, for one the AI really opened or found ('' when it has none); null for any other address
 * (Craeftware D207). Without it, a link is only a link.
 */
export const ReplySources = createContext<((url: string) => string | null) | null>(null);
/** Whether what comes next stands after a sentence that ended, or after another source of it. */
const AFTER_SENTENCE = /[.!?…؟。]["'»”’)*_]*\s*\(?(?:\[[^\]]*\]\([^)]*\)[\s,;]*)*$/;

/** "e.g.", "9 a.m.": a full stop that ends no sentence. */
const ABBREVIATION = /(?:^|[\s(])(?:\p{L}\.){2,}\s*\(?$/u;
/** What follows a source: nothing, a new line, another link, or a new sentence. Else the link is a word of its sentence. */
const BEFORE_SENTENCE = /^[\s)\].,;]*(?:$|\[|\n|\p{Lu}|\p{N})/u;
const isSource = (before: string, after: string) =>
  AFTER_SENTENCE.test(before) &&
  !ABBREVIATION.test(before) &&
  (/^[)\].,; \t]*\n/.test(after) || BEFORE_SENTENCE.test(after));

/** A link of a reply; a small mark with the page's title when it is the source of the sentence before it. */
function LinkInReply({
  href,
  source,
  words,
  children,
}: {
  href: string;
  source: boolean;
  words: string;
  children: ReactNode;
}) {
  const title = useContext(ReplySources)?.(href) ?? null;
  if (title === null || !source)
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>
        {children}
      </a>
    );
  let host = href;
  try {
    host = new URL(href).hostname.replace(/^www\./, '');
  } catch {
    // shown as it is
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={host}
      className="mx-0.5 inline-block max-w-48 truncate rounded-full bg-muted px-2 align-[-0.3em] text-xs leading-5 text-muted-foreground no-underline outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      <bdi>{title || words || host}</bdi>
    </a>
  );
}

function FileInReply({ name, plain = false, children }: { name: string; plain?: boolean; children: ReactNode }) {
  const draw = useContext(ReplyFiles);
  if (!draw) return <>{children}</>;
  // among plain words, a mark says it opens
  const drawn = plain ? (
    <span className="underline decoration-foreground/35 decoration-dotted underline-offset-4">{children}</span>
  ) : (
    children
  );
  return <>{draw(name, drawn)}</>;
}

/** The file a link of a reply leads to, as the AIs write them: `src/a.ts:12`, `C:\\site\\a.ts`. */
const fileOfLink = (href: string) => {
  if (/^(#|\?|[a-z][a-z\d+.-]+:)/i.test(href)) return null;
  let name = href.replace(/^<|>$/g, '').replace(/#L(\d+)(?:-L?\d+)?$/, ':$1');
  try {
    name = decodeURIComponent(name);
  } catch {
    // written with a % of its own
  }
  return /\.[\w-]+$|\//.test(name.replace(LINE, '')) && !name.endsWith('/') ? name : null;
};

/** Where `marker` closes from `from`; while streaming an unclosed one closes at the end. */
function closing(src: string, marker: string, from: number, streaming: boolean) {
  const at = src.indexOf(marker, from);
  if (at >= 0) return at;
  return streaming ? src.length : -1;
}

/** Inline Markdown as React nodes. */
function inline(src: string, streaming: boolean, key = 'i'): ReactNode[] {
  const out: ReactNode[] = [];
  let text = '';
  let n = 0;
  const push = (node: ReactNode) => {
    if (text) out.push(text);
    text = '';
    out.push(<Fragment key={`${key}-${n++}`}>{node}</Fragment>);
  };
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    const rest = src.slice(i);
    if (c === '\n') {
      push(<br />);
      i += 1;
      continue;
    }
    if (c === '`') {
      const end = closing(src, '`', i + 1, streaming);
      if (end > i) {
        const code = src.slice(i + 1, end);
        // an address written as code is still one to open
        const address = src[end] === '`' && BARE_URL.exec(code)?.[0] === code;
        const file = PATH_LIKE.test(code.trim().replace(LINE, ''));
        const drawn = (
          <code
            className={cn(
              'rounded-md px-1.5 py-0.5 font-mono text-[0.85em]',
              file ? 'bg-primary/10 text-primary-ink dark:text-primary' : 'bg-muted',
            )}
          >
            {code}
          </code>
        );
        push(
          address ? (
            <a href={code} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>
              {drawn}
            </a>
          ) : file && src[end] === '`' && !code.trim().endsWith('/') ? (
            <FileInReply name={code.trim()}>{drawn}</FileInReply>
          ) : (
            drawn
          ),
        );
        i = end + 1;
        continue;
      }
    }
    if (rest.startsWith('**') && src[i + 2] && !/\s/.test(src[i + 2]!)) {
      const end = closing(src, '**', i + 2, streaming);
      if (end > i) {
        push(<strong className="font-semibold">{inline(src.slice(i + 2, end), streaming, `${key}-${n}`)}</strong>);
        i = end + 2;
        continue;
      }
    }
    if ((c === '*' || (c === '_' && !/\w/.test(src[i - 1] ?? ''))) && src[i + 1] && !/[\s*]/.test(src[i + 1]!)) {
      const end = closing(src, c, i + 1, streaming);
      if (end > i) {
        push(<em>{inline(src.slice(i + 1, end), streaming, `${key}-${n}`)}</em>);
        i = end + 1;
        continue;
      }
    }
    if (c === '[') {
      const label = src.indexOf('](', i + 1);
      const close = label >= 0 ? src.indexOf(')', label + 2) : -1;
      if (label > i && close > label) {
        const href = src.slice(label + 2, close).trim();
        const linked = fileOfLink(href);
        // the name inside is the link's: not a second one in it
        const children = inline(
          linked ? src.slice(i + 1, label).replace(/`/g, '') : src.slice(i + 1, label),
          streaming,
          `${key}-${n}`,
        );
        push(
          SAFE_LINK.test(href) ? (
            <LinkInReply
              href={href}
              source={isSource(src.slice(Math.max(0, i - 600), i), src.slice(close + 1, close + 40))}
              words={src.slice(i + 1, label).replace(/[`*_]/g, '')}
            >
              {children}
            </LinkInReply>
          ) : linked ? (
            <FileInReply name={linked}>
              <span className={LINK_CLASS}>{children}</span>
            </FileInReply>
          ) : (
            <span>{children}</span>
          ),
        );
        i = close + 1;
        continue;
      }
    }
    const bare = /[\w.@]/.test(c) && !/[\w./@:\\-]/.test(src[i - 1] ?? '') ? BARE_FILE.exec(rest)?.[0] : undefined;
    if (bare) {
      push(
        <FileInReply name={bare} plain>
          {bare}
        </FileInReply>,
      );
      i += bare.length;
      continue;
    }
    if ((c === 'h' && !/\w/.test(src[i - 1] ?? '')) || c === '@') {
      const url = c === 'h' ? BARE_URL.exec(rest)?.[0] : undefined;
      if (url) {
        push(
          <a href={url} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>
            {url}
          </a>,
        );
        i += url.length;
        continue;
      }
      const mention = c === '@' && !/\w/.test(src[i - 1] ?? '') ? MENTION.exec(rest) : null;
      if (mention) {
        const who = mention[1]!.toLowerCase() as keyof typeof MENTION_COLOUR;
        push(
          <span className="font-medium" style={{ color: MENTION_COLOUR[who] }}>
            {mention[0]}
          </span>,
        );
        i += mention[0].length;
        continue;
      }
    }
    text += c;
    i += 1;
  }
  if (text) out.push(text);
  return out;
}

/** The dot after the last word while the reply arrives. */
function Caret() {
  return (
    <span
      aria-hidden="true"
      data-slot="reply-caret"
      className="ms-1 inline-block size-[0.4em] rounded-full bg-current align-[0.05em] opacity-60 motion-safe:animate-pulse"
    />
  );
}

const ALIGN_CLASS: Record<Align, string> = {
  start: 'text-start',
  center: 'text-center',
  end: 'text-end tabular-nums',
};

function renderBlock(block: Block, key: number, streaming: boolean, caret: boolean, labels: ReplyMarkdownLabels) {
  const words = (src: string, tail = caret) => (
    <>
      {inline(src, streaming, `b${key}`)}
      {tail ? <Caret /> : null}
    </>
  );
  switch (block.kind) {
    case 'code':
      return (
        <CodeBlock
          code={block.text}
          language={codeLanguage(block.lang)}
          languageLabel={block.lang || labels.code}
          status={streaming && block.open ? 'streaming' : 'complete'}
          showLineNumbers={block.text.includes('\n')}
          maxHeight={384}
          labels={{ writing: labels.writing, ready: labels.ready, copy: labels.copy, copied: labels.copied }}
        />
      );
    case 'table':
      return (
        <div data-slot="reply-table" className="min-w-0 overflow-x-auto rounded-xl border">
          <table dir="auto" className="w-full border-collapse text-sm">
            <thead className="bg-muted/50">
              <tr>
                {block.head.map((cell, c) => (
                  <th
                    key={c}
                    scope="col"
                    className={cn(
                      'border-b px-3 py-2 font-medium whitespace-nowrap',
                      ALIGN_CLASS[block.align[c] ?? 'start'],
                    )}
                  >
                    {inline(cell, streaming, `h${key}-${c}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r} className="border-b last:border-b-0">
                  {block.head.map((_, c) => (
                    <td key={c} className={cn('px-3 py-1.5 align-top', ALIGN_CLASS[block.align[c] ?? 'start'])}>
                      {inline(row[c] ?? '', streaming, `c${key}-${r}-${c}`)}
                      {caret && r === block.rows.length - 1 && c === block.head.length - 1 ? <Caret /> : null}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'h': {
      const Tag = (['h3', 'h4', 'h5'] as const)[block.level - 1];
      return (
        <Tag
          dir="auto"
          className={cn(
            'font-semibold tracking-tight text-foreground',
            block.level === 1 ? 'text-lg' : block.level === 2 ? 'text-base' : 'text-sm',
          )}
        >
          {words(block.text)}
        </Tag>
      );
    }
    case 'quote':
      return (
        <blockquote dir="auto" className="border-s-2 ps-4 text-muted-foreground">
          {words(block.text)}
        </blockquote>
      );
    case 'list': {
      const List = block.ordered ? 'ol' : 'ul';
      return (
        <List
          dir="auto"
          start={block.ordered && block.start !== 1 ? block.start : undefined}
          className={cn(
            'flex flex-col gap-1 ps-5 marker:text-muted-foreground',
            block.ordered ? 'list-decimal marker:tabular-nums' : 'list-disc',
          )}
        >
          {block.items.map((item, n) => (
            <li key={n} className="ps-1">
              {words(item, caret && n === block.items.length - 1)}
            </li>
          ))}
        </List>
      );
    }
    case 'rule':
      return <hr className="border-border" />;
    default:
      return <p dir="auto">{words(block.text)}</p>;
  }
}

export function ReplyMarkdown({ text, streaming = false, labels, className }: ReplyMarkdownProps) {
  const blocks = parseReply(text);
  const last = blocks.length - 1;
  return (
    <div
      data-slot="reply-markdown"
      // nothing inside may widen the column: wide code and tables scroll in their own box (D116)
      className={cn('flex min-w-0 flex-col gap-3 break-words [&>*]:min-w-0', className)}
    >
      {blocks.map((block, n) => (
        <Fragment key={n}>{renderBlock(block, n, streaming, streaming && n === last, labels)}</Fragment>
      ))}
      {streaming && !blocks.length ? (
        <p>
          <Caret />
        </p>
      ) : null}
    </div>
  );
}
