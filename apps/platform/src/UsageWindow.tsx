/*
 * The Usage window (DECISIONS.md D116), opened from the platform's sidebar, after the reference Luzi
 * gave: what Claude Code and Codex used on this computer, by cost, tokens or limits, over a range.
 * Everything comes from the CLIs' own session logs and their own price table; Codex keeps no prices,
 * so its cost says it is not reported instead of a guess.
 */
import { ArrowsClockwise, CaretDown } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Dialog, DialogContent, DialogTitle } from '@craeftware/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@craeftware/ui/dropdown-menu';
import { Spinner } from '@craeftware/ui/loader';
import { cn } from '@craeftware/ui/lib/utils';
import { api } from '@/api';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import type { CliName } from '@/workspace/Choices';
import { ProviderIcon } from '@/workspace/ProviderIcons';
import { restarted, useLimits } from '@/workspace/Usage';

type Report = {
  from: string;
  to: string;
  providers: { provider: CliName; tokens: number; cost: number | null; sessions: number }[];
  daily: { day: string; claude: number; codex: number; claudeCost: number; codexCost: number }[];
  totals: {
    processed: number;
    cachedInput: number;
    uncachedInput: number;
    output: number;
    saved: number;
    cost: number;
  };
  byType: { input: number; cacheRead: number; cacheWrite: number; thinking: number; output: number };
  byModel: { model: string; provider: CliName; cost: number | null; tokens: number }[];
};
type View = 'cost' | 'tokens' | 'limits';

/** Each provider's colour, as in the Atelier (cursors, mentions, the picker's rail). */
const COLOUR: Record<CliName, string> = { claude: '#c96442', codex: '#2f6fde' };
const RANGES = [1, 7, 30, 90] as const;

function Segment<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange(v: T): void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-lg bg-muted/60 p-0.5">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'h-7 rounded-md px-2.5 text-xs font-medium transition-colors',
            value === o.value
              ? 'bg-background text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A smooth line with a soft area under it, one per provider, on a grid of four steps. */
function DailyChart({
  days,
  series,
  format,
  locale,
}: {
  days: string[];
  series: { provider: CliName; values: number[] }[];
  format(n: number): string;
  locale: string;
}) {
  const W = 640;
  const H = 220;
  const pad = { l: 48, r: 8, t: 8, b: 22 };
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const step = niceStep(max / 4);
  const top = step * 4;
  const x = (i: number) => pad.l + (days.length <= 1 ? 0 : (i * (W - pad.l - pad.r)) / (days.length - 1));
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / top);
  const path = (values: number[]) => {
    if (!values.length) return '';
    const pts = values.map((v, i) => [x(i), y(v)] as const);
    let d = `M${pts[0]![0]},${pts[0]![1]}`;
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1]!;
      const [x1, y1] = pts[i]!;
      const cx = (x0 + x1) / 2;
      d += ` C${cx},${y0} ${cx},${y1} ${x1},${y1}`;
    }
    return d;
  };
  const label = (day: string) =>
    new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(
      new Date(`${day}T00:00:00Z`),
    );
  const ticks = days.length > 2 ? [0, Math.floor((days.length - 1) / 2), days.length - 1] : days.map((_, i) => i);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img">
      {[0, 1, 2, 3, 4].map((n) => (
        <g key={n}>
          <line x1={pad.l} x2={W - pad.r} y1={y(step * n)} y2={y(step * n)} className="stroke-border" strokeWidth={1} />
          <text
            x={pad.l - 8}
            y={y(step * n) + 3}
            textAnchor="end"
            className="fill-foreground-subtle font-mono text-[10px]"
          >
            {format(step * n)}
          </text>
        </g>
      ))}
      {ticks.map((i) => (
        <text
          key={i}
          x={x(i)}
          y={H - 6}
          textAnchor={i === 0 ? 'start' : i === days.length - 1 ? 'end' : 'middle'}
          className="fill-foreground-subtle font-mono text-[10px] uppercase"
        >
          {label(days[i]!)}
        </text>
      ))}
      {series.map((s) => {
        const line = path(s.values);
        if (!line) return null;
        return (
          <g key={s.provider}>
            <path
              d={`${line} L${x(s.values.length - 1)},${y(0)} L${x(0)},${y(0)} Z`}
              fill={COLOUR[s.provider]}
              fillOpacity={0.1}
            />
            <path d={line} fill="none" stroke={COLOUR[s.provider]} strokeWidth={1.75} />
          </g>
        );
      })}
    </svg>
  );
}

/** A round step for the chart's grid: 1, 2 or 5 times a power of ten. */
function niceStep(raw: number) {
  const p = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-9)));
  const f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}

/** "1 session", "2 sessions". */
const sessionsLabel = (t: ReturnType<typeof useI18n>['t'], n: number) =>
  t(n === 1 ? 'usage_session_one' : 'usage_sessions', { n });

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="font-mono text-base font-medium tabular-nums">{value}</span>
    </div>
  );
}

function Limits() {
  const { t, locale } = useI18n();
  const limits = useLimits();
  // the time the window opened: resets count down from it
  const [now] = useState(() => Date.now());
  const left = (ms: number | null) => {
    if (!ms) return null;
    const m = Math.max(0, Math.round((ms - now) / 60000));
    const d = Math.floor(m / 1440);
    const h = Math.floor((m % 1440) / 60);
    return d ? `${d}d ${h}h` : `${h}h ${m % 60}m`;
  };
  const name = (w: string) =>
    w === 'five_hour' || w === 'primary'
      ? t('usage_session')
      : w === 'seven_day' || w === 'secondary'
        ? t('usage_weekly')
        : w
            .replace(/^seven_day_/, '')
            .replace(/_/g, ' ')
            .replace(/^\w/, (c) => c.toUpperCase());
  const pct = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 });
  const qc = useQueryClient();
  const ask = useMutation({
    mutationFn: () => api('/api/ai/limits/claude', { body: {} }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['ai-limits'] }),
  });
  // Claude always has its section: its limits are asked for when it never reported them (D116)
  const providers = (['claude', 'codex'] as const).filter((c) => c === 'claude' || limits.data?.[c]?.windows.length);
  return (
    <div className="grid gap-8">
      {providers.map((c) => (
        <section key={c} className="grid gap-2">
          <h3 className="flex items-center gap-2 text-sm font-medium">
            <ProviderIcon cli={c} className="size-4" aria-hidden />
            {c === 'claude' ? 'Claude' : 'Codex'}
            {c === 'claude' ? (
              <button
                type="button"
                disabled={ask.isPending}
                onClick={() => ask.mutate()}
                className="ms-auto flex items-center gap-1.5 text-xs font-normal text-muted-foreground hover:text-foreground disabled:opacity-60"
              >
                {ask.isPending ? <Spinner size={12} /> : <ArrowsClockwise aria-hidden className="size-3.5" />}
                {t('usage_check_claude')}
              </button>
            ) : null}
          </h3>
          {!limits.data?.[c]?.windows.length ? (
            <p className="rounded-xl border px-4 py-3 text-xs text-muted-foreground">{t('usage_claude_unknown')}</p>
          ) : null}
          {(limits.data?.[c]?.windows ?? []).map((w) => {
            const remaining = Math.max(0, 1 - w.used);
            const over = restarted(w, now);
            const reset = over ? null : left(w.resetsAt);
            return (
              <div
                key={w.name}
                className="grid items-center gap-4 rounded-xl border px-4 py-3 sm:grid-cols-[10rem_minmax(0,1fr)]"
              >
                <div className="grid">
                  <span className="text-xs text-muted-foreground">{name(w.name)}</span>
                  <span className="flex items-baseline gap-1.5">
                    <span className="font-mono text-2xl font-medium tabular-nums">
                      {over ? '—' : pct.format(remaining)}
                    </span>
                    {over ? null : <span className="text-xs text-muted-foreground">{t('usage_left')}</span>}
                  </span>
                </div>
                <div className="relative h-8 overflow-hidden rounded-md bg-muted/60">
                  <div
                    className="h-full rounded-md transition-[width] duration-300"
                    style={{
                      width: `${over ? 0 : remaining * 100}%`,
                      background: `color-mix(in oklab, ${COLOUR[c]} 45%, transparent)`,
                    }}
                  />
                  {reset ? (
                    <span className="absolute end-1.5 top-1/2 -translate-y-1/2 rounded bg-background/80 px-1.5 py-0.5 font-mono text-[11px]">
                      {t('usage_resets_in', { when: reset })}
                    </span>
                  ) : null}
                </div>
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}

export function UsageWindow({ open, onOpenChange }: { open: boolean; onOpenChange(o: boolean): void }) {
  const { t, locale } = useI18n();
  const [view, setView] = useState<View>('tokens');
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const [provider, setProvider] = useState<CliName | 'all'>('all');
  const [by, setBy] = useState<'model' | 'day'>('model');
  const report = useQuery({
    queryKey: ['usage', days, provider],
    queryFn: () => api<Report>(`/api/usage?days=${days}${provider === 'all' ? '' : `&provider=${provider}`}`),
    enabled: open && view !== 'limits',
    staleTime: 60_000,
  });
  const compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 2 });
  const money = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
  const pct = (n: number) =>
    n > 0 && n < 0.001
      ? '<0.1%'
      : n > 0.999 && n < 1
        ? '>99.9%'
        : new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(n);
  const r = report.data;
  const cost = view === 'cost';
  const value = (tokens: number, c: number | null) =>
    cost ? (c === null ? t('usage_cost_unknown') : money.format(c)) : compact.format(tokens);
  const grand = r ? (cost ? r.totals.cost : r.totals.processed) : 0;
  const byType = r
    ? ([
        ['input', r.byType.input],
        ['cacheRead', r.byType.cacheRead],
        ['cacheWrite', r.byType.cacheWrite],
        ['thinking', r.byType.thinking],
        ['output', r.byType.output],
      ] as const)
    : [];
  const typeTotal = byType.reduce((n, [, v]) => n + v, 0) || 1;
  const rows =
    by === 'model'
      ? (r?.byModel ?? []).map((m) => ({
          key: m.model,
          label: m.model,
          provider: m.provider as CliName | null,
          value: cost ? (m.cost ?? 0) : m.tokens,
          cost: m.cost,
          tokens: m.tokens,
        }))
      : [...(r?.daily ?? [])]
          .reverse()
          .filter((d) => d.claude + d.codex > 0)
          .map((d) => ({
            key: d.day,
            label: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(
              new Date(`${d.day}T00:00:00Z`),
            ),
            provider: null,
            value: cost ? d.claudeCost : d.claude + d.codex,
            cost: d.claudeCost,
            tokens: d.claude + d.codex,
          }));
  const rowTotal = rows.reduce((n, x) => n + x.value, 0) || 1;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[min(50rem,90svh)] overflow-hidden w-[min(76rem,calc(100vw-2rem))] max-w-none flex-col gap-0 p-0">
        <header className="flex flex-wrap items-center gap-3 border-b px-5 py-3 pe-12">
          <DialogTitle className="text-sm font-medium text-muted-foreground">{t('usage_title')}</DialogTitle>
          <span aria-hidden className="text-foreground-subtle">
            /
          </span>
          <DropdownMenu>
            <DropdownMenuTrigger>
              <button type="button" className="flex items-center gap-1 text-sm font-medium outline-none">
                {provider === 'all' ? t('usage_all_providers') : provider === 'claude' ? 'Claude Code' : 'Codex'}
                <CaretDown aria-hidden className="size-3 text-muted-foreground" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {(['all', 'claude', 'codex'] as const).map((p) => (
                <DropdownMenuItem key={p} onSelect={() => setProvider(p)}>
                  {p === 'all' ? t('usage_all_providers') : p === 'claude' ? 'Claude Code' : 'Codex'}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="ms-auto flex flex-wrap items-center gap-2">
            {view !== 'limits' ? (
              <Segment
                label={t('usage_range')}
                value={days}
                onChange={(v) => setDays(v as (typeof RANGES)[number])}
                options={RANGES.map((d) => ({ value: d, label: t(`usage_range_${d}` as MessageKey) }))}
              />
            ) : null}
            <Segment
              label={t('usage_view')}
              value={view}
              onChange={(v) => setView(v as View)}
              options={[
                { value: 'cost', label: t('usage_cost') },
                { value: 'tokens', label: t('usage_tokens') },
                { value: 'limits', label: t('usage_limits') },
              ]}
            />
            <button
              type="button"
              aria-label={t('usage_refresh')}
              title={t('usage_refresh')}
              onClick={() => void report.refetch()}
              className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <ArrowsClockwise className={cn('size-4', report.isFetching && 'motion-safe:animate-spin')} />
            </button>
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
          <div className="mx-auto grid w-full max-w-5xl gap-10 px-6 py-8">
            {view === 'limits' ? (
              <Limits />
            ) : !r ? (
              <div className="grid place-items-center gap-3 py-24 text-sm text-muted-foreground">
                <Spinner size={18} />
                {t('usage_reading')}
              </div>
            ) : (
              <>
                <div className="grid gap-8 lg:grid-cols-[18rem_minmax(0,1fr)]">
                  <div className="grid content-start gap-6">
                    <div>
                      <p className="font-mono text-4xl font-medium tabular-nums">
                        {cost ? money.format(grand) : compact.format(grand)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {sessionsLabel(
                          t,
                          r.providers.reduce((n, p) => n + p.sessions, 0),
                        )}
                      </p>
                    </div>
                    <ul className="grid gap-4">
                      {r.providers.map((p) => (
                        <li key={p.provider} className="grid gap-0.5">
                          <div className="flex items-center gap-2 text-sm">
                            <span
                              aria-hidden
                              className="size-2 rounded-full"
                              style={{ background: COLOUR[p.provider] }}
                            />
                            <ProviderIcon cli={p.provider} className="size-4" aria-hidden />
                            <span className="font-medium whitespace-nowrap">
                              {p.provider === 'claude' ? 'Claude Code' : 'Codex'}
                            </span>
                            <span className="text-xs whitespace-nowrap text-foreground-subtle">
                              {sessionsLabel(t, p.sessions)}
                            </span>
                            <span className="ms-auto font-mono text-sm whitespace-nowrap tabular-nums">
                              {cost && p.cost === null ? '—' : value(p.tokens, p.cost)}
                            </span>
                          </div>
                          <p className="ps-4 text-xs text-muted-foreground">
                            {t('usage_share_of_tokens', { share: pct(p.tokens / (r.totals.processed || 1)) })}
                            {p.cost !== null ? ` · ${money.format(p.cost)}` : ` · ${t('usage_cost_unknown')}`}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="grid min-w-0 content-start gap-3">
                    <h3 className="text-sm font-medium">{cost ? t('usage_daily_cost') : t('usage_daily_tokens')}</h3>
                    <DailyChart
                      locale={locale}
                      days={r.daily.map((d) => d.day)}
                      format={(n) => (cost ? money.format(n) : compact.format(n))}
                      series={(['claude', 'codex'] as const)
                        .filter((p) => r.providers.some((x) => x.provider === p) && (!cost || p === 'claude'))
                        .map((p) => ({
                          provider: p,
                          values: r.daily.map((d) => (cost ? (p === 'claude' ? d.claudeCost : d.codexCost) : d[p])),
                        }))}
                    />
                  </div>
                </div>

                <section className="grid gap-3">
                  <h3 className="text-sm font-medium">{t('usage_totals')}</h3>
                  <div className="grid grid-cols-2 gap-6 sm:grid-cols-5">
                    <Stat label={t('usage_processed')} value={compact.format(r.totals.processed)} />
                    <Stat label={t('usage_cached_input')} value={compact.format(r.totals.cachedInput)} />
                    <Stat label={t('usage_uncached_input')} value={compact.format(r.totals.uncachedInput)} />
                    <Stat label={t('usage_output')} value={compact.format(r.totals.output)} />
                    <Stat label={t('usage_saved')} value={money.format(r.totals.saved)} />
                  </div>
                </section>

                <section className="grid gap-3">
                  <h3 className="text-sm font-medium">{t('usage_by_type')}</h3>
                  <div className="flex h-2 w-full max-w-xl overflow-hidden rounded-full bg-muted">
                    {byType.map(([k, v], i) => (
                      <span
                        key={k}
                        style={{ width: `${(v / typeTotal) * 100}%`, opacity: 0.35 + i * 0.16 }}
                        className="h-full bg-foreground"
                      />
                    ))}
                  </div>
                  <ul className="flex max-w-xl flex-wrap gap-x-4 gap-y-1 text-xs">
                    {byType.map(([k, v], i) => (
                      <li key={k} className="flex items-center gap-1.5">
                        <span
                          aria-hidden
                          className="size-2 rounded-sm bg-foreground"
                          style={{ opacity: 0.35 + i * 0.16 }}
                        />
                        <span className="text-muted-foreground">{t(`usage_type_${k}` as MessageKey)}</span>
                        <span className="font-mono tabular-nums">{compact.format(v)}</span>
                      </li>
                    ))}
                  </ul>
                </section>

                <section className="grid gap-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-medium">{t('usage_breakdown')}</h3>
                    <Segment
                      label={t('usage_breakdown')}
                      value={by}
                      onChange={(v) => setBy(v as 'model' | 'day')}
                      options={[
                        { value: 'model', label: t('usage_by_model') },
                        { value: 'day', label: t('usage_by_day') },
                      ]}
                    />
                  </div>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-xs text-muted-foreground">
                        <th className="w-8 py-2 text-start font-normal">#</th>
                        <th className="py-2 text-start font-normal">
                          {by === 'model' ? t('usage_model') : t('usage_day')}
                        </th>
                        <th className="py-2 text-end font-normal">{t('usage_cost')}</th>
                        <th className="py-2 text-end font-normal">{t('usage_share')}</th>
                        <th className="py-2 text-end font-normal">{t('usage_tokens')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((x, i) => (
                        <tr key={x.key} className="border-b">
                          <td className="py-2.5 align-top font-mono text-xs text-foreground-subtle">{i + 1}</td>
                          <td className="py-2.5">
                            <div className="flex items-center gap-2">
                              {x.provider ? <ProviderIcon cli={x.provider} className="size-3.5" aria-hidden /> : null}
                              <span className="font-mono text-[13px]">{x.label}</span>
                            </div>
                            <div
                              aria-hidden
                              className="mt-1.5 h-0.5 rounded-full"
                              style={{
                                width: `${Math.max(2, (x.value / rowTotal) * 40)}%`,
                                background: x.provider ? COLOUR[x.provider] : 'var(--primary)',
                              }}
                            />
                          </td>
                          <td className="py-2.5 text-end font-mono tabular-nums">
                            {x.cost === null ? '—' : money.format(x.cost)}
                          </td>
                          <td className="py-2.5 text-end font-mono text-muted-foreground tabular-nums">
                            {pct(x.value / rowTotal)}
                          </td>
                          <td className="py-2.5 text-end font-mono tabular-nums">{compact.format(x.tokens)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
