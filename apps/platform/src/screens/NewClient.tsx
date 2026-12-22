/*
 * The new client wizard (BRIEF §4.1, PLAN-phase-5 §3): name, stacks, modules, brand, languages,
 * personal data, generate. Only what exists can be chosen (DECISIONS.md D46, D47). Generating
 * follows the server's job: its output, the border beam while it runs.
 */
import { ArrowLeft, ArrowRight, Check, FileArrowUp } from '@phosphor-icons/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { BorderBeam } from 'border-beam';
import { useReducedMotion } from 'motion/react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { BRAND_FONTS, BRAND_TEXT_MAX, brandFont, checkBrandAsset, type BrandProblem } from '@frescokit/schema';
import { Button } from '@frescokit/ui/button';
import { Input } from '@frescokit/ui/input';
import { Spinner } from '@frescokit/ui/loader';
import { Label } from '@frescokit/ui/label';
import { Crumb, PageHeader } from '@frescokit/ui/page-header';
import { HookRail } from '@frescokit/ui/rare/hook-rail';
import { OrbitList } from '@frescokit/ui/rare/orbit-list';
import { Checkbox } from '@frescokit/ui/motion/checkbox';
import { AttachmentUpload, type AttachmentUploadItem } from '@frescokit/ui/motion/attachment-upload';
import { RadioGroup, RadioGroupItem } from '@frescokit/ui/motion/radio';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@frescokit/ui/select';
import { toast } from '@frescokit/ui/toast';
import { useTheme } from '@frescokit/ui/theme/theme';
import { api, errorKey, PlatformError, useSession } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { DatabaseChoice, databaseBody, databaseValid, type DatabaseValue } from './DatabaseChoice';
import { JobLog, useJob } from '@/jobs';
import { UI_LOCALES, type MessageKey } from '@/i18n/messages';

type Locale = 'fr' | 'en' | 'ar';
type Module = 'news' | 'contact' | 'newsletter';
type Frontend = 'by-hand' | 'nextjs' | 'react' | 'html';

/** Same rule as the CLI's projectName: the folder a name becomes. */
export const slug = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'client';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const HEX = /^#[0-9a-f]{6}$/i;

/** A primary colour and a font from W3C design tokens (or Figma Tokens' older `value`). */
export function readTokens(json: unknown): { primary?: string; font?: string } {
  const out: { primary?: string; font?: string } = {};
  const walk = (node: any, path: string[]) => {
    if (!node || typeof node !== 'object') return;
    const value = node.$value ?? node.value;
    const name = path.join('.').toLowerCase();
    if (typeof value === 'string') {
      if (!out.primary && /primary|brand/.test(name) && HEX.test(value)) out.primary = value.toLowerCase();
      if (!out.font && /font|family/.test(name) && !HEX.test(value) && !/^\d/.test(value))
        // a stack (`Inter, sans-serif`): its first family is the one chosen
        out.font = value
          .split(',')[0]!
          .trim()
          .replace(/^['"]|['"]$/g, '');
      return;
    }
    for (const [k, v] of Object.entries(node)) if (!k.startsWith('$')) walk(v, [...path, k]);
  };
  walk(json, []);
  return out;
}

const STEPS: MessageKey[] = [
  'step_name',
  'step_stacks',
  'step_modules',
  'step_brand',
  'step_languages',
  'step_privacy',
  'step_generate',
];

export function NewClient() {
  const { t, locale } = useI18n();
  const { dark } = useTheme();
  const reduce = useReducedMotion();
  const session = useSession();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [step, setStep] = useState(1);
  const [name, setName] = useState('');
  const [frontend, setFrontend] = useState<Frontend>('by-hand');
  const [backend, setBackend] = useState<'express' | 'nest' | 'spring'>('express');
  const [modules, setModules] = useState<Module[]>(['news', 'contact']);
  const [primary, setPrimary] = useState('#2563eb');
  // one the back office has too (D167); another is for the site alone
  const [font, setFont] = useState(BRAND_FONTS[0]!.name);
  // a logo dropped or browsed (D108): sent with the request, saved in the project's custom/assets
  const [logoItems, setLogoItems] = useState<AttachmentUploadItem[]>([]);
  const [logoFile, setLogoFile] = useState<{ name: string; data: string } | null>(null);
  const [logoReading, setLogoReading] = useState(false);
  const [logoProblem, setLogoProblem] = useState<BrandProblem | null>(null);
  const [locales, setLocales] = useState<Locale[]>(['fr', 'en', 'ar']);
  const [defaultLocale, setDefaultLocale] = useState<Locale>(locale);
  const [address, setAddress] = useState('');
  const [email, setEmail] = useState('');
  const [install, setInstall] = useState(true);
  // where its data lives when it runs here (D117)
  const [database, setDatabase] = useState<DatabaseValue>({ kind: 'local', url: '' });

  const folder = `${session.data?.projectsDir ?? ''}/${slug(name)}`.replace(/\\/g, '/');
  const valid: Record<number, boolean> = {
    1: !!name.trim(),
    2: databaseValid(database),
    3: true,
    4: HEX.test(primary) && !logoReading,
    5: locales.length > 0 && locales.includes(defaultLocale),
    6: !!address.trim() && EMAIL.test(email),
  };
  const ready = Object.values(valid).every(Boolean);

  const { lines, running, follow } = useJob((e) => {
    void qc.invalidateQueries({ queryKey: ['projects'] });
    if (e.type === 'done') {
      toast.success(t('generated', { name: name.trim() }));
      navigate(`/projects/${e.result.id}`);
    } else toast.error(t('generate_failed'));
  });
  const generate = useMutation({
    mutationFn: () =>
      api<{ job: string }>('/api/projects/new', {
        body: {
          site: {
            name: name.trim(),
            locales,
            defaultLocale,
            modules,
            brand: { primary, font: font.trim() || undefined },
            privacy: { address: address.trim(), email: email.trim() },
          },
          frontend,
          backend,
          install,
          database: databaseBody(database),
          logoFile: logoFile ?? undefined,
        },
      }),
    onSuccess: ({ job }) => follow(job),
  });

  /** Checked as the project will check it, before the last step (D167). */
  const onLogo = async (file: File) => {
    setLogoReading(true);
    setLogoProblem(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const checked = checkBrandAsset('logo', file.name, bytes);
      if ('problem' in checked) {
        setLogoProblem(checked.problem);
        setLogoItems([]);
        return setLogoFile(null);
      }
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      setLogoFile({ name: file.name, data: btoa(binary) });
    } finally {
      setLogoReading(false);
    }
  };
  const refused = (generate.error instanceof PlatformError ? generate.error.details.fields : undefined) as
    BrandProblem[] | undefined;

  const toggle = <T,>(list: T[], v: T, on: boolean) => (on ? [...list, v] : list.filter((x) => x !== v));
  const onTokens = async (file: File | undefined) => {
    if (!file) return;
    try {
      const found = readTokens(JSON.parse(await file.text()));
      if (!found.primary) return toast.error(t('tokens_none'));
      setPrimary(found.primary);
      if (found.font) setFont(found.font);
      toast.success(t('tokens_read'));
    } catch {
      toast.error(t('tokens_none'));
    }
  };

  const backendLabel = { express: 'Express', nest: 'Nest', spring: 'Spring Boot' }[backend];
  const frontendLabel = { 'by-hand': t('fe_by_hand'), nextjs: 'Next.js', react: 'React', html: 'HTML' }[frontend];
  // what each step holds, shown under its name once it is filled in: the list doubles as the summary
  const answers: Record<number, React.ReactNode> = {
    1: name.trim() || null,
    2: `${backendLabel} · ${frontendLabel} · ${database.kind === 'local' ? 'PostgreSQL' : database.kind === 'supabase' ? 'Supabase' : 'Neon'}`,
    3: modules.map((m) => t(`mod_${m}`)).join(', ') || '—',
    4: HEX.test(primary) ? (
      <span className="inline-flex items-center gap-1.5" dir="ltr">
        <span aria-hidden className="size-2.5 rounded-[3px]" style={{ background: primary }} />
        {primary}
      </span>
    ) : null,
    5: locales.map((l) => UI_LOCALES.find((x) => x.code === l)!.label).join(', '),
    6: email.trim() || null,
  };
  const reachable = (n: number) => !running && STEPS.slice(0, n - 1).every((_, j) => valid[j + 1] !== false);

  return (
    <>
      <PageHeader
        crumbs={
          <Crumb>
            <Link to="/">{t('clients_title')}</Link>
          </Crumb>
        }
        title={t('wizard_title')}
      />
      <main className="mx-auto grid w-full max-w-5xl items-start gap-6 px-4 py-6 md:grid-cols-[15rem_minmax(0,1fr)] md:gap-10 md:px-6 md:py-10">
        {/* Rare UI's hook sidebar (D101): the rail hooks into the current step; each done step shows its answer */}
        <div className="md:sticky md:top-20">
          <p className="mb-3 ps-5 text-xs text-muted-foreground">{t('wizard_lead')}</p>
          <HookRail
            label={t('wizard_title')}
            active={step - 1}
            onSelect={(i) => setStep(i + 1)}
            items={STEPS.map((key, i) => {
              const n = i + 1;
              const done = n < step && valid[n] !== false;
              return {
                key,
                disabled: !reachable(n),
                label: (
                  <span className="flex items-start gap-2">
                    <span aria-hidden className="mt-0.5 w-3 shrink-0 font-mono text-[10px] text-foreground-subtle">
                      {done ? <Check className="size-3 text-success" weight="bold" /> : n}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block">{t(key)}</span>
                      {done && answers[n] ? (
                        <span className="mt-0.5 block truncate text-xs text-foreground-subtle">{answers[n]}</span>
                      ) : null}
                    </span>
                  </span>
                ),
              };
            })}
          />
        </div>

        {/* not clipped: a list opened inside the card (the default language) must show whole */}
        <section className="min-w-0 rounded-xl border bg-card" aria-labelledby="wizard-step-title">
          <header className="border-b px-5 py-4">
            <p className="font-mono text-[11px] text-foreground-subtle">
              {t('step_of', { n: step, total: STEPS.length })}
            </p>
            <h2 id="wizard-step-title" className="mt-0.5 text-base font-medium">
              {t(STEPS[step - 1]!)}
            </h2>
          </header>
          <div className="flex flex-col gap-4 px-5 py-5">
            {step === 1 ? (
              <div className="grid gap-1.5">
                <Label htmlFor="client-name">{t('client_name')}</Label>
                <Input
                  id="client-name"
                  maxLength={BRAND_TEXT_MAX.name}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Acme Motors"
                />
                {name.trim() ? (
                  <p className="text-xs break-all text-muted-foreground" dir="ltr">
                    {t('client_folder', { folder })}
                  </p>
                ) : null}
              </div>
            ) : step === 2 ? (
              <div className="grid gap-6 sm:grid-cols-2">
                <fieldset className="grid gap-2">
                  <legend className="mb-2 text-sm font-medium">{t('backend')}</legend>
                  <RadioGroup
                    value={backend}
                    onValueChange={(v) => setBackend(v as 'express' | 'nest' | 'spring')}
                    aria-label={t('backend')}
                  >
                    <RadioGroupItem value="express" label="Express" />
                    <RadioGroupItem value="nest" label="Nest" description={t('backend_nest_lead')} />
                    <RadioGroupItem value="spring" label="Spring Boot" description={t('backend_spring_lead')} />
                  </RadioGroup>
                </fieldset>
                <fieldset className="grid gap-2">
                  <legend className="mb-2 text-sm font-medium">{t('frontend')}</legend>
                  <RadioGroup
                    value={frontend}
                    onValueChange={(v) => setFrontend(v as Frontend)}
                    aria-label={t('frontend')}
                  >
                    <RadioGroupItem value="by-hand" label={t('fe_by_hand')} />
                    <RadioGroupItem value="nextjs" label="Next.js" />
                    <RadioGroupItem value="react" label="React" />
                    <RadioGroupItem value="html" label="HTML" />
                  </RadioGroup>
                  <p className="text-xs text-muted-foreground">{t('frontend_lead')}</p>
                </fieldset>
                <div className="sm:col-span-2">
                  <DatabaseChoice value={database} onChange={setDatabase} />
                </div>
              </div>
            ) : step === 3 ? (
              <div className="grid gap-4">
                <p className="text-sm text-muted-foreground">{t('modules_lead')}</p>
                {(['news', 'contact', 'newsletter'] as const).map((m) => (
                  <Checkbox
                    key={m}
                    checked={modules.includes(m)}
                    onCheckedChange={(on) => setModules((x) => toggle(x, m, on))}
                    label={t(`mod_${m}`)}
                    description={t(`mod_${m}_lead`)}
                  />
                ))}
                <div className="rounded-md bg-muted px-3 py-2 text-sm">
                  <p className="font-medium">{t('always_on')}</p>
                  <p className="text-muted-foreground">{t('always_on_list')}</p>
                </div>
              </div>
            ) : step === 4 ? (
              <div className="grid gap-4">
                <div className="grid gap-1.5">
                  <Label htmlFor="primary">{t('primary_colour')}</Label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      aria-label={t('primary_colour')}
                      value={HEX.test(primary) ? primary : '#2563eb'}
                      onChange={(e) => setPrimary(e.target.value)}
                      className="size-8 shrink-0 cursor-pointer rounded-md border bg-transparent"
                    />
                    <Input
                      id="primary"
                      dir="ltr"
                      className="w-32"
                      value={primary}
                      onChange={(e) => setPrimary(e.target.value)}
                    />
                  </div>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="font">{t('font')}</Label>
                  {/* Rare UI's orbit list (D101): turn through the back office's fonts; another one is typed below */}
                  <div className="rounded-lg border bg-background-subtle">
                    <OrbitList
                      aria-label={t('font')}
                      // it moves only when turned: playing by itself would change the chosen font
                      autoPlay={false}
                      className="h-56 text-base"
                      items={BRAND_FONTS.map((f) => ({ id: f.key, label: f.name, meta: null }))}
                      value={Math.max(0, BRAND_FONTS.indexOf(brandFont(font) ?? BRAND_FONTS[0]!))}
                      onValueChange={(i) => setFont(BRAND_FONTS[i]!.name)}
                    />
                  </div>
                  <Input
                    id="font"
                    dir="ltr"
                    value={font}
                    onChange={(e) => setFont(e.target.value)}
                    aria-describedby="font-lead"
                  />
                  <p id="font-lead" className="text-xs text-pretty text-muted-foreground" aria-live="polite">
                    {t(font.trim() && !brandFont(font) ? 'font_site_only' : 'font_lead')}
                  </p>
                </div>
                <div className="grid gap-1.5">
                  <span className="text-sm font-medium">{t('logo')}</span>
                  {/* beUI's attachment upload (D108): drop the logo or browse for it */}
                  <AttachmentUpload
                    accept="image/png,image/jpeg,image/svg+xml,image/webp"
                    multiple={false}
                    maxFiles={1}
                    maxFileSize={1024 * 1024}
                    title={t('logo_drop')}
                    description={t('logo_drop_lead')}
                    labels={{
                      limitTitle: t('logo_added'),
                      limitDescription: t('logo_replace'),
                      attachments: t('logo_file'),
                    }}
                    value={logoItems}
                    onValueChange={(items) => {
                      setLogoItems(items);
                      if (!items.length) setLogoFile(null);
                    }}
                    onFilesAdded={(_items, files) => {
                      if (files[0]) void onLogo(files[0]);
                    }}
                    onFilesRejected={(_files, reason) =>
                      toast.error(t(reason === 'too-large' ? 'logo_too_large' : 'logo_one'))
                    }
                  />
                  {logoProblem ? (
                    <p role="alert" className="text-xs text-destructive">
                      {logoProblem.message[locale]}
                    </p>
                  ) : null}
                </div>
                <label className="inline-flex w-fit cursor-pointer items-center gap-2 text-sm text-primary-ink hover:underline">
                  <FileArrowUp className="size-4" />
                  {t('import_tokens')}
                  <input
                    type="file"
                    accept=".json,application/json"
                    className="sr-only"
                    onChange={(e) => void onTokens(e.target.files?.[0])}
                  />
                </label>
              </div>
            ) : step === 5 ? (
              <div className="grid gap-4">
                <p className="text-sm text-muted-foreground">{t('languages_lead')}</p>
                {UI_LOCALES.map((l) => (
                  <Checkbox
                    key={l.code}
                    checked={locales.includes(l.code)}
                    onCheckedChange={(on) => setLocales((x) => toggle(x, l.code, on))}
                    label={l.label}
                  />
                ))}
                <div className="grid gap-1.5">
                  <Label htmlFor="default-locale">{t('default_language')}</Label>
                  <Select
                    id="default-locale"
                    className="w-48"
                    value={defaultLocale}
                    onValueChange={(v) => setDefaultLocale(v as Locale)}
                  >
                    <SelectTrigger className="w-48">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {UI_LOCALES.filter((l) => locales.includes(l.code)).map((l) => (
                        <SelectItem key={l.code} value={l.code}>
                          {l.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            ) : step === 6 ? (
              <div className="grid gap-4">
                <p className="text-sm text-muted-foreground">{t('privacy_lead')}</p>
                <div className="grid gap-1.5">
                  <Label htmlFor="privacy-address">{t('privacy_address')}</Label>
                  <Input id="privacy-address" value={address} onChange={(e) => setAddress(e.target.value)} />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="privacy-email">{t('privacy_email')}</Label>
                  <Input
                    id="privacy-email"
                    type="email"
                    dir="ltr"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
              </div>
            ) : (
              <div className="grid gap-4">
                {running ? <Generating name={name.trim()} lines={lines} /> : null}
                <BorderBeam size="md" colorVariant="mono" theme={dark ? 'dark' : 'light'} active={running && !reduce}>
                  <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 [&_dd]:break-words gap-y-1 rounded-lg border bg-card p-4 text-sm">
                    <dt className="text-muted-foreground">{t('client_name')}</dt>
                    <dd>{name}</dd>
                    <dt className="text-muted-foreground">{t('step_modules')}</dt>
                    <dd>{modules.map((m) => t(`mod_${m}`)).join(', ') || '—'}</dd>
                    <dt className="text-muted-foreground">{t('step_languages')}</dt>
                    <dd>{locales.map((l) => UI_LOCALES.find((x) => x.code === l)!.label).join(', ')}</dd>
                    <dt className="text-muted-foreground">{t('primary_colour')}</dt>
                    <dd className="flex items-center gap-2" dir="ltr">
                      <span aria-hidden className="size-3 rounded-sm" style={{ background: primary }} />
                      {primary}
                    </dd>
                  </dl>
                </BorderBeam>
                <Checkbox checked={install} onCheckedChange={setInstall} label={t('install_too')} disabled={running} />
                {generate.error ? (
                  <div role="alert" className="grid gap-1 text-sm text-destructive">
                    <p>{t(errorKey(generate.error))}</p>
                    {refused?.map((p) => (
                      <p key={`${p.path}${p.code}`}>
                        {t(p.path === 'name' ? 'client_name' : p.path === 'logo' ? 'logo' : 'primary_colour')} ·{' '}
                        {p.message[locale]}
                      </p>
                    ))}
                  </div>
                ) : null}
                <JobLog lines={lines} />
              </div>
            )}
          </div>
          <footer className="flex items-center justify-between gap-2 rounded-b-xl border-t bg-background-subtle/40 px-5 py-3">
            {step > 1 ? (
              <Button variant="ghost" size="sm" disabled={running} onClick={() => setStep(step - 1)}>
                <ArrowLeft className="rtl:-scale-x-100" />
                {t('back')}
              </Button>
            ) : (
              <span />
            )}
            {step < STEPS.length ? (
              <Button size="sm" disabled={!valid[step]} onClick={() => setStep(step + 1)}>
                {t('next')}
                <ArrowRight className="rtl:-scale-x-100" />
              </Button>
            ) : (
              <Button size="sm" disabled={!ready || running || generate.isPending} onClick={() => generate.mutate()}>
                {running ? (
                  <>
                    <Spinner size={14} className="text-current" />
                    {t('generating')}
                  </>
                ) : (
                  t('generate')
                )}
              </Button>
            )}
          </footer>
        </section>
      </main>
    </>
  );
}

/** While the project generates (D108): what is happening, said plainly, with the time it has taken. */
function Generating({ name, lines }: { name: string; lines: string[] }) {
  const { t, locale } = useI18n();
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const now = [...lines].reverse().find((l) => l.trim()) ?? t('generating_start');
  const unit = (n: number, u: 'second' | 'minute') =>
    new Intl.NumberFormat(locale, { style: 'unit', unit: u, unitDisplay: 'narrow' }).format(n);
  const time =
    seconds < 60
      ? unit(seconds, 'second')
      : `${unit(Math.floor(seconds / 60), 'minute')} ${unit(seconds % 60, 'second')}`;
  return (
    <div role="status" aria-live="polite" className="flex items-start gap-3 rounded-lg border bg-background-subtle p-4">
      <Spinner size={20} className="mt-0.5 text-primary" />
      <div className="grid min-w-0 flex-1 gap-1">
        <p className="flex items-baseline justify-between gap-3 font-medium">
          <span className="truncate">{t('generating_title', { name })}</span>
          <span className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground">{time}</span>
        </p>
        <p className="text-sm text-muted-foreground">{t('generating_lead')}</p>
        <p className="truncate font-mono text-xs text-foreground-subtle" dir="ltr">
          {now}
        </p>
      </div>
    </div>
  );
}
