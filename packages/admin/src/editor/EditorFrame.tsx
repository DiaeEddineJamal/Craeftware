/*
 * The controls every editor shares, always in the same place.
 *
 * Wide: the page header ends with Preview, "…", Save and Publish (the one primary action); a thin
 * bar under it holds the content language and where the document is. On a phone, Save and Publish
 * sit in a bar at the bottom, under the thumb, and the rest in the header. What can't be undone
 * in one gesture (discard, take off the site, delete) is in the "…" menu, never beside Save.
 */
import {
  ArrowCounterClockwise,
  ArrowSquareOut,
  ArrowUUpLeft,
  ClockCounterClockwise,
  DotsThree,
  Eye,
  EyeSlash,
  Trash,
  WarningCircle,
} from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';
import type { Locale } from '@craeftware/schema';
import { PageActions } from '@/app/crumbs';
import { timeAgo } from '@/app/format';
import { useI18n } from '@/i18n/i18n';
import { Button } from '@craeftware/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@craeftware/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@craeftware/ui/dropdown-menu';
import { useIsMobile } from '@craeftware/ui/hooks/use-mobile';
import { useChanges, type Named } from './changes';
import { LanguageTabs, UnsavedGuard, useSaveShortcut } from './editing';
import { StatusMark, useStateLabel, useWhen } from './status';
import type { LanguageCount } from './translations';
import type { Draft } from './useDraft';

export type MenuAction = { key: string; label: string; icon: ReactNode; onSelect(): void; destructive?: boolean };
type Confirm = { title: string; text: string; action: string; run(): void };

/** The height of the thin bar, for what sticks under it: header 3rem + bar 2.75rem. */
export const UNDER_BARS = 'top-[5.75rem]';

export function EditorFrame({
  draft,
  name,
  named,
  always,
  languages,
  start,
  end,
  problem,
  isNew,
  preview,
  viewUrl,
  onHistory,
  onReset,
  actions = [],
  onDelete,
  discardText,
}: {
  draft: Draft;
  /** The document's title, for the questions. */
  name: string;
  /** Names its fields, to say what someone else changed. */
  named: Named;
  /** A page or a settings group: always online, so it can't be taken off. */
  always?: boolean;
  languages?: {
    locales: Locale[];
    value: string;
    onChange(code: string): void;
    states?: Record<string, LanguageCount>;
  };
  /** The thin bar's own content, before and after the language. */
  start?: ReactNode;
  end?: ReactNode;
  /** Why it can't be saved now (an address already used). */
  problem?: string | null;
  isNew?: boolean;
  preview?: { open: boolean; toggle(): void };
  /** The document on the site; none while it isn't there. */
  viewUrl?: string | null;
  onHistory?(): void;
  onReset?(): void;
  actions?: MenuAction[];
  onDelete?(): void;
  discardText?: string;
}) {
  const { t, locale: ui } = useI18n();
  const mobile = useIsMobile();
  const stateLabel = useStateLabel();
  const when = useWhen();
  const words = useChanges(named);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const { dirty, busy, status, conflict } = draft;
  const pending = status.state !== 'published';
  useSaveShortcut(() => (problem ? null : isNew ? draft.save({ quiet: true }) : draft.save()));

  const menu: (MenuAction | null)[] = [
    viewUrl
      ? {
          key: 'view',
          label: t('view_on_site'),
          icon: <ArrowSquareOut />,
          onSelect: () => window.open(viewUrl, '_blank', 'noopener,noreferrer'),
        }
      : null,
    onHistory ? { key: 'history', label: t('history'), icon: <ClockCounterClockwise />, onSelect: onHistory } : null,
    ...actions,
  ];
  const strong: (MenuAction | null)[] = [
    draft.discard && (dirty || status.state === 'changed') && !isNew
      ? {
          key: 'discard',
          label: t('discard_draft'),
          icon: <ArrowUUpLeft />,
          onSelect: () =>
            setConfirm({
              title: t('discard_title'),
              text: status.state === 'changed' ? (discardText ?? t('discard_text')) : t('discard_unsaved_text'),
              action: t('discard_draft'),
              run: () => void draft.discard!(),
            }),
        }
      : null,
    onReset
      ? {
          key: 'reset',
          label: t('reset_design'),
          icon: <ArrowCounterClockwise />,
          onSelect: () =>
            setConfirm({ title: t('reset_design'), text: t('reset_text'), action: t('reset_design'), run: onReset }),
        }
      : null,
    draft.unpublish && !always && (status.state === 'published' || status.state === 'changed')
      ? {
          key: 'unpublish',
          label: t('unpublish'),
          icon: <EyeSlash />,
          onSelect: () =>
            setConfirm({
              title: t('unpublish_title', { name }),
              text: t('unpublish_text'),
              action: t('unpublish'),
              run: () => void draft.unpublish!(),
            }),
        }
      : null,
    onDelete
      ? {
          key: 'delete',
          label: t('delete'),
          icon: <Trash />,
          destructive: true,
          onSelect: () =>
            setConfirm({
              title: t('delete_title', { name }),
              text: t('delete_text'),
              action: t('delete'),
              run: onDelete,
            }),
        }
      : null,
  ];
  const items = menu.filter((x) => x !== null);
  const strongItems = strong.filter((x) => x !== null);

  const statusLine = (
    <p className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground" aria-live="polite">
      {dirty ? (
        <span aria-hidden className="size-2 shrink-0 rounded-full bg-primary" />
      ) : (
        <StatusMark state={status.state} />
      )}
      <span className="shrink-0 font-medium text-foreground">
        {dirty ? t('unsaved') : isNew ? t('state_draft') : stateLabel(status, always)}
      </span>
      {dirty || !status.updatedAt ? null : <span className="truncate">{when(status)}</span>}
    </p>
  );
  const buttons = (
    <>
      <Button
        variant="outline"
        size={mobile ? 'lg' : 'sm'}
        className={mobile ? 'flex-1' : undefined}
        onClick={() => void draft.save()}
        disabled={!dirty || !!busy || !!problem}
      >
        {busy === 'save' ? t('saving') : dirty ? t('save') : t('saved')}
      </Button>
      <Button
        size={mobile ? 'lg' : 'sm'}
        className={mobile ? 'flex-1' : undefined}
        onClick={() => void draft.publish()}
        disabled={(!dirty && !pending) || !!busy || !!problem}
      >
        {busy === 'publish' ? t('publishing') : dirty || pending ? t('publish') : t('published')}
      </Button>
    </>
  );
  const item = (m: MenuAction) => (
    <DropdownMenuItem key={m.key} variant={m.destructive ? 'destructive' : 'default'} onSelect={m.onSelect}>
      {m.icon}
      {m.label}
    </DropdownMenuItem>
  );

  return (
    <>
      <PageActions>
        {preview ? (
          <Button
            variant={preview.open ? 'secondary' : 'ghost'}
            size={mobile ? 'icon' : 'sm'}
            aria-label={mobile ? t('preview') : undefined}
            aria-pressed={preview.open}
            onClick={preview.toggle}
          >
            <Eye data-icon="inline-start" />
            {mobile ? null : t('preview')}
          </Button>
        ) : null}
        {items.length + strongItems.length ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size={mobile ? 'icon' : 'icon-sm'} aria-label={t('more_actions')}>
                <DotsThree weight="bold" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {items.map(item)}
              {items.length && strongItems.length ? <DropdownMenuSeparator /> : null}
              {strongItems.map(item)}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        {mobile ? null : buttons}
      </PageActions>

      {!mobile || start || end || (languages && languages.locales.length > 1) ? (
        <div className="sticky top-12 z-10 flex min-h-11 shrink-0 items-center gap-3 border-b bg-background px-4 py-1.5 md:h-11 md:px-6 md:py-0">
          {start}
          {languages ? <LanguageTabs {...languages} /> : null}
          {end}
          {mobile ? null : <div className="ms-auto min-w-0">{statusLine}</div>}
        </div>
      ) : null}
      {problem ? (
        <p role="alert" className="border-b bg-destructive/10 px-4 py-2 text-sm text-destructive md:px-6">
          {problem}
        </p>
      ) : null}
      {draft.warnings.length ? (
        <div role="status" className="flex gap-2 border-b bg-warning/10 px-4 py-2 text-sm md:px-6">
          <WarningCircle className="mt-0.5 shrink-0 text-warning" />
          <div>
            <p className="font-medium">{t('warnings')}</p>
            <ul className="list-disc ps-4">
              {draft.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}
      {mobile ? (
        <div
          data-slot="editor-bar"
          className="fixed inset-x-0 bottom-0 z-20 flex flex-col gap-2 border-t bg-background px-4 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        >
          {statusLine}
          <div className="flex gap-2">{buttons}</div>
        </div>
      ) : null}

      <AlertDialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.title}</AlertDialogTitle>
            <AlertDialogDescription>{confirm?.text}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => confirm?.run()}>
              {confirm?.action}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!conflict} onOpenChange={(o) => !o && draft.closeConflict()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('conflict_title')}</AlertDialogTitle>
            <AlertDialogDescription>
              {conflict
                ? t('conflict_text', {
                    by: conflict.by || t('conflict_someone'),
                    ago: conflict.at ? timeAgo(conflict.at, ui) : '',
                  })
                : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {conflict?.changes.length ? (
            <p className="rounded-lg border bg-muted/50 px-3 py-2 text-sm">
              <span className="text-muted-foreground">{t('about', { name: t('conflict_changed'), text: '' })}</span>
              <span className="font-medium">{words(conflict.changes, 5)}</span>
            </p>
          ) : null}
          <p className="text-sm text-muted-foreground">{t('conflict_note')}</p>
          <AlertDialogFooter>
            <AlertDialogCancel variant="ghost">{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="outline" onClick={() => void draft.takeTheirs()}>
              {t('conflict_theirs')}
            </AlertDialogAction>
            <AlertDialogAction onClick={() => void draft.keepMine()}>{t('conflict_mine')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <UnsavedGuard dirty={dirty && !(isNew && !!busy)} />
    </>
  );
}
