/*
 * Where a project's data lives when it runs here (DECISIONS.md D117): the platform's own PostgreSQL
 * (already in the app: nothing to install), or a hosted one, Supabase or Neon, by its connection
 * string, with the few steps to find it and a test. The string is kept in the platform's data, never
 * in the client's repository. The Atelier can also create one through the Supabase or Neon connector.
 */
import { ArrowUpRight, CheckCircle, Database, WarningCircle } from '@phosphor-icons/react';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@craeftware/ui/button';
import { Input } from '@craeftware/ui/input';
import { Label } from '@craeftware/ui/label';
import { Spinner } from '@craeftware/ui/loader';
import { cn } from '@craeftware/ui/lib/utils';
import { api } from '@/api';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';

export type DatabaseKind = 'local' | 'supabase' | 'neon';

/** Where each service shows a project's connection string: Supabase's Connect panel, Neon's projects. */
const CONNECTION_PAGE: Record<'supabase' | 'neon', string> = {
  supabase: 'https://supabase.com/dashboard/project/_?showConnect=true',
  neon: 'https://console.neon.tech/app/projects',
};
export type DatabaseValue = { kind: DatabaseKind; url: string };

/** What to send when creating the project. */
export const databaseBody = (v: DatabaseValue) =>
  v.kind === 'local' ? { kind: 'local' } : { kind: 'hosted', provider: v.kind, url: v.url.trim() };

export const databaseValid = (v: DatabaseValue) => v.kind === 'local' || /^postgres(ql)?:\/\/\S+$/.test(v.url.trim());

const CHOICES: { kind: DatabaseKind; label: string; lead: MessageKey }[] = [
  { kind: 'local', label: 'PostgreSQL', lead: 'db_local_lead' },
  { kind: 'supabase', label: 'Supabase', lead: 'db_supabase_lead' },
  { kind: 'neon', label: 'Neon', lead: 'db_neon_lead' },
];

export function DatabaseChoice({ value, onChange }: { value: DatabaseValue; onChange(v: DatabaseValue): void }) {
  const { t } = useI18n();
  const test = useMutation({
    mutationFn: () =>
      api<{ ok: boolean; version?: string; error?: string }>('/api/database/test', {
        body: { provider: value.kind, url: value.url.trim() },
      }),
  });
  return (
    <fieldset className="grid gap-3">
      <legend className="mb-2 flex items-center gap-2 text-sm font-medium">
        <Database aria-hidden className="size-4 text-muted-foreground" />
        {t('db_title')}
      </legend>
      <div role="radiogroup" aria-label={t('db_title')} className="grid gap-2 sm:grid-cols-3">
        {CHOICES.map((c) => (
          <button
            key={c.kind}
            type="button"
            role="radio"
            aria-checked={value.kind === c.kind}
            onClick={() => {
              test.reset();
              onChange({ kind: c.kind, url: c.kind === value.kind ? value.url : '' });
            }}
            className={cn(
              'grid gap-1 rounded-lg border p-3 text-start transition-colors hover:bg-accent',
              value.kind === c.kind && 'border-primary/50 bg-primary/5',
            )}
          >
            <span className="text-sm font-medium">{c.label}</span>
            <span className="text-xs text-muted-foreground">{t(c.lead)}</span>
          </button>
        ))}
      </div>
      {value.kind === 'local' ? (
        <p className="text-xs text-muted-foreground">{t('db_local_note')}</p>
      ) : (
        <div className="grid gap-3 rounded-lg border bg-background-subtle/40 p-3">
          <ol className="grid list-decimal gap-1 ps-5 text-xs text-muted-foreground">
            <li>{t(value.kind === 'supabase' ? 'db_supabase_step1' : 'db_neon_step1')}</li>
            <li>{t(value.kind === 'supabase' ? 'db_supabase_step2' : 'db_neon_step2')}</li>
            <li>{t('db_step3')}</li>
          </ol>
          {/* straight to the page that shows the connection string (D116) */}
          <a
            href={CONNECTION_PAGE[value.kind]}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex w-fit items-center gap-1.5 rounded-md border bg-background px-2.5 py-1 text-xs font-medium transition-colors hover:bg-accent"
          >
            {t(value.kind === 'supabase' ? 'db_open_supabase' : 'db_open_neon')}
            <ArrowUpRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
          </a>
          <div className="grid gap-1.5">
            <Label htmlFor="db-url">{t('db_url')}</Label>
            <div className="flex items-start gap-2">
              <Input
                id="db-url"
                dir="ltr"
                type="password"
                autoComplete="off"
                placeholder="postgresql://…"
                value={value.url}
                onChange={(e) => {
                  test.reset();
                  onChange({ ...value, url: e.target.value });
                }}
                className="flex-1 font-mono text-xs"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8"
                disabled={!databaseValid(value) || test.isPending}
                onClick={() => test.mutate()}
              >
                {test.isPending ? <Spinner size={14} className="text-current" /> : null}
                {t('db_test')}
              </Button>
            </div>
            {test.data ? (
              <p
                role="status"
                className={cn('flex items-center gap-1.5 text-xs', test.data.ok ? 'text-success' : 'text-destructive')}
              >
                {test.data.ok ? <CheckCircle className="size-3.5" /> : <WarningCircle className="size-3.5" />}
                {test.data.ok
                  ? t('db_ok', { version: test.data.version ?? '' })
                  : t('db_failed', { error: test.data.error ?? '' })}
              </p>
            ) : null}
          </div>
          <p className="text-xs text-foreground-subtle">{t('db_connector_hint')}</p>
        </div>
      )}
    </fieldset>
  );
}
