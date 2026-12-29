/*
 * A question beside the work (DECISIONS.md D203), as Claude's and Codex's side chats: it knows the conversation it was
 * opened from, reads the same files, changes nothing, and what is said here never reaches the conversation, which goes
 * on meanwhile. It is gone with its tab. An answer can be put in the message box.
 */
import { ArrowUp, ArrowBendDownLeft, ChatTeardropText, Check, Copy, Stop } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { ReplyMarkdown } from '@craeftware/ui/agents/reply-markdown';
import { Button } from '@craeftware/ui/button';
import { EmptyState } from '@craeftware/ui/empty-state';
import { useCopy } from '@craeftware/ui/lib/hooks/use-copy';
import { Spinner } from '@craeftware/ui/loader';
import { Segmented } from '@craeftware/ui/segmented';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey, PlatformError } from '@/api';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import type { Cli } from './AiHelper';
import type { ConvSummary } from './Atelier';
import type { CliName } from './Choices';
import { draftKey, updateDraft } from './drafts';
import { CLI_LABEL, useReplyLabels } from './Thread';
import { useEnd } from './use-end';

type Said = { question: string; cli: CliName; answer: string; doing?: string; over?: 'done' | 'stopped' | MessageKey };

export function SideChat({ projectId, cid, clis }: { projectId: string; cid?: string; clis: Cli[] }) {
  const { t } = useI18n();
  // the conversation it was opened from, whichever is shown since; until something is asked, the one shown, and one
  // that begins beside it is its own
  const [about, setAbout] = useState(cid);
  const [side] = useState(() =>
    [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, '0')).join(''),
  );
  const [cli, setCli] = useState<CliName>(clis[0]?.name ?? 'claude');
  const [all, setAll] = useState<Said[]>([]);
  const [text, setText] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  const { ref: list, toEnd } = useEnd(all);
  const stream = useRef<EventSource | null>(null);
  const busy = !!all.length && !all.at(-1)!.over;
  if (about !== cid && (!about || !all.length)) setAbout(cid);
  const other = useQuery<ConvSummary[]>({ queryKey: ['conversations', projectId], enabled: false }).data?.find(
    (c) => about !== cid && c.id === about,
  );
  const at = `/api/projects/${projectId}/side/${side}`;
  useEffect(() => {
    const url = `/api/projects/${projectId}/side/${side}`;
    const forget = (leaving: boolean) =>
      void fetch(url, { method: 'DELETE', credentials: 'same-origin', keepalive: leaving }).catch(() => {});
    // a page that is closed or loaded again runs nothing of ours but this
    const onLeave = () => forget(true);
    window.addEventListener('pagehide', onLeave);
    return () => {
      window.removeEventListener('pagehide', onLeave);
      stream.current?.close();
      // its AI stops, and what it knew goes
      forget(false);
    };
  }, [projectId, side]);
  const last = (change: (s: Said) => Said) => setAll((x) => [...x.slice(0, -1), change(x.at(-1)!)]);

  const ask = async () => {
    const question = text.trim();
    if (!question || busy) return;
    setText('');
    toEnd();
    setAll((x) => [...x, { question, cli, answer: '' }]);
    try {
      const { job } = await api<{ job: string }>(at, { body: { question, cli, conversation: about } });
      const events = new EventSource(`/api/jobs/${job}/events`);
      stream.current = events;
      // what is whole, then what is being written
      let whole = '';
      let live = '';
      const show = () => last((s) => ({ ...s, answer: [whole, live].filter(Boolean).join('\n\n') }));
      // a connection that comes back tells everything again
      events.onopen = () => {
        whole = '';
        live = '';
      };
      // one that cannot (the platform started again) will never say more
      events.onerror = () => {
        if (events.readyState === EventSource.CLOSED) last((s) => (s.over ? s : { ...s, over: 'error_side_lost' }));
      };
      events.onmessage = (m) => {
        const e = JSON.parse(m.data);
        if (e.type === 'live') {
          live = live.slice(0, e.at) + e.text;
          return show();
        }
        if (e.type === 'line') {
          if (e.text.startsWith('said ')) {
            whole = [whole, JSON.parse(e.text.slice(5))].filter(Boolean).join('\n\n');
            live = '';
            show();
          } else if (e.text.startsWith('doing ')) last((s) => ({ ...s, doing: e.text.slice(6) }));
          return;
        }
        events.close();
        const why = e.type === 'failed' ? String(e.error) : '';
        last((s) => ({
          ...s,
          over: !why ? 'done' : why === 'ai_stopped' ? 'stopped' : errorKey(new PlatformError(0, why)),
        }));
      };
    } catch (e) {
      last((s) => ({ ...s, over: errorKey(e) }));
    }
  };
  const stop = () => void api(`${at}/stop`, { body: {} }).catch((e) => toast.error(t(errorKey(e))));
  const use = (answer: string) => {
    updateDraft(draftKey(projectId, cid), (d) => ({ text: d.text.trim() ? `${d.text}\n\n${answer}` : answer }));
    toast.success(t('side_used'));
  };

  return (
    <section aria-label={t('side_title')} className="flex min-h-0 flex-1 flex-col">
      {other ? (
        <p className="truncate border-b px-4 py-2 text-xs text-muted-foreground">
          {t('side_about', { title: other.title || t('ai_conv_untitled') })}
        </p>
      ) : null}
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {all.length ? (
          <ol className="grid gap-6">
            {all.map((s, i) => (
              <li key={i} className="grid gap-3">
                <p
                  className="ms-auto max-w-[85%] rounded-2xl bg-muted px-3.5 py-2 text-sm whitespace-pre-wrap"
                  dir="auto"
                >
                  {s.question}
                </p>
                <Answer said={s} onUse={() => use(s.answer)} />
              </li>
            ))}
          </ol>
        ) : (
          <EmptyState
            className="border-0 py-10"
            icon={<ChatTeardropText />}
            title={t('side_empty')}
            description={t(about ? 'side_lead' : 'side_lead_project')}
          />
        )}
      </div>
      <form
        className="m-3 mt-0 grid gap-2 rounded-xl border bg-card p-2 transition-colors focus-within:border-border-strong"
        onSubmit={(e) => {
          e.preventDefault();
          void ask();
        }}
      >
        <textarea
          ref={box}
          rows={2}
          dir="auto"
          aria-label={t('side_ask')}
          placeholder={t('side_ask')}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            void ask();
          }}
          className="field-sizing-content max-h-40 w-full resize-none bg-transparent px-2 py-1 text-sm outline-none placeholder:text-muted-foreground"
        />
        <div className="flex items-center justify-between gap-2">
          {clis.length > 1 ? (
            <Segmented
              label={t('side_who')}
              value={cli}
              onChange={(v) => setCli(v)}
              options={clis.map((c) => ({ value: c.name as CliName, label: c.name === 'claude' ? 'Claude' : 'Codex' }))}
            />
          ) : (
            <span className="px-2 text-xs text-muted-foreground">{CLI_LABEL[cli]}</span>
          )}
          {busy ? (
            <Button type="button" size="icon-sm" variant="outline" aria-label={t('side_stop')} onClick={stop}>
              <Stop weight="fill" />
            </Button>
          ) : (
            <Button type="submit" size="icon-sm" aria-label={t('side_send')} disabled={!text.trim()}>
              <ArrowUp />
            </Button>
          )}
        </div>
      </form>
    </section>
  );
}

function Answer({ said, onUse }: { said: Said; onUse(): void }) {
  const { t } = useI18n();
  const labels = useReplyLabels();
  const { copied, copy } = useCopy({ text: said.answer });
  return (
    <div className="grid gap-2 text-sm">
      {said.answer ? <ReplyMarkdown text={said.answer} streaming={!said.over} labels={labels} /> : null}
      {!said.over ? (
        <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
          <Spinner size={14} />
          <span className="truncate">{said.doing ? <bdi dir="ltr">{said.doing}</bdi> : t('side_working')}</span>
        </p>
      ) : said.over === 'stopped' ? (
        <p className="text-xs text-muted-foreground">{t('side_stopped')}</p>
      ) : said.over !== 'done' ? (
        <p className="text-destructive">{t(said.over)}</p>
      ) : null}
      {said.over === 'done' && said.answer ? (
        <div className="flex items-center gap-1 text-muted-foreground">
          <Button size="sm" variant="ghost" onClick={() => void copy()}>
            {copied ? <Check /> : <Copy />}
            {t('side_copy')}
          </Button>
          <Button size="sm" variant="ghost" onClick={onUse}>
            <ArrowBendDownLeft className="rtl:-scale-x-100" />
            {t('side_use')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
