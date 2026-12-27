/*
 * Searching what was said in past conversations (DECISIONS.md D155): in the sidebar's Search, under the
 * names it filters, and in Ctrl+K. A result opens its conversation at the message.
 */
import { useQuery } from '@tanstack/react-query';
import { useDeferredValue, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { convPath } from './chats';

export type Hit = {
  project: string;
  conversation: string;
  title: string;
  turn: string;
  at: string;
  from: 'person' | 'ai';
  before: string;
  match: string;
  after: string;
};

/** The address of a message; its conversation scrolls to it. */
export const hitPath = (h: Pick<Hit, 'project' | 'conversation' | 'turn'>) =>
  `${convPath(h.project, h.conversation)}#t-${h.turn}`;

/** The messages holding these words, asked once the typing pauses. */
/** `where`: the projects' conversations unless said (D198). */
export function useMessageSearch(query: string, where?: 'chat' | 'all') {
  const [words, setWords] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setWords(query.trim()), 150);
    return () => clearTimeout(id);
  }, [query]);
  const asked = useDeferredValue(words);
  const hits = useQuery({
    queryKey: ['message-search', asked, where],
    queryFn: () => api<Hit[]>(`/api/conversations/search?q=${encodeURIComponent(asked)}${where ? `&in=${where}` : ''}`),
    enabled: asked.length > 1,
    placeholderData: (before) => before,
  });
  return {
    words: asked,
    hits: query.trim().length > 1 && Array.isArray(hits.data) ? hits.data : [],
    done: hits.isSuccess,
  };
}

export function MessageHits({ query, where }: { query: string; where?: 'chat' }) {
  const { t, locale } = useI18n();
  const { hits, done } = useMessageSearch(query, where);
  if (query.trim().length < 2) return null;
  const day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' });
  return (
    <section aria-label={t('atelier_search_messages')} className="mt-3 px-1">
      <h3 className="px-2 pb-1 text-xs font-medium text-muted-foreground">{t('atelier_search_messages')}</h3>
      {hits.length ? (
        <ul className="grid gap-0.5">
          {hits.map((h) => (
            <li key={`${h.turn}:${h.from}`}>
              <Link
                to={hitPath(h)}
                className="grid gap-0.5 rounded-md px-2 py-1.5 outline-none transition-colors duration-100 hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex items-baseline gap-2 text-[13px]">
                  <span className="min-w-0 flex-1 truncate">{h.title || t('ai_conv_untitled')}</span>
                  <span className="shrink-0 text-[11px] text-foreground-subtle">{day.format(new Date(h.at))}</span>
                </span>
                <span className="line-clamp-2 break-words text-xs text-muted-foreground">
                  <bdi>
                    {h.before}
                    <mark className="rounded-sm bg-primary/15 text-foreground">{h.match}</mark>
                    {h.after}
                  </bdi>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : done ? (
        <p role="status" className="px-2 text-xs text-foreground-subtle">
          {t('atelier_search_none')}
        </p>
      ) : null}
    </section>
  );
}
