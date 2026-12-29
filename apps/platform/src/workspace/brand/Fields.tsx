/* The Brand tab's fields: one frame for all (name, way back to the original, hint, problem), and each control. */
import { ArrowCounterClockwise, CaretDown } from '@phosphor-icons/react';
import { useId, useState, type ReactNode } from 'react';
import {
  accentsFor,
  BRAND_FONTS,
  BRAND_TEXT_MAX,
  brandFont,
  DEFAULT_RADIUS,
  type BrandTheme,
  type UiText,
} from '@craeftware/schema';
import { Button } from '@craeftware/ui/button';
import { Input } from '@craeftware/ui/input';
import { Label } from '@craeftware/ui/label';
import { cn } from '@craeftware/ui/lib/utils';
import { RadioGroup, RadioGroupItem } from '@craeftware/ui/motion/radio';
import { Segmented } from '@craeftware/ui/segmented';
import { Textarea } from '@craeftware/ui/textarea';
import { useI18n } from '@/i18n/i18n';
import { UI_LOCALES } from '@/i18n/messages';
import { AssetField } from './AssetField';
import { fieldId, useBrand, useField, useFieldName } from './context';
import { changedFromProject, effective, type Field } from './model';

/** What a control is given: its id, and what describes it. */
export type ControlProps = { id: string; 'aria-describedby'?: string; 'aria-invalid'?: true };

/** Where the value comes from, or the way back to the project's: the only place that says it. */
export function Origin({ path }: { path: Field }) {
  const { t } = useI18n();
  const { reset, lang, identity } = useBrand();
  const nameOf = useFieldName();
  const { changed, fromProject, original, value } = useField(path);
  if (!identity.known) return null;
  if (!changed) {
    // "by default" only where there is something to see: an empty field already says it is empty
    const text = fromProject
      ? t('brand_from_project')
      : value === undefined && HAS_DEFAULT.has(path)
        ? t('brand_default')
        : '';
    return text ? <span className="text-xs text-foreground-subtle">{text}</span> : null;
  }
  const was =
    path === 'menu'
      ? ''
      : typeof original === 'object' && original
        ? ((original as UiText)[lang] ?? t('brand_none'))
        : original === undefined
          ? HAS_DEFAULT.has(path)
            ? t('brand_default')
            : t('brand_none')
          : String(original).replace(/^\/assets\//, '');
  const name = was
    ? t('brand_original_of', { field: nameOf(path), value: was })
    : `${nameOf(path)} · ${t('brand_original')}`;
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      className="-my-1 -me-2 text-muted-foreground"
      aria-label={name}
      title={name}
      onClick={() => {
        reset(path);
        // the button goes away: the field it put back takes the focus
        document.getElementById(fieldId(path))?.focus();
      }}
    >
      <ArrowCounterClockwise className="size-3 rtl:-scale-x-100" />
      {t('brand_original')}
    </Button>
  );
}
const HAS_DEFAULT = new Set<Field>(['font', 'radius', 'theme']);

/** The mark of a field that is not saved yet. */
export function Unsaved({ path }: { path: Field }) {
  const { t } = useI18n();
  return useField(path).unsaved ? (
    <>
      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-primary" />
      <span className="sr-only">({t('brand_not_saved')})</span>
    </>
  ) : null;
}

export function Problems({ path, id }: { path: Field; id: string }) {
  const { locale } = useI18n();
  const { problems } = useField(path);
  if (!problems.length) return null;
  return (
    <div id={id} className="grid gap-0.5 text-xs text-destructive">
      {problems.map((p) => {
        // a text's problem names its language: another one may be shown
        const lang = UI_LOCALES.find((l) => p.path === `${path}.${l.code}`);
        return (
          <p key={`${p.path}${p.code}`}>
            {lang ? `${lang.label} · ` : ''}
            {p.message[locale]}
          </p>
        );
      })}
    </div>
  );
}

export function BrandField({
  path,
  label,
  hint,
  group,
  children,
}: {
  path: Field;
  label: string;
  hint?: ReactNode;
  /** Several controls under one name (radios): the name is a group's, not one control's. */
  group?: boolean;
  children(p: ControlProps): ReactNode;
}) {
  const id = fieldId(path);
  const { problems } = useField(path);
  const described = [hint ? `${id}-hint` : '', problems.length ? `${id}-problem` : ''].filter(Boolean).join(' ');
  return (
    <div
      className="grid min-w-0 gap-1.5"
      {...(group ? { role: 'group', 'aria-labelledby': `${id}-label` } : {})}
      data-field={path}
    >
      <div className="flex min-h-5 items-center gap-1.5">
        {group ? (
          <span id={`${id}-label`} className="text-sm font-medium">
            {label}
          </span>
        ) : (
          <Label htmlFor={id}>{label}</Label>
        )}
        <Unsaved path={path} />
        <span className="ms-auto">
          <Origin path={path} />
        </span>
      </div>
      {children({
        id,
        ...(described ? { 'aria-describedby': described } : {}),
        ...(problems.length ? { 'aria-invalid': true as const } : {}),
      })}
      <Problems path={path} id={`${id}-problem`} />
      {hint ? (
        <div id={`${id}-hint`} className="text-xs text-pretty text-muted-foreground">
          {hint}
        </div>
      ) : null}
    </div>
  );
}

/** A part of the form that opens and closes; several can be open. */
export function Section({
  title,
  open,
  onToggle,
  fields,
  children,
}: {
  title: string;
  open: boolean;
  onToggle(): void;
  fields: readonly Field[];
  children: ReactNode;
}) {
  const { t } = useI18n();
  const { draft, identity } = useBrand();
  const id = useId();
  const n = identity.known ? fields.filter((f) => changedFromProject(draft, identity, f)).length : 0;
  return (
    <section className="border-t">
      <h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={onToggle}
          className="flex h-11 w-full items-center gap-2 px-4 text-start text-sm font-medium outline-none transition-colors duration-100 hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset md:px-6"
        >
          <CaretDown
            aria-hidden
            className={cn('size-3.5 shrink-0 text-muted-foreground', !open && '-rotate-90 rtl:rotate-90')}
          />
          {title}
          {n ? (
            <span className="ms-auto text-xs font-normal text-foreground-subtle">{t('brand_n_changed', { n })}</span>
          ) : null}
        </button>
      </h2>
      <div id={id} hidden={!open} className="px-4 pt-2 pb-6 md:px-6">
        {open ? <div className="grid gap-5">{children}</div> : null}
      </div>
    </section>
  );
}

/** The language the texts of a section are written in, shared by all of them and by the preview. */
export function LanguageChoice({ paths = [] }: { paths?: readonly Field[] }) {
  const { t } = useI18n();
  const { lang, setLang, draft, identity } = useBrand();
  const texts = paths.map((p) => (effective(draft, identity.base, p) ?? {}) as UiText);
  return (
    <Segmented
      label={t('language')}
      value={lang}
      onChange={setLang}
      className="justify-self-start"
      options={UI_LOCALES.map((l) => ({
        value: l.code,
        label: l.label,
        lang: l.code,
        // one language written and not another: easy to miss from the language that is there
        mark: texts.some((x) => !x[l.code] && Object.keys(x).length) ? (
          <>
            <span aria-hidden className="size-1.5 rounded-full border border-foreground-subtle" />
            <span className="sr-only">({t('brand_lang_empty')})</span>
          </>
        ) : undefined,
      }))}
    />
  );
}

export function LineField({
  path,
  label,
  hint,
  max,
  placeholder,
}: {
  path: 'name' | 'email.senderName';
  label: string;
  hint?: string;
  max: number;
  placeholder?: string;
}) {
  const { set } = useBrand();
  const { value } = useField(path);
  return (
    <BrandField path={path} label={label} hint={hint}>
      {(p) => (
        <Input
          {...p}
          dir="auto"
          maxLength={max}
          value={(value as string | undefined) ?? ''}
          placeholder={placeholder}
          onChange={(e) => set(path, e.target.value)}
        />
      )}
    </BrandField>
  );
}

/** A text in the language chosen for the section; the placeholder is what shows without it. */
export function TextField({
  path,
  label,
  lines,
  placeholder,
}: {
  path: 'signIn.title' | 'signIn.text' | 'email.footer';
  label: string;
  lines?: boolean;
  placeholder?: string;
}) {
  const { lang, setText } = useBrand();
  const { value } = useField(path);
  const max = path === 'signIn.title' ? BRAND_TEXT_MAX.title : BRAND_TEXT_MAX.text;
  const shared = {
    lang,
    dir: UI_LOCALES.find((l) => l.code === lang)!.dir,
    maxLength: max,
    placeholder,
    value: (value as UiText | undefined)?.[lang] ?? '',
  };
  return (
    <BrandField path={path} label={label}>
      {(p) =>
        lines ? (
          <Textarea {...p} {...shared} rows={3} onChange={(e) => setText(path, e.target.value)} />
        ) : (
          <Input {...p} {...shared} onChange={(e) => setText(path, e.target.value)} />
        )
      }
    </BrandField>
  );
}

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;
const long = (hex: string) => (hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex);

export function ColourField() {
  const { t } = useI18n();
  const { set, typing, setTyping } = useBrand();
  const path = 'colors.primary';
  const { value } = useField(path);
  // what is typed counts at once, so it can be saved or is refused; what is shown waits for a whole colour
  const [typed, setTyped] = useState<string | null>(null);
  const colour = typing ?? (value as string | undefined) ?? '';
  const valid = HEX.test(colour);
  const a = accentsFor(valid ? colour : undefined);
  const clean = (v: string) => (HEX.test(v.trim()) ? `#${v.trim().replace('#', '').toLowerCase()}` : v.trim());
  return (
    <BrandField
      path={path}
      label={t('primary_colour')}
      hint={
        valid && (a.light.adjusted || a.dark.adjusted) ? (
          <span className="flex items-center gap-2">
            <span className="flex shrink-0 overflow-hidden rounded-sm border" aria-hidden>
              <Swatch background="#ffffff" colour={a.light.accent} ink={a.light.foreground} />
              <Swatch background="#191919" colour={a.dark.accent} ink={a.dark.foreground} />
            </span>
            {t('brand_adjusted')}
          </span>
        ) : undefined
      }
    >
      {(p) => (
        <div className="flex items-center gap-2">
          <input
            type="color"
            aria-label={t('primary_colour')}
            value={valid ? long(colour) : a.light.accent}
            onChange={(e) => {
              setTyped(null);
              setTyping(null);
              set(path, e.target.value);
            }}
            className="size-8 shrink-0 cursor-pointer rounded-md border bg-transparent"
          />
          <Input
            {...p}
            dir="ltr"
            spellCheck={false}
            className="w-32"
            inputClassName="font-mono"
            maxLength={9}
            value={typed ?? colour}
            onChange={(e) => {
              const next = clean(e.target.value);
              setTyped(e.target.value);
              // three digits may be the start of six
              setTyping(next.length === 7 && HEX.test(next) ? next : colour);
              set(path, next);
            }}
            onBlur={() => {
              setTyped(null);
              setTyping(null);
            }}
          />
        </div>
      )}
    </BrandField>
  );
}
const Swatch = ({ background, colour, ink }: { background: string; colour: string; ink: string }) => (
  <span className="p-1" style={{ background }}>
    <span
      className="block rounded-[3px] px-1.5 text-[10px] leading-4 font-medium"
      style={{ background: colour, color: ink }}
    >
      Aa
    </span>
  </span>
);

export function FontField() {
  const { t } = useI18n();
  const { set } = useBrand();
  const { value } = useField('font');
  const font = value as string | undefined;
  const file = !!font && /\.woff2$/i.test(font);
  // chosen before its file is: nothing changes until there is one
  const [own, setOwn] = useState(file);
  const [was, setWas] = useState(font);
  if (was !== font) {
    setWas(font);
    setOwn(file);
  }
  const known = brandFont(font);
  return (
    <BrandField
      path="font"
      label={t('brand_font')}
      group
      hint={font && !known && !file ? t('brand_font_unknown', { font }) : undefined}
    >
      {(p) => (
        <div className="grid gap-3">
          {/* the names stay in our font: the preview shows each choice in its own */}
          <RadioGroup
            aria-labelledby={`${p.id}-label`}
            className="grid grid-cols-2 gap-x-4 gap-y-2"
            value={own ? 'own' : (known?.key ?? (font ? '' : BRAND_FONTS[0]!.key))}
            onValueChange={(v) => {
              setOwn(v === 'own');
              if (v !== 'own') set('font', v);
            }}
          >
            {BRAND_FONTS.map((f, i) => (
              <RadioGroupItem key={f.key} value={f.key} label={f.name} id={i ? undefined : p.id} />
            ))}
            <RadioGroupItem value="own" label={t('brand_font_own')} className="col-span-2" />
          </RadioGroup>
          {own ? (
            <AssetField kind="font" path="font" label={t('brand_font_file')} none={t('brand_font_none')} bare />
          ) : null}
        </div>
      )}
    </BrandField>
  );
}

export function RadiusField() {
  const { t, locale } = useI18n();
  const { set } = useBrand();
  const radius = (useField('radius').value as number | undefined) ?? DEFAULT_RADIUS;
  const px = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(radius);
  return (
    <BrandField path="radius" label={t('brand_radius')}>
      {(p) => (
        <div className="flex h-8 items-center gap-3">
          <input
            {...p}
            type="range"
            min={0}
            max={20}
            value={radius}
            aria-valuetext={`${px} px`}
            onChange={(e) => set('radius', Number(e.target.value))}
            className="min-w-0 flex-1 cursor-pointer rounded-full accent-primary outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background"
          />
          <output htmlFor={p.id} dir="ltr" className="w-11 text-end text-sm tabular-nums">
            {px} px
          </output>
        </div>
      )}
    </BrandField>
  );
}

export function ThemeField() {
  const { t } = useI18n();
  const { set } = useBrand();
  const theme = (useField('theme').value as BrandTheme | undefined) ?? 'system';
  return (
    <BrandField path="theme" label={t('brand_theme')} hint={t('brand_theme_hint')} group>
      {(p) => (
        // the group's first button takes the focus of a reset
        <span id={p.id} tabIndex={-1} className="justify-self-start outline-none">
          <Segmented
            label={t('brand_theme')}
            value={theme}
            onChange={(v) => set('theme', v)}
            options={(['system', 'light', 'dark'] as const).map((v) => ({ value: v, label: t(`theme_${v}`) }))}
          />
        </span>
      )}
    </BrandField>
  );
}
