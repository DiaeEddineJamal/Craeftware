/*
 * A new project starts with a choice (D126, D178): from the Craeftware template (the wizard, NewClient), from
 * scratch, a folder that only Sinopis works on, or one that exists already, imported (Dashboard's dialog). From scratch asks a name and, optionally, a
 * folder (Browse… like the onboarding); without one, a new folder is made in the projects folder.
 */
import { ArrowRight, FolderOpen, FolderSimplePlus, SquaresFour, type Icon } from '@phosphor-icons/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '@craeftware/ui/button';
import { Input } from '@craeftware/ui/input';
import { Label } from '@craeftware/ui/label';
import { Spinner } from '@craeftware/ui/loader';
import { Crumb, PageHeader } from '@craeftware/ui/page-header';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey, PlatformError, projectHome, useSession, type ProjectSummary } from '@/api';
import { browseFolder } from '@/desktop';
import { useI18n } from '@/i18n/i18n';
import { foundAnything, ImportHistoryDialog, scanImport, type ImportScan } from '@/workspace/ImportHistory';
import type { MessageKey } from '@/i18n/messages';
import { slug } from './NewClient';

/**
 * The folder a project from scratch is given from its name (D126): NewClient's slug when the name has Latin
 * letters or digits; otherwise the name's own letters (an Arabic name keeps them), never a shared 'client'.
 * The server makes the same folder (folderName in server/app.ts).
 */
export const scratchFolder = (name: string) =>
  slug(name) !== 'client' || /client/i.test(name)
    ? slug(name)
    : name
        .normalize('NFC')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}-]+/gu, '-')
        .replace(/^-+|-+$/g, '') || 'project';

function Choice({
  to,
  state,
  icon: Glyph,
  title,
  lead,
}: {
  to: string;
  state?: object;
  icon: Icon;
  title: MessageKey;
  lead: MessageKey;
}) {
  const { t } = useI18n();
  return (
    <Link
      to={to}
      state={state}
      className="group flex h-full flex-col gap-3 rounded-xl border bg-card p-5 outline-none transition-colors duration-100 hover:border-border-strong focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex size-9 items-center justify-center rounded-lg border bg-background-subtle text-muted-foreground group-hover:text-foreground">
        <Glyph aria-hidden className="size-5" />
      </span>
      <span className="text-[0.9375rem] font-medium text-balance">
        {t(title)}
        <ArrowRight aria-hidden className="ms-1.5 inline size-3.5 text-foreground-subtle rtl:-scale-x-100" />
      </span>
      <span className="text-sm text-muted-foreground">{t(lead)}</span>
    </Link>
  );
}

/** The choice screen: the template or from scratch. */
export function NewProject() {
  const { t } = useI18n();
  return (
    <>
      <PageHeader
        crumbs={
          <Crumb>
            <Link to="/">{t('clients_title')}</Link>
          </Crumb>
        }
        title={t('new_title')}
      />
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6 md:px-6 md:py-10">
        <p className="text-sm text-muted-foreground">{t('new_choice_lead')}</p>
        <ul className="grid gap-3 sm:grid-cols-3">
          <li>
            <Choice to="/new/template" icon={SquaresFour} title="new_from_template" lead="new_from_template_lead" />
          </li>
          <li>
            <Choice to="/new/scratch" icon={FolderSimplePlus} title="new_from_scratch" lead="new_from_scratch_lead" />
          </li>
          <li>
            {/* the projects page opens its import dialog */}
            <Choice to="/" state={{ add: true }} icon={FolderOpen} title="add_project" lead="new_import_lead" />
          </li>
        </ul>
      </main>
    </>
  );
}

/** From scratch: a name, and a folder picked or typed (or a new one in the projects folder). */
export function ScratchForm() {
  const { t } = useI18n();
  const session = useSession();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [folder, setFolder] = useState('');
  const [browsing, setBrowsing] = useState(false);
  const folderInput = useRef<HTMLInputElement>(null);
  // an existing folder's earlier AI work, offered before Forge opens (D127)
  const [offer, setOffer] = useState<{ id: string; scan: ImportScan; to: string } | null>(null);
  const sep = session.data?.platform === 'win32' ? '\\' : '/';
  const projectsDir = (session.data?.projectsDir ?? '').replace(/[\\/]+$/, '');

  const create = useMutation({
    mutationFn: () =>
      api<ProjectSummary>('/api/projects/scratch', {
        body: { name: name.trim(), ...(folder.trim() ? { path: folder.trim() } : {}) },
      }),
    onSuccess: (p) => {
      void qc.invalidateQueries({ queryKey: ['projects'] });
      toast.success(t('scratch_created', { name: p.name }));
      // a new folder has no history; an existing one may
      if (!folder.trim()) return navigate(projectHome(p));
      scanImport(p.id)
        .then((scan) =>
          foundAnything(scan) ? setOffer({ id: p.id, scan, to: projectHome(p) }) : navigate(projectHome(p)),
        )
        .catch(() => navigate(projectHome(p)));
    },
  });
  // the error under the field it is about
  const code = create.error instanceof PlatformError ? create.error.code : null;
  const nameError = code === 'scratch_name' ? t(errorKey(create.error)) : undefined;
  const folderError = create.error && code !== 'scratch_name' ? t(errorKey(create.error)) : undefined;

  const browse = () => {
    setBrowsing(true);
    browseFolder(t('scratch_folder'), folder || projectsDir || undefined)
      .then((f) => {
        if (!f) return;
        setFolder(f);
        // the folder's own name, when none is typed yet
        if (!name.trim())
          setName(
            f
              .replace(/[\\/]+$/, '')
              .split(/[\\/]/)
              .pop() ?? '',
          );
      })
      .catch((e) => {
        // no picker on this system: the folder is typed instead
        if (e instanceof PlatformError && e.code === 'picker_unsupported') folderInput.current?.focus();
        else toast.error(t(errorKey(e)));
      })
      .finally(() => setBrowsing(false));
  };

  return (
    <>
      <PageHeader
        crumbs={
          <>
            <Crumb>
              <Link to="/">{t('clients_title')}</Link>
            </Crumb>
            <Crumb>
              <Link to="/new">{t('new_title')}</Link>
            </Crumb>
          </>
        }
        title={t('new_from_scratch')}
      />
      <main className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 py-6 md:px-6 md:py-10">
        <p className="text-sm text-muted-foreground">{t('new_from_scratch_lead')}</p>
        <form
          className="flex flex-col gap-5 rounded-xl border bg-card p-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) create.mutate();
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="scratch-name">{t('scratch_name')}</Label>
            <Input
              id="scratch-name"
              value={name}
              maxLength={80}
              required
              onChange={(e) => {
                setName(e.target.value);
                create.reset();
              }}
              error={nameError}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="scratch-folder">{t('scratch_folder')}</Label>
            <div className="flex items-start gap-2">
              <Input
                id="scratch-folder"
                ref={folderInput}
                dir="ltr"
                className="flex-1"
                inputClassName="font-mono"
                value={folder}
                onChange={(e) => {
                  setFolder(e.target.value);
                  create.reset();
                }}
                error={folderError}
              />
              <Button type="button" variant="outline" size="sm" className="h-8" disabled={browsing} onClick={browse}>
                {browsing ? <Spinner size={14} /> : <FolderOpen />}
                {t('browse')}
              </Button>
            </div>
            {name.trim() && !folder.trim() && projectsDir ? (
              <p className="text-xs text-muted-foreground">
                {t('scratch_folder_new', { path: '' })}
                <span className="font-mono break-all" dir="ltr">
                  {`${projectsDir}${sep}${scratchFolder(name.trim())}`}
                </span>
              </p>
            ) : null}
            <p className="text-xs text-foreground-subtle">{t('scratch_folder_hint')}</p>
          </div>
          <div className="flex justify-end">
            <Button type="submit" disabled={create.isPending || !name.trim()}>
              {create.isPending ? <Spinner size={14} className="text-current" /> : null}
              {t('scratch_create')}
            </Button>
          </div>
        </form>
      </main>
      {offer ? (
        <ImportHistoryDialog
          projectId={offer.id}
          scan={offer.scan}
          open
          onClose={() => {
            setOffer(null);
            navigate(offer.to);
          }}
        />
      ) : null}
    </>
  );
}
