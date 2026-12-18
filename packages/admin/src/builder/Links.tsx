/*
 * Where links to a custom page appear (placements): a main-menu group, a footer column, or the
 * "see also" band of another page. The site merges them in when it reads the header and footer,
 * so they go away with the page (routes/custom-pages.ts). Menu and footer need their settings
 * permission, as in the API.
 */
import { Plus, Trash } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { uid, type CPPlacement } from '@frescokit/schema';
import { api } from '@/api/client';
import { useI18n } from '@/i18n/i18n';
import { Button } from '@frescokit/ui/button';
import { Input } from '@frescokit/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@frescokit/ui/select';

type Targets = {
  nav: { label: string; href: string; key?: string }[];
  footer: { columns: { title: string }[]; legal: string[] };
  pages: { route: string; label: string; group?: string }[];
  can: { header: boolean; footer: boolean };
};

const LEGAL = '__legal';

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
  const add = (kind: CPPlacement['kind']) => {
    const id = uid('p');
    const p: CPPlacement =
      kind === 'header'
        ? {
            id,
            kind,
            group: tg?.nav[0]?.href ?? '',
            groupLabel: tg?.nav[0]?.label ?? '',
            label: title,
            position: 'end',
          }
        : kind === 'footer'
          ? { id, kind, column: tg?.footer.columns[0]?.title ?? LEGAL, label: title, position: 'end' }
          : { id, kind, route: tg?.pages[0]?.route ?? '/', label: title };
    onChange([...value, p]);
  };
  const kindName = (k: CPPlacement['kind']) =>
    t(k === 'header' ? 'link_menu' : k === 'footer' ? 'link_footer' : 'link_page');
  const allowed = (k: CPPlacement['kind']) =>
    (k === 'header' ? tg?.can.header : k === 'footer' ? tg?.can.footer : true) ?? false;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="font-medium">{t('page_links')}</h2>
        <p className="mt-1 text-xs text-muted-foreground">{t('links_lead')}</p>
      </div>
      {value.map((p, i) => (
        <div key={p.id} className="flex flex-col gap-2 rounded-lg border bg-background p-3">
          <div className="flex items-center gap-2">
            <span className="me-auto text-sm font-medium">{kindName(p.kind)}</span>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t('remove')}
              disabled={!allowed(p.kind)}
              onClick={() => onChange(value.filter((_, j) => j !== i))}
            >
              <Trash />
            </Button>
          </div>
          {p.kind === 'header' ? (
            <Pick
              label={t('link_menu')}
              value={p.group}
              disabled={!allowed('header')}
              options={(tg?.nav ?? []).map((n) => ({ value: n.href, label: n.label }))}
              onChange={(group) =>
                set(i, { ...p, group, groupLabel: tg?.nav.find((n) => n.href === group)?.label ?? '' })
              }
            />
          ) : p.kind === 'footer' ? (
            <Pick
              label={t('link_footer')}
              value={p.column}
              disabled={!allowed('footer')}
              options={[
                ...(tg?.footer.columns ?? []).map((c) => ({ value: c.title, label: c.title })),
                { value: LEGAL, label: t('legal_links') },
              ]}
              onChange={(column) => set(i, { ...p, column })}
            />
          ) : (
            <Pick
              label={t('link_page')}
              value={p.route}
              options={(tg?.pages ?? []).map((x) => ({ value: x.route, label: `${x.label} · ${x.route}` }))}
              onChange={(route) => set(i, { ...p, route })}
            />
          )}
          <Input
            aria-label={t('link_label')}
            placeholder={t('link_label')}
            dir="auto"
            disabled={!allowed(p.kind)}
            value={p.label}
            onChange={(e) => set(i, { ...p, label: e.target.value })}
          />
          {p.kind !== 'page' ? (
            <Pick
              label={t('position_end')}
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
  );
}
