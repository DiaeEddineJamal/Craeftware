/*
 * A picture or a font of the identity: what is there, chosen or dropped, taken out. It is checked here as it
 * is chosen, by the same function as on the server, and sent only when the identity is saved.
 */
import { FileArrowUp, TextAa } from '@phosphor-icons/react';
import { useRef, useState } from 'react';
import { BRAND_ASSETS, type BrandAssetKind } from '@craeftware/schema';
import { Button } from '@craeftware/ui/button';
import { cn } from '@craeftware/ui/lib/utils';
import { useI18n } from '@/i18n/i18n';
import { useBrand, useField } from './context';
import { BrandField, type ControlProps } from './Fields';
import type { Field } from './model';

const TYPES: Record<string, string> = { svg: 'SVG', png: 'PNG', jpg: 'JPG', webp: 'WebP', ico: 'ICO', woff2: 'WOFF2' };

type Props = {
  kind: BrandAssetKind;
  path: Field;
  label: string;
  /** What shows without one. */
  none: string;
  /** Behind the picture: a logo is judged on the colour it will be on. */
  well?: 'light' | 'dark';
};

export function AssetField({
  bare,
  ...props
}: Props & { /** Inside a field that has the name already. */ bare?: boolean }) {
  const { t, locale } = useI18n();
  const { extensions, maxBytes } = BRAND_ASSETS[props.kind];
  const unit = maxBytes >= 1024 * 1024 ? 'megabyte' : 'kilobyte';
  const size = new Intl.NumberFormat(locale, { style: 'unit', unit }).format(
    maxBytes / (unit === 'megabyte' ? 1024 * 1024 : 1024),
  );
  const limits = t('brand_limits', {
    types: new Intl.ListFormat(locale, { type: 'disjunction' }).format(extensions.flatMap((e) => TYPES[e] ?? [])),
    size,
  });
  const hint = props.kind === 'font' ? `${limits} ${t('brand_font_licence')}` : limits;
  if (bare)
    return (
      <div className="grid gap-1.5">
        <AssetRow
          {...props}
          control={{ id: `brand-file-${props.kind}`, 'aria-describedby': `brand-file-${props.kind}-hint` }}
        />
        <p id={`brand-file-${props.kind}-hint`} className="text-xs text-pretty text-muted-foreground">
          {hint}
        </p>
      </div>
    );
  return (
    <BrandField path={props.path} label={props.label} hint={hint}>
      {(control) => <AssetRow {...props} control={control} />}
    </BrandField>
  );
}

function AssetRow({ kind, path, label, none, well, control }: Props & { control: ControlProps }) {
  const { t, locale } = useI18n();
  const { set, choose, url, pending } = useBrand();
  const { value } = useField(path);
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [over, setOver] = useState(false);
  const [broken, setBroken] = useState('');
  // the font field also holds the name of one of ours
  const address = kind === 'font' && !/\.woff2$/i.test(String(value ?? '')) ? undefined : (value as string | undefined);
  const file = address ? pending.get(address) : undefined;
  const src = address ? url(address) : null;
  const bytes = file
    ? new Intl.NumberFormat(locale, { style: 'unit', unit: 'kilobyte', maximumFractionDigits: 0 }).format(
        Math.max(1, Math.round(file.bytes.length / 1024)),
      )
    : '';
  const action = (key: 'brand_choose' | 'brand_replace' | 'brand_remove') =>
    t('brand_file_action', { action: t(key), field: label });
  const take = (list: FileList | null) => {
    const f = list?.[0];
    if (f) void choose(kind, path, f);
  };
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        take(e.dataTransfer.files);
      }}
      className={cn(
        'flex min-w-0 items-center gap-3 rounded-lg border p-2 transition-colors duration-100',
        over && 'border-primary',
        control['aria-invalid'] && !over && 'border-destructive',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'grid size-14 shrink-0 place-items-center overflow-hidden rounded-md border text-foreground-subtle',
          well === 'light' && 'bg-white text-[#737373]',
          well === 'dark' && 'bg-[#191919] text-[#8a8a8a]',
          !well && 'bg-muted',
        )}
      >
        {kind === 'font' ? (
          <TextAa className="size-5" />
        ) : src && src !== broken ? (
          // a picture and nothing more: an SVG in an <img> runs nothing
          <img src={src} alt="" onError={() => setBroken(src)} className="max-h-full max-w-full object-contain p-1" />
        ) : (
          <FileArrowUp className="size-5" />
        )}
      </span>
      <div className="grid min-w-0 flex-1 gap-1.5">
        <p className="min-w-0 text-xs text-muted-foreground" aria-live="polite">
          {over ? (
            t('brand_drop')
          ) : address ? (
            <span className="flex min-w-0 gap-1.5">
              <bdi className="truncate text-foreground" dir="ltr">
                {file?.name ?? address.replace(/^\/assets\//, '')}
              </bdi>
              {bytes ? <span className="shrink-0">{bytes}</span> : null}
            </span>
          ) : (
            none
          )}
        </p>
        {/* the back office has it, not the platform; a web address is a problem, said under the field */}
        {address && !src && /^\/(?!\/)/.test(address) ? (
          <p className="text-xs text-pretty text-muted-foreground">{t('brand_served')}</p>
        ) : null}
        <div className="flex flex-wrap gap-1.5">
          <Button
            {...control}
            ref={button}
            type="button"
            size="sm"
            variant="outline"
            aria-label={action(address ? 'brand_replace' : 'brand_choose')}
            onClick={() => input.current?.click()}
          >
            {t(address ? 'brand_replace' : 'brand_choose')}
          </Button>
          {address ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-label={action('brand_remove')}
              onClick={() => {
                set(path, null);
                button.current?.focus();
              }}
            >
              {t('brand_remove')}
            </Button>
          ) : null}
        </div>
      </div>
      <input
        ref={input}
        type="file"
        hidden
        aria-label={label}
        accept={BRAND_ASSETS[kind].extensions.map((e) => `.${e}`).join(',')}
        onChange={(e) => {
          take(e.target.files);
          // the same file again, corrected meanwhile, is a new choice
          e.target.value = '';
        }}
      />
    </div>
  );
}
