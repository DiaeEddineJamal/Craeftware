/*
 * The new client wizard (BRIEF §4.1, PLAN-phase-5 §3): name, stacks, modules, brand, languages,
 * personal data, generate. Only what exists can be chosen (DECISIONS.md D46, D47). Generating
 * follows the server's job: its output, the border beam while it runs.
 */
import { Check, FileArrowUp } from '@phosphor-icons/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { BorderBeam } from 'border-beam';
import { useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@frescokit/ui/button';
import { Input } from '@frescokit/ui/input';
import { Label } from '@frescokit/ui/label';
import { Checkbox } from '@frescokit/ui/motion/checkbox';
import { RadioGroup, RadioGroupItem } from '@frescokit/ui/motion/radio';
import {
  Stepper,
  StepperIndicator,
  StepperItem,
  StepperNav,
  StepperSeparator,
  StepperTitle,
  StepperTrigger,
} from '@frescokit/ui/reui/stepper';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@frescokit/ui/select';
import { toast } from '@frescokit/ui/toast';
import { useTheme } from '@frescokit/ui/theme/theme';
import { api, errorKey, useSession } from '@/api';
import { useI18n } from '@/i18n/i18n';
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
      if (!out.font && /font|family/.test(name) && !HEX.test(value) && !/^\d/.test(value)) out.font = value;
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
  const [modules, setModules] = useState<Module[]>(['news', 'contact']);
  const [primary, setPrimary] = useState('#2563eb');
  const [font, setFont] = useState('');
  const [logo, setLogo] = useState('');
  const [locales, setLocales] = useState<Locale[]>(['fr', 'en', 'ar']);
  const [defaultLocale, setDefaultLocale] = useState<Locale>(locale);
  const [address, setAddress] = useState('');
  const [email, setEmail] = useState('');
  const [install, setInstall] = useState(true);
  const [lines, setLines] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const logEnd = useRef<HTMLLIElement>(null);

  const folder = `${session.data?.projectsDir ?? ''}/${slug(name)}`.replace(/\\/g, '/');
  const valid: Record<number, boolean> = {
    1: !!name.trim(),
    2: true,
    3: true,
    4: HEX.test(primary) && (!logo || /^(https?:\/\/|\/)\S+$/.test(logo)),
    5: locales.length > 0 && locales.includes(defaultLocale),
    6: !!address.trim() && EMAIL.test(email),
  };
  const ready = Object.values(valid).every(Boolean);

  useEffect(() => logEnd.current?.scrollIntoView({ block: 'nearest' }), [lines]);

  const generate = useMutation({
    mutationFn: () =>
      api<{ job: string }>('/api/projects/new', {
        body: {
          site: {
            name: name.trim(),
            locales,
            defaultLocale,
            modules,
            brand: { primary, font: font.trim() || undefined, logo: logo.trim() || undefined },
            privacy: { address: address.trim(), email: email.trim() },
          },
          frontend,
          install,
        },
      }),
    onSuccess: ({ job }) => {
      setLines([]);
      setRunning(true);
      const events = new EventSource(`/api/jobs/${job}/events`);
      events.onmessage = (m) => {
        const e = JSON.parse(m.data);
        if (e.type === 'line') setLines((l) => [...l, e.text]);
        else {
          events.close();
          setRunning(false);
          void qc.invalidateQueries({ queryKey: ['projects'] });
          if (e.type === 'done') {
            toast.success(t('generated', { name: name.trim() }));
            // TODO(frescokit): open the new project's workspace once it exists (PLAN-phase-5 step 7)
            navigate('/');
          } else {
            setLines((l) => [...l, e.error]);
            toast.error(t('generate_failed'));
          }
        }
      };
    },
  });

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

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-6">
      <header>
        <h1 className="text-xl font-semibold">{t('wizard_title')}</h1>
        <p className="text-sm text-muted-foreground">{t('wizard_lead')}</p>
      </header>
      <Stepper
        value={step}
        onValueChange={setStep}
        indicators={{ completed: <Check className="size-3.5" weight="bold" /> }}
      >
        <StepperNav className="flex-wrap gap-y-2">
          {STEPS.map((key, i) => (
            <StepperItem
              key={key}
              step={i + 1}
              completed={i + 1 < step && valid[i + 1] !== false}
              disabled={running || STEPS.slice(0, i).some((_, j) => valid[j + 1] === false)}
              className="relative flex-1 items-start"
            >
              <StepperTrigger className="flex flex-col items-start gap-2">
                <StepperIndicator className="size-6 text-xs">{i + 1}</StepperIndicator>
                <StepperTitle className="text-xs">{t(key)}</StepperTitle>
              </StepperTrigger>
              {i < STEPS.length - 1 ? <StepperSeparator className="absolute top-3 start-8 end-1 h-px" /> : null}
            </StepperItem>
          ))}
        </StepperNav>
      </Stepper>

      <section className="flex flex-col gap-4 rounded-lg border p-5" aria-label={t(STEPS[step - 1]!)}>
        {step === 1 ? (
          <div className="grid gap-1.5">
            <Label htmlFor="client-name">{t('client_name')}</Label>
            <Input id="client-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Motors" />
            {name.trim() ? (
              <p className="text-xs text-muted-foreground" dir="ltr">
                {t('client_folder', { folder })}
              </p>
            ) : null}
          </div>
        ) : step === 2 ? (
          <div className="grid gap-6 sm:grid-cols-2">
            <fieldset className="grid gap-2">
              <legend className="mb-2 text-sm font-medium">{t('backend')}</legend>
              <RadioGroup value="express" aria-label={t('backend')}>
                <RadioGroupItem value="express" label="Express" />
                <RadioGroupItem value="nest" label="Nest" description={t('later_phase')} disabled />
                <RadioGroupItem value="spring" label="Spring Boot" description={t('later_phase')} disabled />
              </RadioGroup>
            </fieldset>
            <fieldset className="grid gap-2">
              <legend className="mb-2 text-sm font-medium">{t('frontend')}</legend>
              <RadioGroup value={frontend} onValueChange={(v) => setFrontend(v as Frontend)} aria-label={t('frontend')}>
                <RadioGroupItem value="by-hand" label={t('fe_by_hand')} />
                <RadioGroupItem value="nextjs" label="Next.js" />
                <RadioGroupItem value="react" label="React" />
                <RadioGroupItem value="html" label="HTML" />
              </RadioGroup>
              <p className="text-xs text-muted-foreground">{t('frontend_lead')}</p>
            </fieldset>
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
              <Input id="font" value={font} onChange={(e) => setFont(e.target.value)} placeholder="Inter" />
              <p className="text-xs text-muted-foreground">{t('font_lead')}</p>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="logo">{t('logo_url')}</Label>
              <Input
                id="logo"
                dir="ltr"
                value={logo}
                onChange={(e) => setLogo(e.target.value)}
                placeholder="https://…"
              />
            </div>
            <label className="inline-flex w-fit cursor-pointer items-center gap-2 text-sm text-primary hover:underline">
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
              <Select id="default-locale" value={defaultLocale} onValueChange={(v) => setDefaultLocale(v as Locale)}>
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
            <BorderBeam size="md" colorVariant="mono" theme={dark ? 'dark' : 'light'} active={running && !reduce}>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg border bg-card p-4 text-sm">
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
            {generate.error ? <p className="text-sm text-destructive">{t(errorKey(generate.error))}</p> : null}
            {lines.length ? (
              <ol
                className="max-h-64 overflow-auto rounded-md bg-muted p-3 font-mono text-xs"
                dir="ltr"
                aria-live="polite"
              >
                {lines.map((l, i) => (
                  <li key={i} className="whitespace-pre-wrap">
                    {l}
                  </li>
                ))}
                <li ref={logEnd} aria-hidden />
              </ol>
            ) : null}
          </div>
        )}
      </section>

      <footer className="flex justify-between gap-2">
        <Button variant="outline" disabled={step === 1 || running} onClick={() => setStep(step - 1)}>
          {t('back')}
        </Button>
        {step < STEPS.length ? (
          <Button disabled={!valid[step]} onClick={() => setStep(step + 1)}>
            {t('next')}
          </Button>
        ) : (
          <Button disabled={!ready || running || generate.isPending} onClick={() => generate.mutate()}>
            {running ? t('generating') : t('generate')}
          </Button>
        )}
      </footer>
    </main>
  );
}
