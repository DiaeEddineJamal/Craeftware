/*
 * The builder's side panel: what is selected (a block, a section, the page header, its SEO) with
 * its settings, edited with the generic field editors.
 */
import type { CPBlock, CPSection } from '@craeftware/schema';
import { blockDef } from './defs';
import { useSchema } from '@/api/schema';
import { FieldsForm } from '@/fields/FieldsForm';
import { useI18n } from '@/i18n/i18n';
import { Input } from '@craeftware/ui/input';
import { Label } from '@craeftware/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@craeftware/ui/select';
import { Switch } from '@craeftware/ui/switch';
import { BlockIcon } from './BlockIcon';
import { withLayout } from './model';

export type Zone = { id: string; label: string };

function Row({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

function Choice({
  id,
  value,
  options,
  onChange,
}: {
  id: string;
  value: string;
  options: { value: string; label: string }[];
  onChange(v: string): void;
}) {
  return (
    <Select id={id} value={value} onValueChange={onChange}>
      <SelectTrigger className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function BlockInspector({ block, onChange }: { block: CPBlock; onChange(b: CPBlock): void }) {
  const { t, label } = useI18n();
  const { data: schema } = useSchema();
  const def = blockDef(schema, block.type);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <BlockIcon name={def?.icon} className="size-5 text-muted-foreground" />
        <h2 className="me-auto font-medium">{def ? label(def.label) : block.type}</h2>
        <Switch
          checked={!!block.hidden}
          onCheckedChange={(hidden) => onChange({ ...block, hidden })}
          label={t('hidden_on_site')}
          className="text-xs"
        />
      </div>
      {def ? (
        <FieldsForm fields={def.fields} value={block.data} onChange={(data) => onChange({ ...block, data })} />
      ) : null}
    </div>
  );
}

export function SectionInspector({
  section: s,
  zones,
  onChange,
}: {
  section: CPSection;
  /** For blocks added to a site page: where the section goes. */
  zones?: Zone[];
  onChange(s: CPSection): void;
}) {
  const { t, label } = useI18n();
  const { data: schema } = useSchema();
  if (!schema) return null;
  const b = schema.builder;
  const opts = (l: { value: string; label: any }[]) => l.map((o) => ({ value: o.value, label: label(o.label) }));
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <h2 className="me-auto font-medium">{t('section')}</h2>
        <Switch
          checked={!!s.hidden}
          onCheckedChange={(hidden) => onChange({ ...s, hidden })}
          label={t('hidden_on_site')}
          className="text-xs"
        />
      </div>
      {zones?.length ? (
        <Row id="s-place" label={t('place')}>
          <Choice
            id="s-place"
            value={s.place ?? 'bottom'}
            options={zones.map((z) => ({ value: z.id, label: z.label }))}
            onChange={(v) => onChange({ ...s, place: v === 'bottom' ? undefined : v })}
          />
        </Row>
      ) : null}
      <Row id="s-layout" label={t('layout')}>
        <Choice
          id="s-layout"
          value={s.layout}
          options={b.layouts.map((l) => ({ value: l.key, label: label(l.label) }))}
          onChange={(v) => onChange(withLayout(schema, s, v))}
        />
      </Row>
      <div className="grid grid-cols-2 gap-3">
        <Row id="s-bg" label={t('background')}>
          <Choice
            id="s-bg"
            value={s.bg}
            options={opts(b.sectionBackgrounds)}
            onChange={(bg) => onChange({ ...s, bg })}
          />
        </Row>
        <Row id="s-space" label={t('spacing')}>
          <Choice
            id="s-space"
            value={s.space}
            options={opts(b.sectionSpacing)}
            onChange={(space) => onChange({ ...s, space })}
          />
        </Row>
        <Row id="s-width" label={t('width')}>
          <Choice
            id="s-width"
            value={s.width}
            options={[
              { value: 'wide', label: t('width_wide') },
              { value: 'narrow', label: t('width_narrow') },
            ]}
            onChange={(w) => onChange({ ...s, width: w as CPSection['width'] })}
          />
        </Row>
        <Row id="s-valign" label={t('valign')}>
          <Choice
            id="s-valign"
            value={s.valign}
            options={[
              { value: 'top', label: t('valign_top') },
              { value: 'center', label: t('valign_center') },
            ]}
            onChange={(v) => onChange({ ...s, valign: v as CPSection['valign'] })}
          />
        </Row>
      </div>
      <Row id="s-anchor" label={t('anchor')}>
        <Input
          id="s-anchor"
          dir="ltr"
          value={s.anchor ?? ''}
          onChange={(e) =>
            onChange({
              ...s,
              anchor:
                e.target.value
                  .toLowerCase()
                  .replace(/[^a-z0-9-]/g, '-')
                  .slice(0, 40) || undefined,
            })
          }
        />
      </Row>
    </div>
  );
}

/** The page header of a custom page: its style and the generic hero fields. */
export function HeroInspector({
  hero,
  onChange,
}: {
  hero: Record<string, any>;
  onChange(h: Record<string, any>): void;
}) {
  const { t, label } = useI18n();
  const { data: schema } = useSchema();
  if (!schema) return null;
  return (
    <div className="flex flex-col gap-4">
      <h2 className="font-medium">{t('page_header')}</h2>
      {schema.builder.heroStyles.length > 1 ? (
        <Row id="h-style" label={t('layout')}>
          <Choice
            id="h-style"
            value={hero.style}
            options={schema.builder.heroStyles.map((o) => ({ value: o.value, label: label(o.label) }))}
            onChange={(style) => onChange({ ...hero, style })}
          />
        </Row>
      ) : null}
      {/* no header, nothing to fill in: what was written stays, for the day one is chosen */}
      {hero.style === 'none' ? (
        <p className="text-sm text-pretty text-muted-foreground">{t('header_none')}</p>
      ) : (
        <FieldsForm fields={schema.builder.heroFields} value={hero} onChange={(v) => onChange({ ...hero, ...v })} />
      )}
    </div>
  );
}
