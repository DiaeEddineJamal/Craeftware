/*
 * The open conversation's name in the window's bar, and its menu beside it (DECISIONS.md D203), so that both are at
 * hand with the sidebar closed.
 */
import { Archive, DotsThree, PushPin, PushPinSlash, Trash } from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { buttonClass } from '@craeftware/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@craeftware/ui/dropdown-menu';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey } from '@/api';
import { useConfirm } from '@/Confirm';
import { useI18n } from '@/i18n/i18n';
import { useArchive } from './Archived';
import type { ConvSummary } from './Atelier';
import { draftKey, updateDraft } from './drafts';

/** Read by the sidebar's list, under the same key. */
const useSummary = (projectId: string, cid?: string) =>
  useQuery<ConvSummary[]>({
    queryKey: ['conversations', projectId],
    queryFn: () => api(`/api/projects/${projectId}/conversations`),
    enabled: !!cid,
  }).data?.find((c) => c.id === cid);

export function ConversationTitle({ projectId, cid }: { projectId: string; cid?: string }) {
  const { t } = useI18n();
  const c = useSummary(projectId, cid);
  return <bdi className="truncate">{cid ? c?.title || t('ai_conv_untitled') : t('ai_conv_new')}</bdi>;
}

export function ConversationMenu({ projectId, cid }: { projectId: string; cid: string }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const c = useSummary(projectId, cid);
  const archive = useArchive();
  const [dialog, ask] = useConfirm();
  const at = `/api/projects/${projectId}/conversations/${cid}`;
  if (!c) return null;
  const title = c.title || t('ai_conv_untitled');
  const refresh = () => void qc.invalidateQueries({ queryKey: ['conversations', projectId] });
  const failed = (e: unknown) => toast.error(t(errorKey(e)));
  const remove = async () => {
    const words = { title: t('ai_conv_delete_title', { title }), lead: t('ai_conv_delete_lead') };
    if (!(await ask({ ...words, yes: t('ai_conv_delete_short') }))) return;
    void api(at, { method: 'DELETE' })
      .then(() => {
        updateDraft(draftKey(projectId, cid), () => ({ text: '', items: [] }));
        refresh();
        navigate(`/atelier/${projectId}`, { replace: true });
      })
      .catch(failed);
  };
  return (
    <>
      {dialog}
      <DropdownMenu>
        <DropdownMenuTrigger>
          <button
            type="button"
            aria-label={t('chat_more', { title })}
            className={buttonClass('ghost', 'icon-sm', 'text-muted-foreground')}
          >
            <DotsThree weight="bold" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem
            onSelect={() =>
              void api(at, { method: 'PATCH', body: { pinned: !c.pinned } })
                .then(refresh)
                .catch(failed)
            }
          >
            {c.pinned ? <PushPinSlash /> : <PushPin />}
            {t(c.pinned ? 'atelier_unpin' : 'atelier_pin')}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => (c.archived ? archive.back(projectId, cid) : void archive.away(projectId, c))}
          >
            <Archive />
            {t(c.archived ? 'archive_back' : 'archive_do')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void remove()}>
            <Trash />
            {t('ai_conv_delete_short')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
