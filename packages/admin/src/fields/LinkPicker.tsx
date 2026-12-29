/*
 * The one way to choose where a link goes, wherever a link is edited (menus, footers, buttons, rich
 * text, blocks): a page of the site, a built page, a collection item, a file, or an address typed
 * as people say it: "exemple.ma", "contact@exemple.ma", "+212 5 22…".
 */
import { ArrowBendDownRight, LinkSimple, MagnifyingGlass } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { isSafeAddress } from '@craeftware/schema';
import { api } from '@/api/client';
import { useSchema } from '@/api/schema';
import { withLocale } from '@/app/contentLocale';
import { useI18n } from '@/i18n/i18n';
import { MediaGrid } from '@/media/MediaGrid';
import { Button } from '@craeftware/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@craeftware/ui/dialog';
import { EmptyState, Skeleton } from '@craeftware/ui/empty-state';
import { Input } from '@craeftware/ui/input';
import { Label } from '@craeftware/ui/label';
import { Segmented } from '@craeftware/ui/segmented';
import { cn } from '@craeftware/ui/lib/utils';
import { useEdit } from './context';

export type LinkTarget = {
  kind: 'page' | 'built' | 'entry';
  href: string;
  label: string;
  group?: string;
  online: boolean;
};
export type Picked = { href: string; label?: string };

/** The address inside an “embed” code pasted whole (a map, a video), else what was typed. */
export function embedAddress(typed: string): string {
  const src = /<iframe\b[^>]*?\ssrc\s*=\s*["']([^"']+)["']/i.exec(typed)?.[1];
  return src ? src.replace(/&amp;/g, '&') : typed;
}

/** What someone types as an address, as a link: a domain, an e-mail and a phone number get their scheme. */
export function toHref(typed: string): string {
  const v = typed.trim();
  if (!v || /^([a-z][a-z0-9+.-]*:|\/|#|\?)/i.test(v)) return v;
  if (/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(v)) return `mailto:${v}`;
  if (/^\+?[\d\s().-]{6,}$/.test(v)) return `tel:${v.replace(/[^\d+]/g, '')}`;
  if (/^[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)+([/?#:]|$)/u.test(v)) return `https://${v}`;
  return v;
}

export function useLinkTargets(enabled = true) {
  const { locale } = useEdit();
  return useQuery({
    queryKey: ['links', locale.code],
    queryFn: () => api<LinkTarget[]>(withLocale('/api/admin/links', locale.code)),
    enabled,
  });
}

const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const decoded = (href: string) => {
  try {
    return decodeURI(href);
  } catch {
    return href;
  }
};

export function LinkPicker({
  open,
  onOpenChange,
  value,
  onPick,
}: {
  open: boolean;
  onOpenChange(o: boolean): void;
  value?: string;
  onPick(p: Picked): void;
}) {
  const { t } = useI18n();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[min(38rem,85svh)] flex-col sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('link_pick')}</DialogTitle>
          <DialogDescription>{t('link_pick_lead')}</DialogDescription>
        </DialogHeader>
        <Choices
          value={value}
          onPick={(p) => {
            onPick(p);
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function Choices({ value, onPick }: { value?: string; onPick(p: Picked): void }) {
  const { t } = useI18n();
  const targets = useLinkTargets();
  const known = targets.data?.some((x) => x.href === value);
  const [tab, setTab] = useState<string>(() => (value && /^[a-z]+:|^#/i.test(value) ? 'address' : 'pages'));
  const [q, setQ] = useState('');
  const [typed, setTyped] = useState(value && !known ? value : '');
  const collections = [...new Set((targets.data ?? []).filter((x) => x.kind === 'entry').map((x) => x.group ?? ''))];
  const href = toHref(typed);
  const bad = !!href && !isSafeAddress(href);

  const shown = (targets.data ?? []).filter(
    (x) =>
      (tab === 'pages' ? x.kind !== 'entry' : x.kind === 'entry' && `c:${x.group}` === tab) &&
      (!q || norm(`${x.label} ${decoded(x.href)}`).includes(norm(q))),
  );
  const groups = new Map<string, LinkTarget[]>();
  for (const x of shown) {
    const g = x.kind === 'page' ? (x.group ?? t('link_group_site')) : x.kind === 'built' ? t('nav_custom_pages') : '';
    groups.set(g, [...(groups.get(g) ?? []), x]);
  }

  return (
    <>
      <div className="-mx-1 shrink-0 overflow-x-auto px-1 scrollbar-hide">
        <Segmented
          label={t('link_pick')}
          className="flex-nowrap"
          value={tab}
          onChange={(v) => {
            setTab(v);
            setQ('');
          }}
          options={[
            { value: 'pages', label: t('link_tab_pages') },
            ...collections.map((c) => ({ value: `c:${c}`, label: c })),
            { value: 'files', label: t('link_tab_files') },
            { value: 'address', label: t('link_tab_address') },
          ]}
        />
      </div>
      {tab === 'files' ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <MediaGrid selected={value} onSelect={(m) => onPick({ href: m.url, label: m.original_name })} />
        </div>
      ) : tab === 'address' ? (
        <form
          className="grid content-start gap-2"
          onSubmit={(e) => {
            // the field this dialog edits may sit in a form of its own
            e.preventDefault();
            e.stopPropagation();
            if (href && !bad) onPick({ href });
          }}
        >
          <Label htmlFor="link-address">{t('link_address_label')}</Label>
          <div className="flex gap-2">
            <Input
              id="link-address"
              dir="ltr"
              className="flex-1"
              autoFocus
              value={typed}
              error={bad}
              onChange={(e) => setTyped(e.target.value)}
              aria-describedby="link-address-help"
            />
            <Button type="submit" disabled={!href || bad}>
              {t('link_use')}
            </Button>
          </div>
          <p id="link-address-help" className="text-xs text-muted-foreground">
            {href && href !== typed.trim() ? <bdi dir="ltr">{href}</bdi> : t('link_address_help')}
          </p>
        </form>
      ) : (
        <>
          <Input
            icon={<MagnifyingGlass />}
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('search')}
            aria-label={t('search')}
          />
          <div className="min-h-0 flex-1 overflow-y-auto">
            {targets.isPending ? (
              <div role="status" aria-label={t('loading')} className="flex flex-col gap-2">
                {[0, 1, 2, 3, 4].map((i) => (
                  <Skeleton key={i} className="h-10 w-full" />
                ))}
              </div>
            ) : !shown.length ? (
              <EmptyState icon={<LinkSimple />} title={targets.isError ? t('error_network') : t('link_none')} />
            ) : (
              [...groups].map(([g, list]) => (
                <section key={g} className="mb-4">
                  {g ? <h3 className="mb-1.5 text-xs font-medium text-muted-foreground">{g}</h3> : null}
                  <ul className="divide-y rounded-lg border">
                    {list.map((x) => (
                      <li key={`${x.kind}:${x.href}`}>
                        <button
                          type="button"
                          aria-current={x.href === value ? 'true' : undefined}
                          onClick={() => onPick({ href: x.href, label: x.label })}
                          className={cn(
                            'flex w-full items-center gap-3 px-3 py-2.5 text-start outline-none transition-colors duration-100 hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                            x.href === value && 'bg-primary-soft',
                          )}
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium" dir="auto">
                              {x.label}
                            </span>
                            <span className="block truncate text-xs text-muted-foreground">
                              <bdi dir="ltr">{decoded(x.href)}</bdi>
                            </span>
                          </span>
                          {x.online ? null : (
                            <span className="shrink-0 text-xs text-muted-foreground">{t('link_offline')}</span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ))
            )}
          </div>
        </>
      )}
    </>
  );
}

/** An address field: typed, or chosen. It says in words where the address leads when it knows. */
export function LinkInput({
  id,
  value,
  onChange,
  onPick,
  label,
  describedBy,
  children,
}: {
  id?: string;
  value: string;
  onChange(href: string): void;
  /** Also gets the name of what was chosen, for a link without a text yet. */
  onPick?(p: Picked): void;
  label?: string;
  describedBy?: string;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const { data: schema } = useSchema();
  const targets = useLinkTargets(!!value && value.startsWith('/'));
  const target =
    targets.data?.find((x) => x.href === value || decoded(x.href) === value) ??
    schema?.pages
      .filter((p) => p.route === value)
      .map((p) => ({ label: typeof p.label === 'string' ? p.label : '', online: true }))
      .find((p) => p.label);
  return (
    <div className="grid min-w-0 gap-1">
      <div className="flex gap-2">
        {children}
        <Input
          id={id}
          dir="ltr"
          className="min-w-0 flex-1"
          aria-label={label}
          aria-describedby={describedBy}
          placeholder="/contact"
          inputMode="url"
          value={value}
          onChange={(e) => onChange(embedAddress(e.target.value))}
          // left as people type it while they type, a link once they are done
          onBlur={() => {
            const next = toHref(value);
            if (next !== value) onChange(next);
          }}
        />
        <Button type="button" variant="outline" onClick={() => setOpen(true)} aria-haspopup="dialog">
          <LinkSimple data-icon="inline-start" />
          {t('choose')}
        </Button>
      </div>
      {target ? (
        <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          <ArrowBendDownRight aria-hidden className="shrink-0 rtl:-scale-x-100" />
          <span className="truncate" dir="auto">
            {t('link_goes_to', { name: target.label })}
            {target.online ? '' : ` (${t('link_offline')})`}
          </span>
        </p>
      ) : null}
      <LinkPicker
        open={open}
        onOpenChange={setOpen}
        value={value}
        onPick={(p) => (onPick ? onPick(p) : onChange(p.href))}
      />
    </div>
  );
}

/** A text field that holds an address: many sites declare a menu's `href` as a text. */
export const holdsAddress = (field: { type: string; name: string }) =>
  field.type === 'url' || (field.type === 'text' && /^(href|url|link|lien)$/i.test(field.name));
