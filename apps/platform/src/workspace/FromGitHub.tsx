/*
 * A conversation started from GitHub (DECISIONS.md D185): the project's open issues and pull requests, found by
 * words, number or link. The one picked opens a conversation with it attached and a first message to edit or send.
 */
import { ArrowSquareOut, ChatCircle, GithubLogo, GitPullRequest, RadioButton } from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@craeftware/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@craeftware/ui/dialog';
import { Input } from '@craeftware/ui/input';
import { cn } from '@craeftware/ui/lib/utils';
import { Loader, Spinner } from '@craeftware/ui/loader';
import { Segmented } from '@craeftware/ui/segmented';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { draftKey, readDraft, updateDraft } from './drafts';

type Kind = 'issue' | 'pull';
type Item = {
  kind: Kind;
  number: number;
  title: string;
  url: string;
  author: string;
  updatedAt: string;
  labels: string[];
  comments: number;
  draft: boolean;
  fork: boolean;
  /** The conversation it has already. */
  cid: string | null;
};
export type From = { kind: Kind; number: number; title: string; url: string };

const IconOf = ({ kind, className }: { kind: Kind; className?: string }) =>
  kind === 'pull' ? (
    <GitPullRequest aria-hidden className={className} />
  ) : (
    <RadioButton aria-hidden className={className} />
  );

/** Offered when the project has a repository on GitHub. */
export function FromGitHub({ projectId }: { projectId: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const home = useQuery({
    queryKey: ['github', projectId],
    queryFn: () => api<{ repo: string | null }>(`/api/projects/${projectId}/github`),
    staleTime: 60_000,
  });
  if (!home.data?.repo) return null;
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <GithubLogo />
        {t('gh_start')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="grid max-h-[80svh] max-w-[40rem] grid-rows-[auto_auto_minmax(0,1fr)] gap-4">
          <Picker projectId={projectId} repo={home.data.repo} />
        </DialogContent>
      </Dialog>
    </>
  );
}

function Picker({ projectId, repo }: { projectId: string; repo: string }) {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [kind, setKind] = useState<Kind>('issue');
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [starting, setStarting] = useState<number | null>(null);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);
  useEffect(() => {
    const later = setTimeout(() => setQ(text.trim()), 300);
    return () => clearTimeout(later);
  }, [text]);
  const list = useQuery({
    queryKey: ['github-open', projectId, kind, q],
    queryFn: () =>
      api<{ items: Item[] }>(`/api/projects/${projectId}/github/open?kind=${kind}&q=${encodeURIComponent(q)}`),
    retry: false,
    placeholderData: (before, query) => (query?.queryKey[2] === kind ? before : undefined),
  });
  const start = async (x: Item) => {
    if (starting !== null) return;
    const from = window.location.pathname;
    setStarting(x.number);
    try {
      const r = await api<{ id: string; file?: { upload: string; name: string; size: number } }>(
        `/api/projects/${projectId}/github/start`,
        { body: { kind: x.kind, number: x.number } },
      );
      const { file } = r;
      const key = draftKey(projectId, r.id);
      const written = readDraft(key);
      if (file && !written.text && !written.items.length)
        updateDraft(key, () => ({
          text: t(x.kind === 'issue' ? 'gh_ask_issue' : 'gh_ask_pull', { n: x.number }),
          items: [{ kind: 'file', id: file.upload, ...file }],
        }));
      void qc.invalidateQueries({ queryKey: ['conversations', projectId] });
      const to = `/atelier/${projectId}/${r.id}`;
      // unless the person closed this or went elsewhere meanwhile
      if (here.current && window.location.pathname === from) navigate(to);
      else toast(t('gh_ready'), { action: { label: t('gh_open'), onClick: () => navigate(to) } });
    } catch (e) {
      toast.error(t(errorKey(e)));
      setStarting(null);
    }
  };
  const day = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  const items = list.data?.items ?? [];
  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('gh_title')}</DialogTitle>
        <DialogDescription>
          {t('gh_lead')} <bdi dir="ltr">{repo}</bdi>
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-wrap items-center gap-2">
        <Segmented<Kind>
          label={t('gh_kind')}
          value={kind}
          onChange={setKind}
          options={[
            { value: 'issue', label: t('gh_issues') },
            { value: 'pull', label: t('gh_pulls') },
          ]}
        />
        <Input
          autoFocus
          dir="auto"
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label={t('gh_search')}
          placeholder={t('gh_search')}
          className="min-w-40 flex-1"
        />
      </div>
      <div className="-mx-2 min-h-48 overflow-y-auto" aria-busy={list.isFetching}>
        {list.isPending ? <Loader className="py-10" /> : null}
        {list.error ? <p className="px-2 py-6 text-pretty">{t(errorKey(list.error))}</p> : null}
        {list.data && !items.length ? (
          <p className="px-2 py-10 text-center text-pretty text-muted-foreground">
            {t(q ? 'gh_none_found' : kind === 'issue' ? 'gh_no_issue' : 'gh_no_pull')}
          </p>
        ) : null}
        <ul className="grid">
          {items.map((x) => (
            <li key={`${x.kind}${x.number}`} className="flex items-center gap-1 rounded-lg hover:bg-accent">
              <button
                type="button"
                disabled={x.fork || starting !== null}
                onClick={() => void start(x)}
                className="flex min-w-0 flex-1 items-start gap-2.5 rounded-lg px-2 py-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
              >
                {starting === x.number ? (
                  <Spinner size={16} className="mt-0.5 shrink-0" />
                ) : (
                  <IconOf
                    kind={x.kind}
                    className={cn(
                      'mt-0.5 size-4 shrink-0',
                      x.draft || x.fork ? 'text-muted-foreground' : 'text-success',
                    )}
                  />
                )}
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className={cn('text-sm [overflow-wrap:anywhere]', x.fork && 'text-muted-foreground')}>
                    <bdi>{x.title}</bdi>
                  </span>
                  <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                    <bdi dir="ltr">#{x.number}</bdi> · <bdi>{x.author}</bdi>
                    {x.updatedAt ? ` · ${day.format(new Date(x.updatedAt))}` : ''}
                    {x.draft ? ` · ${t('gh_draft')}` : ''}
                    {x.labels.map((l) => (
                      <span key={l}>
                        {' · '}
                        <bdi>{l}</bdi>
                      </span>
                    ))}
                    {x.fork ? <span className="block">{t('gh_from_fork')}</span> : null}
                  </span>
                </span>
                {x.cid ? (
                  <span className="mt-0.5 flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                    <ChatCircle aria-hidden className="size-3.5" />
                    {t('gh_has')}
                  </span>
                ) : null}
              </button>
              <a
                href={x.url}
                target="_blank"
                rel="noreferrer noopener"
                aria-label={t('gh_see', { n: x.number })}
                title={t('gh_see', { n: x.number })}
                className="me-1 grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:text-foreground"
              >
                <ArrowSquareOut className="size-4" />
              </a>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

/** Where the conversation came from, at its top. */
export function FromMark({ from }: { from: From }) {
  const { t } = useI18n();
  return (
    <a
      href={from.url}
      target="_blank"
      rel="noreferrer noopener"
      className="mx-auto flex max-w-full items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
    >
      <IconOf kind={from.kind} className="size-3.5 shrink-0" />
      <span className="truncate">
        {t(from.kind === 'issue' ? 'gh_from_issue' : 'gh_from_pull', { n: from.number })} · <bdi>{from.title}</bdi>
      </span>
      <ArrowSquareOut aria-hidden className="size-3.5 shrink-0" />
    </a>
  );
}
