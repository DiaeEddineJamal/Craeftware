/*
 * The Brand tab (DECISIONS.md D167): the client's identity, set by our team without writing code or asking an
 * AI. The form edits custom/brand.json as a whole; beside it, the back office's own screens show the result at
 * each change. A save is refused, never forced, when something is wrong or when the file changed meanwhile.
 */
import { ArrowSquareOut, WarningCircle } from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  BRAND_ASSET_PATHS,
  BRAND_ASSETS,
  BRAND_TEXT_MAX,
  brandAssetName,
  brandProblem,
  checkBrandAsset,
  mergeBrand,
  parseBrandFile,
  woff2Info,
  type BrandAssetKind,
  type BrandFile,
  type BrandProblem,
  type UiText,
} from '@frescokit/schema';
import { Button } from '@frescokit/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@frescokit/ui/dialog';
import { cn } from '@frescokit/ui/lib/utils';
import { Spinner } from '@frescokit/ui/loader';
import { Segmented } from '@frescokit/ui/segmented';
import { useTheme } from '@frescokit/ui/theme/theme';
import { api, errorKey, PlatformError, uploadBytes } from '@/api';
import { textIn, useI18n } from '@/i18n/i18n';
import type { UiLocale } from '@/i18n/messages';
import { useInstall, working, type InstallStatus } from '@/screens/Install';
import type { RunStatus } from '@/workspace/BackOffice';
import type { PreviewState, PreviewView } from '../../../preview/protocol';
import { AssetField } from './AssetField';
import { BrandProvider, fieldId, useFieldName, type BrandState, type Pending } from './context';
import {
  ColourField,
  FontField,
  LanguageChoice,
  LineField,
  RadiusField,
  Section,
  TextField,
  ThemeField,
} from './Fields';
import { MenuEditor } from './MenuEditor';
import {
  changedFields,
  effective,
  fieldOf,
  opened,
  previewLook,
  problemsOf,
  put,
  rebase,
  setField,
  setText,
  valueAt,
  type Field,
  type Identity,
} from './model';
import { Preview } from './Preview';
import { UnsavedGuard, useSaveShortcut } from './Unsaved';

const path = (id: string) => `/api/projects/${id}/identity`;

export default function BrandTab({ projectId }: { projectId: string }) {
  const { t, locale } = useI18n();
  const q = useQuery({
    queryKey: ['identity', projectId],
    queryFn: () => api<Identity>(path(projectId)),
    // someone else may have changed the file meanwhile: looked at again each time one comes back to it
    staleTime: 0,
    refetchOnWindowFocus: 'always',
  });
  if (q.data) return <Editor key={projectId} projectId={projectId} identity={q.data} />;
  if (q.error)
    return (
      <div className="mx-auto grid w-full max-w-lg justify-items-center gap-3 p-6 py-16 text-center" role="alert">
        <p className="text-sm">{t(errorKey(q.error))}</p>
        {((q.error as PlatformError).details?.problems as BrandProblem[] | undefined)?.map((p) => (
          <p key={p.code} className="text-sm text-muted-foreground">
            {p.message[locale]}
          </p>
        ))}
        <Button size="sm" variant="outline" onClick={() => void q.refetch()}>
          {t('retry')}
        </Button>
      </div>
    );
  return (
    <div className="@container flex flex-1 flex-col" role="status" aria-label={t('loading')}>
      <div className="grid flex-1 @min-[45rem]:grid-cols-[20rem_minmax(0,1fr)] @min-[60rem]:grid-cols-[26rem_minmax(0,1fr)]">
        <div className="grid content-start gap-6 p-6 @min-[45rem]:border-e">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="grid gap-2">
              <span className="h-4 w-24 rounded bg-muted" />
              <span className="h-8 rounded-md bg-muted" />
            </div>
          ))}
        </div>
        <div className="bg-background-subtle p-6 @max-[45rem]:hidden">
          <div className="h-full min-h-96 rounded-lg border bg-background" />
        </div>
      </div>
    </div>
  );
}

const SECTIONS = {
  look: ['logoDark', 'favicon', 'radius', 'theme'],
  signin: ['signIn.title', 'signIn.text', 'signIn.image'],
  menu: ['menu'],
  email: ['email.senderName', 'email.logo', 'email.footer'],
} as const satisfies Record<string, readonly Field[]>;
type SectionKey = keyof typeof SECTIONS;
const VIEW: Partial<Record<SectionKey, PreviewView>> = { signin: 'sign-in', menu: 'office', email: 'email' };

/** The file is there, and can't be read. */
const isBroken = (i: Identity) => i.file === null && i.problems.some((p) => p.code === 'not_json');

type Loaded = { version: string; file: BrandFile };
let made = 0;

function Editor({ projectId, identity }: { projectId: string; identity: Identity }) {
  const { t, locale } = useI18n();
  const { dark } = useTheme();
  const nameOf = useFieldName();
  const qc = useQueryClient();
  const { base } = identity;
  const load = useCallback((i: Identity): Loaded => ({ version: i.version, file: opened(i.file, i.base) }), []);

  const [loaded, setLoaded] = useState(() => load(identity));
  const [draft, setDraft] = useState(loaded.file);
  const [seen, setSeen] = useState(identity);
  /** The file as someone else left it while there are changes here: to choose between the two. */
  const [theirs, setTheirs] = useState<Identity | null>(null);
  const [asking, setAsking] = useState(false);
  const [refused, setRefused] = useState<BrandProblem[]>([]);
  const [failure, setFailure] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<'saved' | 'reloaded' | null>(null);
  const [pending, setPending] = useState<ReadonlyMap<string, Pending>>(new Map());
  const [open, setOpen] = useState<ReadonlySet<SectionKey>>(new Set());
  const [lang, setLang] = useState<UiLocale>(locale);
  const [panel, setPanel] = useState<UiText>({});
  const [pane, setPane] = useState<'form' | 'preview'>('form');
  const [view, setView] = useState<PreviewView>('sign-in');
  const [menuOpen, setMenuOpen] = useState(false);
  const starting = effective(draft, base, 'theme') as 'light' | 'dark' | 'system' | undefined;
  const [theme, setTheme] = useState<'light' | 'dark'>(
    starting === 'light' || starting === 'dark' ? starting : dark ? 'dark' : 'light',
  );
  const broken = isBroken(identity);
  const [replacing, setReplacing] = useState(false);
  const [typing, setTyping] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState(false);
  // the keyboard goes to the form when the button it was on leaves
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (replacing) form.current?.focus();
  }, [replacing]);
  useEffect(() => {
    if (!discarding) return;
    const at = form.current;
    return () => {
      setTimeout(() => {
        // the dialog gave the focus back to its button, unless that one is gone with the changes
        if (document.activeElement === document.body) at?.focus();
      });
    };
  }, [discarding]);
  const locked = broken && !replacing;

  const changed = useMemo(() => changedFields(draft, loaded.file), [draft, loaded.file]);
  const dirty = changed.length > 0 || (broken && replacing);

  // what was read again (compared once, when it comes: a save is known here before its answer is there): the same file, someone else's change taken as it is, or one to choose about
  if (identity !== seen) {
    setSeen(identity);
    if (identity.version !== loaded.version && !saving) {
      if (dirty) setTheirs(identity);
      else {
        setLoaded(load(identity));
        setDraft(load(identity).file);
        setNote('reloaded');
      }
    } else if (identity.version === loaded.version) setTheirs(null);
  }

  // a file left behind frees its place in memory with the page
  const urls = useRef(new Set<string>());
  useEffect(() => {
    const all = urls.current;
    return () => all.forEach((u) => URL.revokeObjectURL(u));
  }, []);
  // a file dropped beside its place must not open in the window, over what is being written
  useEffect(() => {
    const stop = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    };
    window.addEventListener('dragover', stop);
    window.addEventListener('drop', stop);
    return () => {
      window.removeEventListener('dragover', stop);
      window.removeEventListener('drop', stop);
    };
  }, []);

  const menuKeys = useMemo(() => (identity.menu.length ? identity.menu.map((m) => m.key) : undefined), [identity.menu]);
  const url = useCallback(
    (address: string) => {
      const own = pending.get(address);
      if (own) return own.url;
      const name = brandAssetName(address);
      return name ? `${path(projectId)}/assets/${encodeURIComponent(name)}` : null;
    },
    [pending, projectId],
  );

  const edit = (field: Field, next: (f: BrandFile) => BrandFile) => {
    setDraft(next);
    setNote(null);
    setFailure(null);
    // what was wrong with it was about another value
    setRefused((list) => list.filter((p) => fieldOf(p) !== field));
  };
  const o = { base, saved: loaded.file, known: identity.known };
  const live = useMemo(() => parseBrandFile(draft, { menuKeys }).problems, [draft, menuKeys]);
  /** The files as they are on disk, said at their field while it still names them. */
  const onDisk = [
    ...identity.problems.filter((p) => valueAt(draft, p.path) !== undefined),
    ...identity.baseProblems.filter((p) => valueAt(draft, p.path) === undefined),
  ].filter((p) => {
    const from = valueAt(draft, p.path) === undefined ? base : (identity.file ?? {});
    return (
      Object.values(BRAND_ASSET_PATHS).includes(p.path) &&
      effective(draft, base, p.path as Field) === valueAt(from, p.path)
    );
  });
  const problems = [
    ...new Map([...live, ...refused, ...onDisk].map((p) => [`${p.path} ${p.code}`, p])).values(),
  ].filter((p) => typing === null || p.path !== 'colors.primary');

  const state: BrandState = {
    identity,
    draft,
    typing,
    setTyping,
    saved: loaded.file,
    problems,
    lang,
    setLang,
    set: (f, v) => {
      edit(f, (x) => setField(x, f, v, o));
      if (f === 'theme' && (v === 'light' || v === 'dark')) setTheme(v);
    },
    setText: (f, v) => edit(f, (x) => setText(x, f, lang, v, o)),
    reset: (f) => edit(f, (x) => put(x, f, undefined)),
    async choose(kind, field, file) {
      const { maxBytes } = BRAND_ASSETS[kind];
      const where = BRAND_ASSET_PATHS[kind];
      const refuse = (p: BrandProblem) => setRefused((list) => [...list.filter((x) => fieldOf(x) !== field), p]);
      if (file.size > maxBytes)
        return refuse(brandProblem(where, 'file_too_big', { max: Math.round(maxBytes / 1024) }));
      const bytes = new Uint8Array(await file.arrayBuffer());
      const checked = checkBrandAsset(kind, file.name, bytes, where);
      if ('problem' in checked) return refuse(checked.problem);
      const type = checked.extension === 'svg' ? 'image/svg+xml' : '';
      const own = URL.createObjectURL(new Blob([bytes], { type }));
      urls.current.add(own);
      const address = `/assets/pending-${++made}.${checked.extension}`;
      setPending((m) => new Map(m).set(address, { bytes, name: file.name, url: own }));
      edit(field, (x) => put(x, field, address));
    },
    pending,
    url,
    panel,
  };

  /** Goes to a field: its section open, its language chosen, the caret in it. */
  const [target, setTarget] = useState<{ field: Field } | null>(null);
  const reveal = (p: BrandProblem) => {
    const field = fieldOf(p);
    if (!field) return;
    setTyping(null);
    const section = (Object.keys(SECTIONS) as SectionKey[]).find((k) =>
      (SECTIONS[k] as readonly Field[]).includes(field),
    );
    if (section) setOpen((s) => new Set(s).add(section));
    const last = p.path.split('.').at(-1);
    if (last === 'fr' || last === 'en' || last === 'ar') setLang(last);
    setPane('form');
    setTarget({ field });
  };
  useEffect(() => {
    if (target) document.getElementById(fieldId(target.field))?.focus();
  }, [target]);

  async function save(mine = draft, from = loaded) {
    // what is written over an unreadable file is chosen first: Replace it, or Keep my changes
    if (saving || (locked && from === loaded)) return;
    const wrong = [...parseBrandFile(mine, { menuKeys }).problems];
    if (wrong.length) return reveal(wrong[0]!);
    if (mine === draft && !dirty) return;
    setSaving(true);
    setFailure(null);
    setNote(null);
    // a reading that began before this save would bring the old file back after it
    await qc.cancelQueries({ queryKey: ['identity', projectId] });
    try {
      let body = mine;
      for (const [kind, where] of Object.entries(BRAND_ASSET_PATHS) as [BrandAssetKind, Field][]) {
        const file = pending.get(String(valueAt(body, where) ?? ''));
        if (!file) continue;
        const { address } = await uploadBytes<{ address: string }>(
          `${path(projectId)}/assets/${kind}?name=${encodeURIComponent(file.name)}`,
          file.bytes,
        );
        body = put(body, where, address);
      }
      const now = await api<Identity>(path(projectId), { method: 'PUT', body: { file: body, version: from.version } });
      const next = load(now);
      setLoaded(next);
      // what was typed while it was being saved stays, not saved yet
      setDraft((d) => rebase(d, mine, next.file));
      setTheirs(null);
      setAsking(false);
      setRefused([]);
      setReplacing(false);
      setNote('saved');
      qc.setQueryData(['identity', projectId], now);
      void qc.invalidateQueries({ queryKey: ['brand', projectId] });
      void qc.invalidateQueries({ queryKey: ['run', projectId] });
    } catch (e) {
      const details = e instanceof PlatformError ? e.details : {};
      if (e instanceof PlatformError && e.code === 'identity_changed') {
        setTheirs(details.current as Identity);
        setAsking(true);
      } else {
        const list = (details.problems ?? []) as BrandProblem[];
        setRefused(list);
        setFailure(e);
        if (list[0]) reveal(list[0]);
      }
    } finally {
      setSaving(false);
    }
  }
  useSaveShortcut(() => save());

  const unreadable = !!theirs && isBroken(theirs);
  const keepMine = () => {
    if (!theirs) return;
    // nothing to read in theirs: what was here before stays, with my changes
    const next = unreadable ? { version: theirs.version, file: loaded.file } : load(theirs);
    const mine = rebase(draft, loaded.file, next.file);
    setLoaded(next);
    setDraft(mine);
    setTheirs(null);
    setAsking(false);
    void save(mine, next);
  };
  const takeTheirs = () => {
    const next = theirs ? load(theirs) : loaded;
    setLoaded(next);
    setDraft(next.file);
    if (theirs) qc.setQueryData(['identity', projectId], theirs);
    setTheirs(null);
    setAsking(false);
    setRefused([]);
    setFailure(null);
    setReplacing(false);
    setNote(theirs ? 'reloaded' : null);
  };

  // the client's font is drawn with its weights only when its file has them
  const fontAt = String(effective(draft, base, 'font') ?? '');
  const fontUrl = /\.woff2$/i.test(fontAt) ? url(fontAt) : null;
  const variable = useQuery({
    queryKey: ['identity-font', fontUrl],
    queryFn: async () => !!woff2Info(new Uint8Array(await (await fetch(fontUrl!)).arrayBuffer()))?.variable,
    enabled: !!fontUrl,
    staleTime: Infinity,
  });

  const shown = useMemo(
    () => (typing === null ? draft : put(draft, 'colors.primary', typing || undefined)),
    [draft, typing],
  );
  const brand = mergeBrand(base, parseBrandFile(draft, { menuKeys }).brand).brand;
  const preview = useMemo<PreviewState>(
    () => ({
      ...previewLook({ file: shown, identity, url, variable: !!variable.data }),
      view,
      locale: lang,
      theme,
      menuOpen,
      site: identity.site,
      words: {
        from: textIn('brand_from', lang),
        subject: textIn('brand_subject', lang),
        someone: textIn('brand_someone', lang),
        sender: brand.email?.senderName ?? textIn('brand_sender_server', lang),
        home: textIn('brand_home', lang),
      },
    }),
    [shown, identity, url, variable.data, view, lang, theme, menuOpen, brand.email?.senderName],
  );

  const section = (key: SectionKey, title: string, children: ReactNode) => (
    <div onFocusCapture={() => VIEW[key] && setView(VIEW[key])}>
      <Section
        title={title}
        fields={SECTIONS[key]}
        open={open.has(key)}
        onToggle={() => {
          if (!open.has(key) && VIEW[key]) setView(VIEW[key]);
          setOpen((s) => {
            const n = new Set(s);
            if (!n.delete(key)) n.add(key);
            return n;
          });
        }}
      >
        {children}
      </Section>
    </div>
  );
  const siteDefault = (identity.site?.defaultLocale ?? 'fr') as UiLocale;
  const list = (fields: readonly Field[]) =>
    new Intl.ListFormat(locale, { type: 'conjunction' }).format(fields.map(nameOf));
  const elsewhere = theirs ? changedFields(loaded.file, load(theirs).file) : [];
  const both = elsewhere.filter((f) => changed.includes(f));
  const unread = identity.problems.filter(
    (p) =>
      p.code !== 'not_json' && !Object.values(BRAND_ASSET_PATHS).includes(p.path) && !problemsOf(live, p.path).length,
  );

  return (
    <BrandProvider value={state}>
      <UnsavedGuard dirty={dirty} />
      <div className="@container flex min-w-0 flex-1 flex-col">
        <div className="border-b px-4 py-2 @min-[45rem]:hidden">
          <Segmented
            label={t('brand_pane')}
            value={pane}
            onChange={(v) => setPane(v)}
            options={[
              { value: 'form', label: t('brand_tab_form') },
              { value: 'preview', label: t('brand_preview') },
            ]}
          />
        </div>
        <div className="grid flex-1 @min-[45rem]:grid-cols-[20rem_minmax(0,1fr)] @min-[60rem]:grid-cols-[26rem_minmax(0,1fr)]">
          <div className={cn('min-w-0 @min-[45rem]:border-e', pane !== 'form' && '@max-[45rem]:hidden')}>
            {theirs && !asking ? (
              <Banner
                alert
                action={
                  <Button size="sm" variant="outline" onClick={() => setAsking(true)}>
                    {t('brand_choose_version')}
                  </Button>
                }
              >
                {t('brand_changed_title')}
              </Banner>
            ) : null}
            {broken ? (
              <Banner
                alert
                action={
                  replacing ? null : (
                    <>
                      <Button size="sm" variant="outline" onClick={() => setReplacing(true)}>
                        {t('brand_replace_file')}
                      </Button>
                      <Button size="sm" variant="ghost" asChild>
                        <Link to="?tab=code">{t('brand_open_code')}</Link>
                      </Button>
                    </>
                  )
                }
              >
                {t('brand_bad_json')}
              </Banner>
            ) : null}
            {unread.length ? (
              <Banner>
                {t('brand_left_out')}
                <ul className="mt-1 grid gap-0.5">
                  {unread.map((p) => (
                    <li key={`${p.path}${p.code}`}>
                      <code dir="ltr">{p.path}</code> · {p.message[locale]}
                    </li>
                  ))}
                </ul>
              </Banner>
            ) : null}
            {identity.reading !== 'ok' && !identity.known ? (
              <NotRead projectId={projectId} identity={identity} />
            ) : null}
            {identity.applies ? null : (
              <Banner
                action={
                  <Button size="sm" variant="outline" asChild>
                    <Link to="?tab=upgrades">{t('tab_upgrades')}</Link>
                  </Button>
                }
              >
                {t('brand_old_core')}
              </Banner>
            )}
            <form
              ref={form}
              tabIndex={-1}
              className="outline-none"
              aria-label={t('brand_form')}
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
            >
              <fieldset disabled={locked} className="min-w-0 disabled:opacity-60">
                <section className="grid gap-5 px-4 pt-4 pb-6 md:px-6" aria-label={t('brand_essentials')}>
                  <LineField path="name" label={t('brand_name')} max={BRAND_TEXT_MAX.name} />
                  <AssetField kind="logo" path="logo" label={t('logo')} none={t('brand_logo_none')} well="light" />
                  <ColourField />
                  <FontField />
                </section>
                {section(
                  'look',
                  t('brand_look'),
                  <>
                    <AssetField
                      kind="logoDark"
                      path="logoDark"
                      label={t('brand_logo_dark')}
                      none={t('brand_logo_dark_none')}
                      well="dark"
                    />
                    <AssetField kind="favicon" path="favicon" label={t('brand_icon')} none={t('brand_logo_none')} />
                    <RadiusField />
                    <ThemeField />
                  </>,
                )}
                {section(
                  'signin',
                  t('brand_signin'),
                  <>
                    <LanguageChoice paths={SECTIONS.signin.slice(0, 2)} />
                    <TextField path="signIn.title" label={t('brand_title')} placeholder={brand.name} />
                    <TextField path="signIn.text" label={t('brand_text')} lines placeholder={panel[lang]} />
                    <AssetField
                      kind="signInImage"
                      path="signIn.image"
                      label={t('brand_picture')}
                      none={t('brand_picture_none')}
                    />
                  </>,
                )}
                {section('menu', t('brand_menu'), <MenuEditor />)}
                {section(
                  'email',
                  t('brand_email'),
                  <>
                    <LineField
                      path="email.senderName"
                      label={t('brand_sender')}
                      hint={t('brand_sender_none')}
                      max={BRAND_TEXT_MAX.name}
                    />
                    <AssetField
                      kind="emailLogo"
                      path="email.logo"
                      label={t('brand_email_logo')}
                      none={t('brand_email_logo_none')}
                      well="light"
                    />
                    <LanguageChoice paths={['email.footer']} />
                    <TextField
                      path="email.footer"
                      label={t('brand_footer')}
                      lines
                      placeholder={brand.email?.footer?.[siteDefault]}
                    />
                  </>,
                )}
              </fieldset>
            </form>
          </div>
          <Preview
            state={preview}
            onView={setView}
            onTheme={setTheme}
            onMenu={setMenuOpen}
            onTexts={setPanel}
            language={<LanguageChoice />}
            className={cn(
              'h-[calc(100svh-9.5rem)] @min-[45rem]:sticky @min-[45rem]:top-12 @min-[45rem]:h-[calc(100svh-6.25rem)]',
              pane !== 'preview' && '@max-[45rem]:hidden',
            )}
          />
        </div>
        <SaveBar
          projectId={projectId}
          changedAt={identity.changedAt}
          status={
            saving
              ? t('brand_saving')
              : failure
                ? t(errorKey(failure))
                : changed.length
                  ? t('brand_unsaved_n', { n: changed.length })
                  : dirty
                    ? t('brand_replace_unsaved')
                    : note === 'saved'
                      ? t('brand_saved')
                      : note === 'reloaded'
                        ? t('brand_reloaded')
                        : t('brand_all_saved')
          }
          failed={!saving && !!failure}
          dirty={dirty}
          saving={saving}
          onDiscard={() => setDiscarding(true)}
          onSave={() => void save()}
        />
      </div>
      <AlertDialog open={discarding} onOpenChange={setDiscarding}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('brand_discard_title')}</AlertDialogTitle>
            <AlertDialogDescription>
              {changed.length ? t('brand_discard_text', { fields: list(changed) }) : t('brand_replace_unsaved')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={takeTheirs}>
              {t('brand_discard')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={asking && !!theirs} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('brand_changed_title')}</AlertDialogTitle>
            <AlertDialogDescription>
              {unreadable
                ? t('brand_changed_unreadable')
                : t('brand_changed_text', { fields: elsewhere.length ? list(elsewhere) : 'custom/brand.json' })}
              {both.length && !unreadable ? ` ${t('brand_changed_both', { fields: list(both) })}` : ''}
            </AlertDialogDescription>
            <p className="text-sm text-pretty text-muted-foreground">
              {t(unreadable ? 'brand_changed_unreadable_note' : 'brand_changed_note')}
            </p>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="outline" onClick={takeTheirs}>
              {t('brand_take_theirs')}
            </AlertDialogAction>
            <AlertDialogAction onClick={keepMine}>{t('brand_keep_mine')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </BrandProvider>
  );
}

function Banner({ children, action, alert }: { children: ReactNode; action?: ReactNode; alert?: boolean }) {
  return (
    <div role={alert ? 'alert' : undefined} className="flex gap-2.5 border-b bg-muted/60 px-4 py-3 text-sm md:px-6">
      <WarningCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div className="grid min-w-0 flex-1 gap-2">
        <div className="text-pretty">{children}</div>
        {action ? <div className="flex flex-wrap gap-2">{action}</div> : null}
      </div>
    </div>
  );
}

/** The site definition can't be read: what to do about it, here, without a terminal. */
function NotRead({ projectId, identity }: { projectId: string; identity: Identity }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const again = async () => {
    setReading(true);
    setError(null);
    try {
      qc.setQueryData(['identity', projectId], await api<Identity>(`${path(projectId)}?fresh=1`));
      void qc.invalidateQueries({ queryKey: ['project', projectId] });
    } catch (e) {
      setError(e);
    } finally {
      setReading(false);
    }
  };
  // its progress, Stop and Try again are at the top of the project's page (D169)
  const state = useInstall(projectId).data?.state;
  const installing = working(state);
  const was = useRef(false);
  useEffect(() => {
    if (was.current && state === 'done') void again();
    was.current = installing;
  });
  const install = () =>
    void api<InstallStatus | null>(`/api/projects/${projectId}/install`, { body: {} })
      .then((s) => {
        setError(null);
        qc.setQueryData(['install', projectId], s);
        void qc.invalidateQueries({ queryKey: ['project', projectId] });
      })
      .catch(setError);
  const missing = identity.reading === 'not-installed';
  const busy = installing || reading;
  return (
    <Banner
      action={
        <Button size="sm" variant="outline" disabled={busy} onClick={missing ? install : () => void again()}>
          {busy ? <Spinner size={14} className="text-current" /> : null}
          {busy ? t(installing ? 'brand_installing' : 'loading') : t(missing ? 'brand_install' : 'retry')}
        </Button>
      }
    >
      {t(missing ? 'brand_not_installed' : 'brand_not_readable')}
      {error ? <p className="mt-1 text-destructive">{t(errorKey(error))}</p> : null}
    </Banner>
  );
}

/** Always there, so nothing jumps: what is not saved, and once saved, where it can be seen and when. */
function SaveBar({
  projectId,
  changedAt,
  status,
  failed,
  dirty,
  saving,
  onDiscard,
  onSave,
}: {
  projectId: string;
  changedAt: string | null;
  status: string;
  failed: boolean;
  dirty: boolean;
  saving: boolean;
  onDiscard(): void;
  onSave(): void;
}) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [asked, setAsked] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const key = ['run', projectId];
  const run = useQuery({
    queryKey: key,
    queryFn: () => api<RunStatus>(`/api/projects/${projectId}/run`),
    refetchInterval: (q) => (q.state.data?.state === 'starting' ? 1500 : false),
  });
  const s = run.data;
  // it reads the identity once, when it starts
  const stale = s?.state === 'running' && !!changedAt && !!s.startedAt && changedAt > s.startedAt;
  const restart = () => {
    setAsked(true);
    setError(null);
    void api<RunStatus>(`/api/projects/${projectId}/run?restart=1`, { body: {} })
      .then((r) => qc.setQueryData(key, r))
      .catch(setError);
  };
  const local = error
    ? t(errorKey(error))
    : stale
      ? t('brand_stale')
      : !asked
        ? ''
        : s?.state === 'starting'
          ? t('brand_restarting')
          : s?.state === 'running'
            ? t('brand_restarted')
            : (s?.error ?? '');
  return (
    <div className="sticky bottom-0 z-10 flex min-h-13 flex-wrap items-center gap-x-4 gap-y-2 border-t bg-background px-4 py-2 md:px-6">
      <div className="grid min-w-0 flex-1 basis-64 gap-0.5 text-xs text-pretty text-muted-foreground" role="status">
        <p className={cn('text-pretty', failed && 'text-destructive', dirty && !failed && 'text-foreground')}>
          {status}
        </p>
        {local && !dirty ? <p>{local}</p> : null}
      </div>
      <div className="ms-auto flex flex-wrap items-center gap-2">
        {stale && !dirty ? (
          <Button size="sm" variant="outline" onClick={restart}>
            {t('brand_restart')}
          </Button>
        ) : asked && s?.state === 'running' && s.url && !dirty ? (
          <Button size="sm" variant="outline" asChild>
            <a href={`${s.url}/admin`} target="_blank" rel="noreferrer">
              <ArrowSquareOut />
              {t('bo_open')}
            </a>
          </Button>
        ) : null}
        {dirty ? (
          <Button size="sm" variant="ghost" disabled={saving} onClick={onDiscard}>
            {t('brand_discard')}
          </Button>
        ) : null}
        {/* never disabled for good: a button that goes dark takes the focus with it */}
        <Button
          size="sm"
          aria-disabled={!dirty || saving}
          onClick={onSave}
          className={cn((!dirty || saving) && 'cursor-default bg-muted text-foreground-subtle hover:bg-muted')}
        >
          {saving ? <Spinner size={14} className="text-current" /> : null}
          {t('save')}
        </Button>
      </div>
    </div>
  );
}
