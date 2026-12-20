/*
 * The Atelier's place in the platform (DECISIONS.md D115): its own entry in the sidebar. Opening it
 * goes back to the last project worked on, or asks which one; a switcher in its breadcrumb changes
 * project. A project's page has one way in, its Atelier button.
 */
import { CaretUpDown, FolderPlus, PaintBrushBroad } from '@phosphor-icons/react';
import { Link, Navigate, useNavigate } from 'react-router';
import { buttonClass } from '@frescokit/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@frescokit/ui/dropdown-menu';
import { EmptyState } from '@frescokit/ui/empty-state';
import { Loader } from '@frescokit/ui/loader';
import { PageHeader } from '@frescokit/ui/page-header';
import { useProjects } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { Monogram } from '@/Monogram';

const LAST = 'fk-atelier-project';

/** The project worked on last in the Atelier, remembered for next time. */
export const rememberAtelierProject = (id: string) => localStorage.setItem(LAST, id);

/** The project in the Atelier's breadcrumb: its name, and a menu of the others. */
export function ProjectSwitcher({ id, name }: { id: string; name: string }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const projects = useProjects();
  const others = (projects.data ?? []).filter((p) => p.found);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger>
        <button
          type="button"
          aria-label={t('atelier_switch', { name })}
          className="-mx-1.5 inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
        >
          <Monogram name={name} />
          {name}
          <CaretUpDown aria-hidden className="size-3.5 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {others.map((p) => (
          <DropdownMenuItem key={p.id} onSelect={() => navigate(`/atelier/${p.id}`)}>
            <Monogram name={p.name} />
            <span className={p.id === id ? 'font-medium' : undefined}>{p.name}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** /atelier: the last project, or the choice of one. */
export function AtelierHome() {
  const { t } = useI18n();
  const projects = useProjects();
  if (projects.isPending) return <Loader className="py-24" />;
  const found = (projects.data ?? []).filter((p) => p.found);
  const last = localStorage.getItem(LAST);
  if (last && found.some((p) => p.id === last)) return <Navigate to={`/atelier/${last}`} replace />;
  if (found.length === 1) return <Navigate to={`/atelier/${found[0]!.id}`} replace />;
  return (
    <>
      <PageHeader title={t('ai_page_title')} />
      <main className="mx-auto w-full max-w-3xl px-6 py-12">
        {found.length ? (
          <div className="grid gap-6">
            <div className="grid gap-1.5">
              <h2 className="text-xl font-medium tracking-tight">{t('atelier_pick_title')}</h2>
              <p className="text-muted-foreground">{t('atelier_pick_lead')}</p>
            </div>
            <ul className="grid gap-3 sm:grid-cols-2">
              {found.map((p) => (
                <li key={p.id}>
                  <Link
                    to={`/atelier/${p.id}`}
                    className="flex items-center gap-3 rounded-lg border p-4 transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <Monogram name={p.name} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{p.name}</span>
                      <span className="block truncate font-mono text-xs text-muted-foreground" dir="ltr">
                        {p.path}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <EmptyState
            icon={<PaintBrushBroad />}
            title={t('atelier_none_title')}
            description={t('atelier_none_lead')}
            action={
              <Link to="/new" className={buttonClass('default', 'sm')}>
                <FolderPlus />
                {t('nav_new_client')}
              </Link>
            }
          />
        )}
      </main>
    </>
  );
}
