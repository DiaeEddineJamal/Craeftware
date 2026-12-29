/*
 * What happens in the conversations while the person is elsewhere (DECISIONS.md D130, D136, D139, D191, D205): one that
 * asks, one that ended and how, and what a watched pull request had done. The shell mounts it, so Studio, Chat and Code
 * hear of all of them alike. It alone asks for the lists again and again; the sidebar reads what it brings. What was
 * seen is kept in this browser, as drafts are.
 */
import { useQueries } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router';
import { toast } from '@craeftware/ui/toast';
import { api, useProjects } from '@/api';
import { useI18n } from '@/i18n/i18n';
import type { ConvSummary } from './Atelier';
import { CHATS, convPath } from './chats';
import { useForgeSettings } from './forge-settings';
import { notify } from './notify';
import { watchText } from './PullWatch';

type T = ReturnType<typeof useI18n>['t'];
/** `convs`: null while its list could not be read. */
type List = { id: string; name: string; convs: ConvSummary[] | null };

/** Every project's conversations, and the chats. `follow`: asks for them again as time goes, the window hidden or not. */
export function useAllConversations(
  follow = false,
  hidden = false,
): { lists: List[]; pending: boolean; projects?: string[] } {
  const projects = useProjects();
  const places = useMemo(
    () => [
      ...(projects.data ?? []).filter((p) => p.found).map((p) => ({ id: p.id, name: p.name })),
      { id: CHATS, name: '' },
    ],
    [projects.data],
  );
  const read = useQueries({
    queries: places.map(({ id }) => ({
      queryKey: ['conversations', id],
      queryFn: () => api<ConvSummary[]>(`/api/projects/${id}/conversations`),
      // closely while one of them runs, so its mark and its end show without a reload; now and then otherwise, for a
      // run started in another window
      ...(follow
        ? {
            refetchInterval: (q: { state: { data?: ConvSummary[] } }) =>
              Array.isArray(q.state.data) && q.state.data.some((c) => c.running) ? 2000 : 10_000,
            refetchIntervalInBackground: hidden,
          }
        : {}),
    })),
    combine: (all) => ({ data: all.map((r) => r.data), pending: all.some((r) => r.isPending) }),
  });
  const known = projects.data;
  return useMemo(
    () => ({
      lists: places.map((p, i) => ({ ...p, convs: Array.isArray(read.data[i]) ? read.data[i]! : null })),
      pending: read.pending,
      projects: known?.map((p) => p.id),
    }),
    [places, read, known],
  );
}

/* ---------- what was seen */

const SEEN = 'fk-seen';
type Seen = Record<string, string>;
const listeners = new Set<() => void>();
let parsed: { raw: string | null; seen: Seen } = { raw: null, seen: {} };
/** The last answer seen of each conversation; the same object while nothing changed. */
function readSeen(): Seen {
  const raw = localStorage.getItem(SEEN);
  if (raw === parsed.raw) return parsed.seen;
  let seen: Seen = {};
  try {
    seen = JSON.parse(raw ?? '{}') as Seen;
  } catch {
    // not ours
  }
  parsed = { raw, seen };
  return seen;
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  addEventListener('storage', l);
  return () => {
    listeners.delete(l);
    removeEventListener('storage', l);
  };
};

const keyOf = (project: string, c: { id: string }) => `${project}:${c.id}`;
const isUnread = (seen: Seen, key: string, c: ConvSummary) =>
  !c.running && !!c.last && seen[key] !== undefined && seen[key] !== c.last.id;

/** Whether a conversation ended something the person has not opened since. */
export function useUnread() {
  const seen = useSyncExternalStore(subscribe, readSeen);
  return (project: string, c: ConvSummary) => isUnread(seen, keyOf(project, c), c);
}

/** A conversation that waits for the person, and for what. */
export type Waits = {
  kind: 'asks' | 'failed' | 'review' | 'pull';
  key: string;
  project: string;
  /** The project's name, or Chat. */
  name: string;
  title: string;
  c: ConvSummary;
};
const ORDER: Waits['kind'][] = ['asks', 'failed', 'review', 'pull'];
/** Questions first, the newest first in each kind. */
export const byNeed = (a: Waits, b: Waits) =>
  ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || b.c.updatedAt.localeCompare(a.c.updatedAt);

/**
 * All that waits for the person (D207), questions first, the newest first in each kind. A request that failed counts
 * until its conversation is opened, or the list would never be empty, and so does a pull request; a question and a
 * review, until they are dealt with.
 */
export function useWaiting(): Waits[] {
  const { t } = useI18n();
  const { lists } = useAllConversations();
  const seen = useSyncExternalStore(subscribe, readSeen);
  return useMemo(
    () =>
      lists
        .flatMap((l) =>
          (l.convs ?? []).flatMap((c): Waits[] => {
            const key = keyOf(l.id, c);
            const cut = c.last && ['failed', 'limit', 'cut'].includes(c.last.how) && isUnread(seen, key, c);
            const kind = c.asking
              ? 'asks'
              : c.running || c.archived || c.waitsUntil
                ? null
                : cut
                  ? 'failed'
                  : c.review
                    ? 'review'
                    : c.pullNeeds && seen[`${key}#pull`] !== c.pullNeeds
                      ? 'pull'
                      : null;
            const title = c.title || t(l.id === CHATS ? 'chat_untitled' : 'ai_conv_untitled');
            return kind ? [{ kind, key, project: l.id, name: l.name || t('nav_chat'), title, c }] : [];
          }),
        )
        .sort(byNeed),
    [lists, seen, t],
  );
}

/** What waits in Chat and in Code, for the mark on their entries: a question first, then something new. */
export function usePlaceMarks(): { chat?: 'asks' | 'unread'; code?: 'asks' | 'unread' } {
  const { lists } = useAllConversations();
  const unread = useUnread();
  const mark = (mine: List[]) => {
    const all = mine.flatMap((l) => (l.convs ?? []).filter((c) => !c.archived).map((c) => ({ id: l.id, c })));
    if (all.some(({ c }) => c.asking)) return 'asks' as const;
    return all.some(({ id, c }) => unread(id, c)) ? ('unread' as const) : undefined;
  };
  return { chat: mark(lists.filter((l) => l.id === CHATS)), code: mark(lists.filter((l) => l.id !== CHATS)) };
}

/* ---------- what is said */

/** How a conversation ended, in a sentence; an older server does not say how. */
export function endWords(t: T, c: ConvSummary, title: string) {
  const how = c.last?.how ?? 'done';
  if (how === 'done') return { how, title: t(c.review ? 'atelier_conv_done_review' : 'atelier_conv_done', { title }) };
  // what it had done is kept for review (D129)
  return { how, title: t(`atelier_conv_${how}`, { title }), more: c.review ? t('atelier_conv_review') : undefined };
}

/** `projectId`, `cid`: the conversation that is open, in Code or in Chat. */
export function News({ projectId, cid }: { projectId?: string; cid?: string }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const notifications = useForgeSettings(null).effective.notifications;
  const { lists, pending, projects } = useAllConversations(true, notifications);
  const all = lists.flatMap((l) =>
    (l.convs ?? []).map((c) => ({
      ...{ project: l.id, name: l.name || t('nav_chat'), c, key: keyOf(l.id, c) },
      open: l.id === projectId && c.id === cid,
      title: c.title || t(l.id === CHATS ? 'chat_untitled' : 'ai_conv_untitled'),
      go: () => navigate(convPath(l.id, c.id)),
    })),
  );
  const action = (go: () => void) => ({ label: t('atelier_conv_open'), onClick: go });

  // a question in a conversation other than the open one (D139); the open project's system notifications come from its
  // own stream (AiPage)
  const wasAsking = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (pending) return;
    const before = wasAsking.current;
    wasAsking.current = new Set(all.filter((x) => x.c.asking).map((x) => x.key));
    for (const x of all) {
      if (!x.c.asking || before?.has(x.key) || x.open) continue;
      const title = t('atelier_conv_asks', { title: x.title });
      toast(title, { action: action(x.go) });
      if (notifications && x.project !== projectId)
        void notify({ title, body: x.name, tag: `forge-ask-${x.key}`, open: x.go });
    }
  });

  // what a watched pull request had done by itself (D191), once; what was done before is on its card, not news
  const [opened] = useState(() => Date.now());
  const told = useRef(new Set<string>());
  useEffect(() => {
    for (const x of all) {
      const { watched, pull } = x.c;
      if (!watched || !pull || Date.parse(watched.at) < opened || told.current.has(x.key + watched.at)) continue;
      told.current.add(x.key + watched.at);
      const title = t('pw_news', { n: pull.number, title: x.title });
      const text = watchText(t, watched);
      if (!x.open) toast(title, { description: text, action: action(x.go) });
      if (notifications) void notify({ title, body: text, tag: `forge-pull-${x.key}`, open: x.go });
    }
  });

  // one that ended (D130), also between two looks at the list; a notification for the open one too (D136)
  const before = useRef(new Map<string, { running: boolean; last?: string }>());
  useEffect(() => {
    if (pending) return;
    const was = before.current;
    before.current = new Map(all.map((x) => [x.key, { running: !!x.c.running, last: x.c.last?.id }]));
    for (const x of all) {
      const then = was.get(x.key);
      if (x.c.running || !then || !(then.running || (x.c.last && x.c.last.id !== then.last))) continue;
      const { how, title, more } = endWords(t, x.c, x.title);
      const say = how === 'done' ? toast.success : how === 'failed' ? toast.error : toast;
      if (!x.open) say(title, { description: more, action: action(x.go) });
      if (notifications)
        void notify({
          title,
          body: [x.name, more].filter(Boolean).join(' · '),
          tag: `forge-${x.project}-${x.c.id}`,
          open: x.go,
        });
    }
  });

  // seen: the one that is open, and what a conversation had when it was first met, so old ones do not all light up
  useEffect(() => {
    const seen = readSeen();
    const next = { ...seen };
    for (const x of all) {
      if (next[x.key] === undefined || (x.open && !x.c.running)) next[x.key] = x.c.last?.id ?? '';
      if (x.open && x.c.pullNeeds) next[`${x.key}#pull`] = x.c.pullNeeds;
    }
    // gone: only when its list was read, or its project is no longer one of the platform's
    const there = new Set(all.map((x) => x.key));
    for (const key of Object.keys(next)) {
      const project = key.split(':')[0]!;
      const list = lists.find((l) => l.id === project);
      if (list ? list.convs && !there.has(key.replace('#pull', '')) : projects && !projects.includes(project))
        delete next[key];
    }
    const raw = JSON.stringify(next);
    if (raw === JSON.stringify(seen)) return;
    try {
      localStorage.setItem(SEEN, raw);
    } catch {
      // the browser's space is full: nothing is marked
    }
    listeners.forEach((l) => l());
  });
  return null;
}
