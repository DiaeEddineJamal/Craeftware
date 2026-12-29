/*
 * Spaces (DECISIONS.md D213): a client's or a subject's chats together, with what they share: instructions, files, a
 * memory of their own and a client's look (D212). What is said in one stays in it.
 */
import { CirclesFour, Paperclip, Plus, Trash, X } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { Button, buttonClass } from '@craeftware/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@craeftware/ui/dialog';
import { EmptyState } from '@craeftware/ui/empty-state';
import { Input } from '@craeftware/ui/input';
import { Label } from '@craeftware/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@craeftware/ui/select';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey, useProjects } from '@/api';
import { useConfirm } from '@/Confirm';
import { useI18n } from '@/i18n/i18n';
import { FileSkeleton } from '@/Skeletons';
import { ChatHeader } from './Artifacts';
import type { ConvSummary } from './Atelier';
import { uploadAttachments } from './Attachments';
import { CHATS, convPath, type Space, useSpaces } from './chats';
import { Editor } from './Context';

const NONE = 'none';
/** What a look changes of what is already on screen. */
const DRAWN = [['artifact'], ['artifact-look'], ['artifact-file']];

/** The clients whose look can be taken: the projects with a Brand tab. */
export function LookSelect({
  value,
  ofSpace,
  onChange,
}: {
  value: string | null;
  /** The client whose look its space has, taken when it has none of its own. */
  ofSpace?: string;
  onChange(project: string | null): void;
}) {
  const { t } = useI18n();
  const projects = useProjects();
  const clients = (projects.data ?? []).filter((p) => p.kind === 'template' && p.found);
  return (
    <Select value={value ?? NONE} onValueChange={(v) => onChange(v === NONE ? null : v)}>
      <SelectTrigger aria-label={t('look_title')}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>{ofSpace ? t('look_space', { name: ofSpace }) : t('look_none')}</SelectItem>
        {clients.map((p) => (
          <SelectItem key={p.id} value={p.id}>
            {p.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** The look of one chat, or of the one about to begin. */
export function LookDialog({
  open,
  value,
  ofSpace,
  onPick,
  onClose,
}: {
  open: boolean;
  value: string | null;
  ofSpace?: string;
  onPick(project: string | null): void;
  onClose(): void;
}) {
  const { t } = useI18n();
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('look_title')}</DialogTitle>
          <DialogDescription>{t('look_lead')}</DialogDescription>
        </DialogHeader>
        <LookSelect value={value} ofSpace={ofSpace} onChange={onPick} />
        <DialogFooter>
          <Button onClick={onClose}>{t('look_done')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NewSpace({ open, onClose }: { open: boolean; onClose(): void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [project, setProject] = useState<string | null>(null);
  const make = useMutation({
    mutationFn: () => api<Space>('/api/chats/spaces', { body: { name, project } }),
    onSuccess: async (s) => {
      await qc.invalidateQueries({ queryKey: ['chat-spaces'] });
      setName('');
      setProject(null);
      onClose();
      void navigate(`/chat/spaces/${s.id}`);
    },
    onError: (e) => toast.error(t(errorKey(e))),
  });
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('space_new')}</DialogTitle>
          <DialogDescription>{t('space_lead')}</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim() && !make.isPending) make.mutate();
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="space-name">{t('space_name')}</Label>
            <Input id="space-name" autoFocus maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <p className="text-sm font-medium">{t('look_title')}</p>
            <LookSelect value={project} onChange={setProject} />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t('cancel')}
            </Button>
            <Button type="submit" disabled={!name.trim() || make.isPending}>
              {t('space_make')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function SpacesPage() {
  const { t } = useI18n();
  const spaces = useSpaces();
  const [making, setMaking] = useState(false);
  return (
    <>
      <ChatHeader
        title={t('space_title')}
        actions={
          <Button size="sm" onClick={() => setMaking(true)}>
            <Plus />
            {t('space_new')}
          </Button>
        }
      />
      <main className="mx-auto grid w-full max-w-3xl content-start gap-6 px-6 py-8">
        <p className="text-pretty text-muted-foreground">{t('space_lead')}</p>
        {spaces.error ? (
          <p className="text-sm text-destructive">{t(errorKey(spaces.error))}</p>
        ) : !spaces.data ? (
          <FileSkeleton />
        ) : spaces.data.length ? (
          <ul className="grid gap-2 sm:grid-cols-2">
            {spaces.data.map((s) => (
              <li key={s.id}>
                <Link
                  to={`/chat/spaces/${s.id}`}
                  className="grid gap-1 rounded-xl border bg-card p-4 outline-none hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="flex items-center gap-2 text-sm font-medium">
                    <LookDot accent={s.look?.accent} />
                    <bdi className="truncate">{s.name}</bdi>
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {t('space_counts', { chats: s.chats, files: s.files.length })}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={<CirclesFour />} title={t('space_none_title')} description={t('space_none')} />
        )}
      </main>
      <NewSpace open={making} onClose={() => setMaking(false)} />
    </>
  );
}

/** The client's own colour, where there is one. */
export const LookDot = ({ accent }: { accent?: string | null }) =>
  accent ? (
    <span aria-hidden className="size-2.5 shrink-0 rounded-full border" style={{ background: accent }} />
  ) : (
    <CirclesFour aria-hidden className="size-4 shrink-0 text-muted-foreground" />
  );

function Part({ title, lead, children }: { title: string; lead?: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="grid gap-3">
      <div>
        <h2 className="text-sm font-medium">{title}</h2>
        {lead ? <p className="text-sm text-pretty text-muted-foreground">{lead}</p> : null}
      </div>
      {children}
    </section>
  );
}

export function SpacePage() {
  const { sid = '' } = useParams();
  const { t } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const spaces = useSpaces();
  const s = spaces.data?.find((x) => x.id === sid);
  const all = useQuery({
    queryKey: ['conversations', CHATS],
    queryFn: () => api<ConvSummary[]>(`/api/projects/${CHATS}/conversations`),
  });
  const chats = (Array.isArray(all.data) ? all.data : []).filter((c) => c.space === sid && !c.archived);
  const picker = useRef<HTMLInputElement>(null);
  const [name, setName] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [dialog, ask] = useConfirm();
  const change = useMutation({
    mutationFn: ({ at = '', ...rest }: { at?: string; method: string; body?: object }) =>
      api(`/api/chats/spaces/${sid}${at}`, rest),
    onError: (e) => toast.error(t(errorKey(e))),
    onSettled: () => {
      for (const queryKey of [['chat-spaces'], ...DRAWN]) void qc.invalidateQueries({ queryKey });
    },
  });
  const patch = (body: object) => change.mutateAsync({ method: 'PATCH', body }).catch(() => {});
  if (spaces.data && !s) return <Navigate to="/chat/spaces" replace />;
  if (!s)
    return (
      <>
        <ChatHeader title={t('space_title')} />
        <main className="mx-auto w-full max-w-2xl px-6 py-8">
          {spaces.error ? <p className="text-sm text-destructive">{t(errorKey(spaces.error))}</p> : <FileSkeleton />}
        </main>
      </>
    );
  const addFiles = async (files: File[]) => {
    if (!files.length) return;
    try {
      const up = await uploadAttachments(CHATS, files);
      const more = up.flatMap((a) => (a.kind === 'file' ? [{ upload: a.upload, name: a.name, size: a.size }] : []));
      await patch({ files: [...s.files, ...more] });
    } catch (e) {
      toast.error(t(errorKey(e)));
    }
  };
  const remove = async () => {
    const words = { title: t('space_delete_title', { name: s.name }), lead: t('space_delete_lead') };
    if (!(await ask({ ...words, yes: t('space_delete') }))) return;
    await change.mutateAsync({ method: 'DELETE' }).then(
      () => {
        void qc.invalidateQueries({ queryKey: ['conversations', CHATS] });
        void navigate('/chat/spaces');
      },
      () => {},
    );
  };
  return (
    <>
      {dialog}
      <ChatHeader
        title={
          <span className="flex min-w-0 items-center gap-2">
            <LookDot accent={s.look?.accent} />
            <bdi className="truncate">{s.name}</bdi>
          </span>
        }
        actions={
          <Link to={`/chat?space=${s.id}`} className={buttonClass('default', 'sm')}>
            <Plus />
            {t('space_chat')}
          </Link>
        }
      />
      <main className="mx-auto grid w-full max-w-2xl content-start gap-8 px-6 py-8">
        <Part title={t('chat_chats')}>
          {chats.length ? (
            <ul className="grid gap-1">
              {chats.map((c) => (
                <li key={c.id}>
                  <Link
                    to={convPath(CHATS, c.id)}
                    className="block truncate rounded-lg px-2.5 py-1.5 text-sm outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <bdi>{c.title || t('chat_untitled')}</bdi>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{t('space_no_chat')}</p>
          )}
        </Part>
        <Part title={t('space_ins')} lead={t('space_ins_lead')}>
          <Editor
            key={s.instructions}
            initial={s.instructions}
            rows={5}
            placeholder={t('space_ins_placeholder')}
            onSave={async (instructions) => {
              await api(`/api/chats/spaces/${sid}`, { method: 'PATCH', body: { instructions } });
              await qc.invalidateQueries({ queryKey: ['chat-spaces'] });
            }}
          />
        </Part>
        <Part title={t('look_title')} lead={t('look_lead')}>
          <LookSelect value={s.look?.project ?? null} onChange={(project) => void patch({ project })} />
        </Part>
        <Part title={t('space_files')} lead={t('space_files_lead')}>
          {s.files.length ? (
            <ul className="grid gap-1.5">
              {s.files.map((f) => (
                <li key={f.upload} className="flex items-center gap-2 rounded-xl border bg-card py-1.5 ps-3 pe-1.5">
                  <Paperclip aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  <bdi className="min-w-0 flex-1 truncate text-sm">{f.name}</bdi>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={t('space_file_remove', { name: f.name })}
                    title={t('space_file_remove', { name: f.name })}
                    onClick={() => void patch({ files: s.files.filter((x) => x.upload !== f.upload) })}
                  >
                    <X />
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
          <div>
            <input
              ref={picker}
              type="file"
              multiple
              className="hidden"
              aria-label={t('space_file_add')}
              onChange={(e) => {
                void addFiles(Array.from(e.target.files ?? []));
                e.target.value = '';
              }}
            />
            <Button size="sm" variant="outline" onClick={() => picker.current?.click()}>
              <Plus />
              {t('space_file_add')}
            </Button>
          </div>
        </Part>
        <Part title={t('space_memory')} lead={t('space_memory_lead')}>
          {s.notes.length ? (
            <ul className="grid gap-1.5">
              {s.notes.map((n) => (
                <li key={n.id} className="flex items-start gap-1 rounded-xl border bg-card py-1.5 ps-3.5 pe-1.5">
                  <p dir="auto" className="min-w-0 flex-1 py-1 text-sm [overflow-wrap:anywhere]">
                    {n.topic ? <span className="text-muted-foreground">{n.topic} · </span> : null}
                    {n.text}
                  </p>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={t('chat_mem_delete', { text: n.text })}
                    title={t('ai_conv_delete_short')}
                    onClick={() => change.mutate({ at: `/memory/${n.id}`, method: 'DELETE' })}
                  >
                    <Trash />
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!note.trim()) return;
              change.mutate({ at: '/memory', method: 'POST', body: { text: note } });
              setNote('');
            }}
          >
            <Input
              value={note}
              maxLength={400}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t('chat_mem_text')}
              aria-label={t('chat_mem_text')}
            />
            <Button type="submit" variant="outline" disabled={!note.trim()}>
              {t('atelier_note_add')}
            </Button>
          </form>
        </Part>
        <Part title={t('space_name')}>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (name?.trim()) void patch({ name }).then(() => setName(null));
            }}
          >
            <Input
              aria-label={t('space_name')}
              maxLength={80}
              value={name ?? s.name}
              onChange={(e) => setName(e.target.value)}
            />
            <Button type="submit" variant="outline" disabled={!name?.trim() || name.trim() === s.name}>
              {t('save')}
            </Button>
          </form>
          <div>
            <Button size="sm" variant="ghost" className="text-destructive" onClick={() => void remove()}>
              <Trash />
              {t('space_delete')}
            </Button>
          </div>
        </Part>
      </main>
    </>
  );
}

/** Puts a chat in a space, or out of any. */
export function MoveToSpace({ c, onClose }: { c: ConvSummary | null; onClose(): void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const spaces = useSpaces(!!c);
  const move = (space: string | null) =>
    void api(`/api/chats/${c!.id}/space`, { method: 'PUT', body: { space } })
      .then(() => {
        for (const queryKey of [['conversations', CHATS], ['conversation', CHATS, c!.id], ['chat-spaces'], ...DRAWN])
          void qc.invalidateQueries({ queryKey });
        onClose();
      })
      .catch((e) => toast.error(t(errorKey(e))));
  return (
    <Dialog open={!!c} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('space_move')}</DialogTitle>
          <DialogDescription>{t('space_move_lead')}</DialogDescription>
        </DialogHeader>
        <ul className="grid max-h-72 gap-1 overflow-y-auto">
          {[null, ...(spaces.data ?? [])].map((s) => (
            <li key={s?.id ?? NONE}>
              <Button
                variant="ghost"
                className="w-full justify-start"
                aria-pressed={(c?.space ?? null) === (s?.id ?? null)}
                onClick={() => move(s?.id ?? null)}
              >
                {s ? <LookDot accent={s.look?.accent} /> : <X />}
                <bdi className="truncate">{s ? s.name : t('space_out')}</bdi>
              </Button>
            </li>
          ))}
        </ul>
        {spaces.data && !spaces.data.length ? (
          <p className="text-sm text-muted-foreground">
            <Link to="/chat/spaces" className="underline" onClick={onClose}>
              {t('space_new')}
            </Link>
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
