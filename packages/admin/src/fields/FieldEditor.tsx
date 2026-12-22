/*
 * One editor per field type (the 15 of @frescokit/schema). A localized field is written in the
 * edited language's direction; shared values (addresses, numbers, dates) stay left to right.
 */
import { Crosshair, Image as ImageIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import type { Field, ImageValue, LinkValue, VideoValue } from '@frescokit/schema';
import { useI18n } from '@/i18n/i18n';
import { FocusPoint, MediaPicker } from '@/media/MediaPicker';
import { Button } from '@frescokit/ui/button';
import { DatePicker } from '@frescokit/ui/date-picker';
import { Input } from '@frescokit/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@frescokit/ui/select';
import { Switch } from '@frescokit/ui/switch';
import { Textarea } from '@frescokit/ui/textarea';
import { useEdit, useLocalized } from './context';
import { FieldsForm } from './FieldsForm';
import { holdsAddress, LinkInput } from './LinkPicker';
import { ListEditor } from './ListEditor';
import { ReferenceEditor } from './ReferenceEditor';
import { RichText } from './RichText';

export type EditorProps<T = any> = {
  id: string;
  field: Field;
  value: T;
  hint?: T;
  onChange(v: T): void;
};

const text = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const EMPTY = '__none__';

export function FieldEditor(p: EditorProps) {
  const { field } = p;
  if (holdsAddress(field))
    return (
      <LinkInput
        id={p.id}
        value={text(p.value)}
        onChange={p.onChange}
        describedBy={field.help ? `${p.id}-help` : undefined}
      />
    );
  switch (field.type) {
    case 'text':
    case 'textarea':
    case 'richtext':
      return <TextEditor {...p} />;
    case 'number':
      return (
        <Input
          id={p.id}
          type="number"
          dir="ltr"
          className="w-40"
          value={p.value ?? ''}
          onChange={(e) => p.onChange(e.target.value === '' ? null : Number(e.target.value))}
        />
      );
    case 'date':
      // a value that is not an ISO date (older free text) stays editable as text, never wiped
      return !p.value || ISO_DATE.test(text(p.value)) ? (
        <DateEditor id={p.id} value={text(p.value)} onChange={p.onChange} />
      ) : (
        <Input
          id={p.id}
          type="text"
          dir="ltr"
          className="w-48"
          value={text(p.value)}
          onChange={(e) => p.onChange(e.target.value)}
        />
      );
    case 'color':
      return <ColorEditor {...p} />;
    case 'boolean':
      return <BooleanEditor {...p} />;
    case 'select':
      return <SelectEditor {...p} />;
    case 'image':
      return <ImageEditor {...p} />;
    case 'video':
      return <VideoEditor {...p} />;
    case 'link':
      return <LinkEditor {...p} />;
    case 'group':
      return <GroupEditor {...p} />;
    case 'list':
      return <ListEditor {...p} />;
    case 'reference':
      return <ReferenceEditor {...p} />;
  }
}

/** The edited language's direction for a localized field, else let the text decide. */
function useTextDir(field: Field) {
  const { locale } = useEdit();
  const localized = useLocalized(field);
  return localized ? { dir: locale.dir, lang: locale.code } : { dir: 'auto' as const };
}

function TextEditor({ id, field, value, hint, onChange }: EditorProps<string>) {
  const textProps = useTextDir(field);
  const { t } = useI18n();
  const { locale, defaultLocale } = useEdit();
  const localized = useLocalized(field);
  // translating: the default language's text, so the translator sees what to translate
  const hintText = localized && locale.code !== defaultLocale && !value && hint ? stripTags(text(hint)) : '';
  const placeholder = hintText
    ? t('in_default_language', { language: defaultLocale.toUpperCase(), text: hintText })
    : '';
  const describedBy = field.help ? `${id}-help` : undefined;
  if (field.type === 'text')
    return (
      <Input
        id={id}
        {...textProps}
        aria-describedby={describedBy}
        placeholder={placeholder}
        value={text(value)}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  if (field.type === 'richtext')
    return (
      <RichText
        id={id}
        value={text(value)}
        onChange={onChange}
        dir={textProps.dir}
        lang={'lang' in textProps ? textProps.lang : undefined}
        placeholder={placeholder}
        describedBy={describedBy}
      />
    );
  return (
    <Textarea
      id={id}
      {...textProps}
      aria-describedby={describedBy}
      placeholder={placeholder}
      className="min-h-20 field-sizing-content"
      value={text(value)}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

const stripTags = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);

function ColorEditor({ id, value, onChange }: EditorProps<string>) {
  const v = text(value);
  const valid = /^#[0-9a-f]{6}$/i.test(v);
  return (
    <div className="flex items-center gap-2">
      <input
        type="color"
        aria-hidden
        tabIndex={-1}
        className="size-8 shrink-0 cursor-pointer rounded-md border bg-transparent p-0.5"
        value={valid ? v : '#000000'}
        onChange={(e) => onChange(e.target.value)}
      />
      <Input
        id={id}
        dir="ltr"
        className="w-32"
        inputClassName="font-mono"
        value={v}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

function BooleanEditor({ field, value, onChange }: EditorProps<boolean>) {
  const { label } = useI18n();
  // beUI's switch carries its visible label, which is also its name
  return <Switch checked={!!value} onCheckedChange={onChange} label={label(field.label)} className="py-1" />;
}

function SelectEditor({ id, field, value, onChange }: EditorProps<string>) {
  const { t, label } = useI18n();
  if (field.type !== 'select') return null;
  const known = field.options.some((o) => o.value === value);
  return (
    <Select id={id} value={value ? String(value) : EMPTY} onValueChange={(v) => onChange(v === EMPTY ? '' : v)}>
      <SelectTrigger className="w-full sm:w-auto sm:min-w-48">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {field.options.some((o) => o.value === '') ? null : <SelectItem value={EMPTY}>{t('none')}</SelectItem>}
        {field.options.map((o) => (
          <SelectItem key={o.value || EMPTY} value={o.value || EMPTY}>
            {label(o.label)}
          </SelectItem>
        ))}
        {/* a stored value the definition no longer lists is shown, so it is never lost silently */}
        {value && !known ? <SelectItem value={String(value)}>{String(value)}</SelectItem> : null}
      </SelectContent>
    </Select>
  );
}

function ImageEditor({ id, value, onChange }: EditorProps<ImageValue | undefined>) {
  const { t } = useI18n();
  const [focus, setFocus] = useState(false);
  const v = value ?? { src: '' };
  return (
    <div className="flex flex-col gap-3 rounded-lg border p-3">
      <div className="flex flex-col gap-3 sm:flex-row">
        <MediaPicker
          kind="image"
          selected={v.src}
          onPick={(m) => onChange({ ...v, src: m.url, alt: v.alt || m.alt || '' })}
        >
          <button
            type="button"
            aria-label={t('choose_image')}
            className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted hover:ring-2 hover:ring-ring/50"
          >
            {v.src ? (
              <img
                src={v.src}
                alt=""
                className="size-full object-cover"
                style={v.position ? { objectPosition: v.position } : undefined}
              />
            ) : (
              <ImageIcon className="size-6 text-muted-foreground" />
            )}
          </button>
        </MediaPicker>
        <div className="grid min-w-0 flex-1 gap-2">
          <div className="flex gap-2">
            <Input
              id={id}
              dir="ltr"
              aria-label={t('image_address')}
              placeholder={t('image_address')}
              value={v.src}
              onChange={(e) => onChange({ ...v, src: e.target.value })}
            />
            <MediaPicker
              kind="image"
              selected={v.src}
              onPick={(m) => onChange({ ...v, src: m.url, alt: v.alt || m.alt || '' })}
            >
              <Button type="button" variant="outline">
                {t('choose')}
              </Button>
            </MediaPicker>
          </div>
          <Input
            aria-label={t('image_alt')}
            placeholder={t('image_alt')}
            title={t('image_alt_help')}
            dir="auto"
            value={v.alt ?? ''}
            onChange={(e) => onChange({ ...v, alt: e.target.value })}
          />
          {v.src ? (
            <Button
              type="button"
              variant="link"
              size="sm"
              className="justify-self-start px-0"
              onClick={() => setFocus((f) => !f)}
              aria-expanded={focus}
            >
              <Crosshair data-icon="inline-start" />
              {t('focus_point')}
              {v.position ? ` (${v.position})` : ''}
            </Button>
          ) : null}
        </div>
      </div>
      {focus && v.src ? (
        <FocusPoint src={v.src} value={v.position} onChange={(position) => onChange({ ...v, position })} />
      ) : null}
    </div>
  );
}

function VideoEditor({ id, value, onChange }: EditorProps<VideoValue | undefined>) {
  const { t } = useI18n();
  const v = value ?? { src: '' };
  return (
    <div className="grid gap-2 rounded-lg border p-3">
      <div className="flex gap-2">
        <Input
          id={id}
          dir="ltr"
          aria-label={t('video_address')}
          placeholder={t('video_address')}
          value={v.src}
          onChange={(e) => onChange({ ...v, src: e.target.value })}
        />
        <MediaPicker kind="video" selected={v.src} onPick={(m) => onChange({ ...v, src: m.url })}>
          <Button type="button" variant="outline">
            {t('choose')}
          </Button>
        </MediaPicker>
      </div>
      <div className="flex gap-2">
        <Input
          dir="ltr"
          aria-label={t('video_poster')}
          placeholder={t('video_poster')}
          value={v.poster ?? ''}
          onChange={(e) => onChange({ ...v, poster: e.target.value })}
        />
        <MediaPicker kind="image" selected={v.poster} onPick={(m) => onChange({ ...v, poster: m.url })}>
          <Button type="button" variant="outline">
            {t('choose')}
          </Button>
        </MediaPicker>
      </div>
    </div>
  );
}

function LinkEditor({ id, field, value, hint, onChange }: EditorProps<LinkValue | undefined>) {
  const { t } = useI18n();
  const { locale, defaultLocale } = useEdit();
  const localized = useLocalized(field);
  const v = value ?? { label: '', href: '' };
  const hintLabel = localized && locale.code !== defaultLocale && !v.label ? (hint?.label ?? '') : '';
  return (
    <div className="grid gap-2 rounded-lg border p-3">
      <Input
        id={id}
        aria-label={t('link_text')}
        placeholder={
          hintLabel
            ? t('in_default_language', { language: defaultLocale.toUpperCase(), text: hintLabel })
            : t('link_text')
        }
        {...(localized ? { dir: locale.dir, lang: locale.code } : { dir: 'auto' as const })}
        value={v.label ?? ''}
        onChange={(e) => onChange({ ...v, label: e.target.value })}
      />
      <LinkInput
        label={t('link_address')}
        value={v.href ?? ''}
        onChange={(href) => onChange({ ...v, href })}
        // a link without a text takes the name of what it leads to
        onPick={(p) => onChange({ ...v, href: p.href, label: v.label || (hintLabel ? '' : (p.label ?? '')) })}
      />
    </div>
  );
}

function GroupEditor({ field, value, hint, onChange }: EditorProps<Record<string, any> | undefined>) {
  const { label } = useI18n();
  if (field.type !== 'group') return null;
  return (
    <fieldset className="min-w-0 rounded-lg border p-4">
      <legend className="px-1 text-sm font-medium">{label(field.label)}</legend>
      <FieldsForm fields={field.fields} value={value ?? {}} hint={hint} onChange={onChange} />
    </fieldset>
  );
}

/** A date in the interface's language (D102), not the browser's. */
function DateEditor({ id, value, onChange }: { id?: string; value: string; onChange: (v: unknown) => void }) {
  const { t, locale } = useI18n();
  return (
    <DatePicker
      id={id}
      value={value}
      onChange={onChange}
      locale={locale}
      labels={{ previous: t('date_previous'), next: t('date_next'), placeholder: t('date_placeholder') }}
    />
  );
}
