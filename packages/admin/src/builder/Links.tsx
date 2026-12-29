/*
 * Where links to a custom page appear (placements): the main menu (its first level, or under a
 * group), the footer where this site keeps its links, or the "see also" band of another page. The site merges them in when it reads the header and footer,
 * so they go away with the page (routes/custom-pages.ts). Menu and footer need their settings
 * permission, as in the API.
 */
import { Plus, Trash } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { uid, type CPPlacement } from '@craeftware/schema';
import { api } from '@/api/client';
import { useI18n } from '@/i18n/i18n';
import { Button } from '@craeftware/ui/button';
import { Input } from '@craeftware/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@craeftware/ui/select';

type Targets = {
  /** The menu's groups; none when this site's menu has one level. */
  nav: { label: string; href: string; key?: string }[];
  footer: { columns: { title: string }[]; lists: { column: string; label: string }[] };
  pages: { route: string; label: string; group?: string }[];
  can: { header: boolean; footer: boolean };
};

/** The menu's first level: a placement without a group (a select has no empty value). */
const TOP = '__top';

export function LinksEditor({
  locale,
  title,
  value,
  onChange,
}: {
  locale: string;
  title: string;
  value: CPPlacement[];
  onChange(v: CPPlacement[]): void;
}) {
  const { t } = useI18n();
  const targets = useQuery({
    queryKey: ['targets', locale],
    queryFn: () => api<Targets>(`/api/admin/custom-pages/targets?locale=${encodeURIComponent(locale)}`),
  });
  const tg = targets.data;
  const set = (i: number, p: CPPlacement) => onChange(value.map((x, j) => (j === i ? p : x)));
  const places = [
    ...(tg?.footer.columns ?? []).map((c) => ({ value: c.title, label: c.title })),
    ...(tg?.footer.lists ?? []).map((l) => ({ value: l.column, label: l.label })),
  ].filter((o) => o.value);
  const add = (kind: CPPlacement['kind']) => {
    const id = uid('p');
    const p: CPPlacement =
      kind === 'header'
        ? { id, kind, group: '', groupLabel: '', label: title, position: 'end' }
        : kind === 'footer'
          ? { id, kind, column: places[0]?.value ?? '', label: title, position: 'end' }
          : { id, kind, route: tg?.pages[0]?.route ?? '/', label: title };
    onChange([...value, p]);
  };
  const kindName = (k: CPPlacement['kind']) =>
    t(k === 'header' ? 'link_menu' : k === 'footer' ? 'link_footer_any' : 'link_page');
  const allowed = (k: CPPlacement['kind']) =>
    (k === 'header' ? tg?.can.header : k === 'footer' ? tg?.can.footer : true) ?? false;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="font-medium">{t('page_links')}</h2>
        <p className="mt-1 text-xs text-muted-foreground">{t('links_lead')}</p>
      </div>
      {tg && !value.length ? (
        <p className="rounded-lg border border-dashed px-3 py-4 text-sm text-muted-foreground">{t('links_none')}</p>
      ) : null}
      {value.map((p, i) => (
        <div
          key={p.id}
          role="group"
          aria-label={t('about', { name: kindName(p.kind), text: p.label || title })}
          className="flex flex-col gap-2.5 rounded-lg border bg-background p-3"
        >
          <div className="flex items-center gap-2">
            <span className="me-auto text-sm font-medium">{kindName(p.kind)}</span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('about', { name: t('remove'), text: kindName(p.kind) })}
              title={t('remove')}
              disabled={!allowed(p.kind)}
              onClick={() => onChange(value.filter((_, j) => j !== i))}
            >
              <Trash />
            </Button>
          </div>
          {p.kind === 'header' ? (
            // a menu of one level has one place: nothing to choose
            tg?.nav.length || p.group ? (
              <Pick
                label={t('link_place')}
                value={p.group || TOP}
                disabled={!allowed('header')}
                options={[
                  { value: TOP, label: t('link_top_level') },
                  ...(tg?.nav ?? [])
                    .filter((n) => n.href)
                    .map((n) => ({ value: n.href, label: t('link_under', { name: n.label }) })),
                ]}
                onChange={(v) =>
                  set(i, {
                    ...p,
                    group: v === TOP ? '' : v,
                    groupLabel: v === TOP ? '' : (tg?.nav.find((n) => n.href === v)?.label ?? ''),
                  })
                }
              />
            ) : null
          ) : p.kind === 'footer' ? (
            places.length > 1 || !places.some((o) => o.value === p.column) ? (
              <Pick
                label={t('link_place')}
                value={p.column}
                disabled={!allowed('footer')}
                options={places}
                onChange={(column) => set(i, { ...p, column })}
              />
            ) : null
          ) : (
            <Pick
              label={t('link_place')}
              value={p.route}
              options={(tg?.pages ?? []).map((x) => ({ value: x.route, label: x.label }))}
              onChange={(route) => set(i, { ...p, route })}
            />
          )}
          <label className="grid gap-1 text-xs text-muted-foreground">
            {t('link_label')}
            <Input
              dir="auto"
              placeholder={title}
              disabled={!allowed(p.kind)}
              value={p.label}
              onChange={(e) => set(i, { ...p, label: e.target.value })}
            />
          </label>
          {p.kind !== 'page' ? (
            <Pick
              label={t('link_order')}
              value={p.position}
              disabled={!allowed(p.kind)}
              options={[
                { value: 'start', label: t('position_start') },
                { value: 'end', label: t('position_end') },
              ]}
              onChange={(position) => set(i, { ...p, position: position as 'start' | 'end' })}
            />
          ) : null}
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        {(['header', 'footer', 'page'] as const).map((k) =>
          allowed(k) ? (
            <Button key={k} variant="outline" size="sm" onClick={() => add(k)} disabled={!tg}>
              <Plus data-icon="inline-start" />
              {kindName(k)}
            </Button>
          ) : null,
        )}
      </div>
    </div>
  );
}

function Pick({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange(v: string): void;
  disabled?: boolean;
}) {
  const known = options.some((o) => o.value === value);
  return (
    <div className="grid gap-1">
      <span aria-hidden className="text-xs text-muted-foreground">
        {label}
      </span>
      <Select value={value || undefined} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger className="w-full" aria-label={label}>
          <SelectValue placeholder={label} />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
          {value && !known ? <SelectItem value={value}>{value}</SelectItem> : null}
        </SelectContent>
      </Select>
    </div>
  );
}
