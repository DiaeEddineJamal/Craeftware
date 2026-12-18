/*
 * Rich text (Tiptap 3, MIT parts only, D34): Legacy's toolbar (headings, bold, italic, underline,
 * colour, link, lists, quote) plus undo and clear. Written in the edited language's direction.
 * The output stays inside the API's HTML allow-list (security/sanitize.ts): colours are written as
 * hex, links only http(s), mailto, tel and site paths.
 */
import {
  ArrowArcLeft,
  ArrowArcRight,
  Eraser,
  LinkBreak,
  LinkSimple,
  ListBullets,
  ListNumbers,
  Palette,
  Quotes,
  TextB,
  TextHThree,
  TextHTwo,
  TextItalic,
  TextUnderline,
  type Icon,
} from '@phosphor-icons/react';
import { Color, TextStyle } from '@tiptap/extension-text-style';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { useEffect, useState } from 'react';
import { useSchema } from '@/api/schema';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { Button } from '@frescokit/ui/button';
import { Input } from '@frescokit/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@frescokit/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@frescokit/ui/tooltip';
import { cn } from '@frescokit/ui/lib/utils';

/** Browsers write colours as rgb(); the stored HTML uses hex. */
export const hexColors = (html: string) =>
  html.replace(
    /rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*[\d.]+\s*)?\)/gi,
    (_, r, g, b) => '#' + [r, g, b].map((x: string) => Number(x).toString(16).padStart(2, '0')).join(''),
  );

const SAFE_HREF = /^(https?:\/\/|mailto:|tel:|\/(?!\/)|#)/i;

const htmlOf = (ed: Editor) => (ed.isEmpty ? '' : hexColors(ed.getHTML()));

export function RichText({
  id,
  value,
  onChange,
  dir,
  lang,
  placeholder,
  describedBy,
}: {
  id: string;
  value: string;
  onChange(html: string): void;
  dir: 'ltr' | 'rtl' | 'auto';
  lang?: string;
  placeholder?: string;
  describedBy?: string;
}) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        codeBlock: false,
        code: false,
        link: {
          openOnClick: false,
          autolink: true,
          defaultProtocol: 'https',
          isAllowedUri: (url) => SAFE_HREF.test(url),
          HTMLAttributes: { rel: 'noopener noreferrer', target: null },
        },
      }),
      TextStyle,
      Color,
    ],
    textDirection: dir,
    content: value || '',
    editorProps: {
      attributes: {
        id,
        role: 'textbox',
        'aria-multiline': 'true',
        // a <label for> cannot name a div: the field's label names it by id (FieldsForm)
        'aria-labelledby': `${id}-label`,
        ...(lang ? { lang } : {}),
        ...(describedBy ? { 'aria-describedby': describedBy } : {}),
        ...(placeholder ? { 'data-placeholder': placeholder } : {}),
        class: 'fk-prose min-h-24 px-3 py-2 outline-none',
      },
    },
    onUpdate: ({ editor }) => onChange(htmlOf(editor)),
    immediatelyRender: true,
  });

  // a value replaced from outside (history, reset, another language) reaches the editor
  useEffect(() => {
    if (editor && !editor.isFocused && (value || '') !== htmlOf(editor))
      editor.commands.setContent(value || '', { emitUpdate: false });
  }, [editor, value]);

  if (!editor) return null;
  return (
    <div className="rounded-lg border bg-background focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
      <Toolbar editor={editor} />
      <EditorContent editor={editor} />
    </div>
  );
}

function Toolbar({ editor }: { editor: Editor }) {
  const { t } = useI18n();
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      h2: e.isActive('heading', { level: 2 }),
      h3: e.isActive('heading', { level: 3 }),
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      bullets: e.isActive('bulletList'),
      numbers: e.isActive('orderedList'),
      quote: e.isActive('blockquote'),
      link: e.isActive('link'),
      undo: e.can().undo(),
      redo: e.can().redo(),
    }),
  });
  const c = () => editor.chain().focus();
  const b = (icon: Icon, label: MessageKey, active: boolean, run: () => void, disabled = false) => (
    <ToolButton icon={icon} label={t(label)} active={active} onClick={run} disabled={disabled} />
  );
  return (
    <div role="toolbar" aria-label={t('rt_heading')} className="flex flex-wrap items-center gap-0.5 border-b p-1">
      {b(TextHTwo, 'rt_heading', s.h2, () => c().toggleHeading({ level: 2 }).run())}
      {b(TextHThree, 'rt_subheading', s.h3, () => c().toggleHeading({ level: 3 }).run())}
      <Sep />
      {b(TextB, 'rt_bold', s.bold, () => c().toggleBold().run())}
      {b(TextItalic, 'rt_italic', s.italic, () => c().toggleItalic().run())}
      {b(TextUnderline, 'rt_underline', s.underline, () => c().toggleUnderline().run())}
      <ColorButton editor={editor} />
      <LinkButton editor={editor} active={s.link} />
      <Sep />
      {b(ListBullets, 'rt_bullets', s.bullets, () => c().toggleBulletList().run())}
      {b(ListNumbers, 'rt_numbers', s.numbers, () => c().toggleOrderedList().run())}
      {b(Quotes, 'rt_quote', s.quote, () => c().toggleBlockquote().run())}
      <Sep />
      {b(Eraser, 'rt_clear', false, () => c().unsetAllMarks().clearNodes().run())}
      {b(ArrowArcLeft, 'undo', false, () => c().undo().run(), !s.undo)}
      {b(ArrowArcRight, 'redo', false, () => c().redo().run(), !s.redo)}
    </div>
  );
}

const Sep = () => <span aria-hidden className="mx-0.5 h-4 w-px bg-border" />;

function ToolButton({
  icon: I,
  label,
  active,
  onClick,
  disabled,
}: {
  icon: Icon;
  label: string;
  active: boolean;
  onClick(): void;
  disabled?: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          aria-pressed={active}
          disabled={disabled}
          onMouseDown={(e) => e.preventDefault()}
          onClick={onClick}
          className={cn(active && 'bg-accent text-foreground')}
        >
          <I weight={active ? 'bold' : 'regular'} />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function ColorButton({ editor }: { editor: Editor }) {
  const { t } = useI18n();
  const { data: schema } = useSchema();
  const current = useEditorState({
    editor,
    selector: ({ editor: e }) => e.getAttributes('textStyle').color as string | undefined,
  });
  const swatches = Object.entries(schema?.brand.colors ?? {});
  const set = (color: string | null) =>
    color ? editor.chain().focus().setColor(color).run() : editor.chain().focus().unsetColor().run();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t('rt_color')}
          onMouseDown={(e) => e.preventDefault()}
        >
          <span className="relative">
            <Palette />
            <span
              className="absolute inset-x-0 -bottom-0.5 h-0.5 rounded-full"
              style={{ background: current ?? 'currentColor' }}
            />
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-56" align="start" onOpenAutoFocus={(e) => e.preventDefault()}>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => set(null)}
            className="h-7 rounded-md border px-2 text-xs"
            title={t('rt_color_default')}
          >
            {t('rt_color_default')}
          </button>
          {swatches.map(([name, hex]) => (
            <button
              key={name}
              type="button"
              title={name}
              aria-label={`${t('rt_color')}: ${name}`}
              onClick={() => set(hex)}
              className="size-7 rounded-md border"
              style={{ background: hex }}
            />
          ))}
          <input
            type="color"
            aria-label={t('rt_color')}
            className="size-7 cursor-pointer rounded-md border bg-transparent p-0.5"
            value={current && /^#[0-9a-f]{6}$/i.test(current) ? current : '#000000'}
            onChange={(e) => set(e.target.value)}
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}

function LinkButton({ editor, active }: { editor: Editor; active: boolean }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [href, setHref] = useState('');
  const apply = () => {
    const v = href.trim();
    if (!v) editor.chain().focus().extendMarkRange('link').unsetLink().run();
    else if (SAFE_HREF.test(v) || /^[\w.-]+\.[a-z]{2,}/i.test(v))
      editor
        .chain()
        .focus()
        .extendMarkRange('link')
        .setLink({ href: SAFE_HREF.test(v) ? v : `https://${v}` })
        .run();
    setOpen(false);
  };
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setHref((editor.getAttributes('link').href as string) ?? '');
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t('rt_link')}
          aria-pressed={active}
          onMouseDown={(e) => e.preventDefault()}
          className={cn(active && 'bg-accent text-foreground')}
        >
          <LinkSimple weight={active ? 'bold' : 'regular'} />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72" align="start">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            apply();
          }}
        >
          <Input
            dir="ltr"
            autoFocus
            placeholder="https://…"
            value={href}
            onChange={(e) => setHref(e.target.value)}
            aria-label={t('link_address')}
          />
          <Button type="submit" size="sm">
            {t('apply')}
          </Button>
          {active ? (
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={t('rt_link_remove')}
              onClick={() => {
                editor.chain().focus().extendMarkRange('link').unsetLink().run();
                setOpen(false);
              }}
            >
              <LinkBreak />
            </Button>
          ) : null}
        </form>
      </PopoverContent>
    </Popover>
  );
}
