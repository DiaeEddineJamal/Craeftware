/*
 * The Atelier's terminal dock (DECISIONS.md D115), as in Claude's desktop app: tabs of shells opened
 * where the AI works (the conversation's working copy) or in the project; live output, a line to type
 * into with its history (up and down), a new tab, stop.
 */
import { Plus, TerminalWindow, Trash, X } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@frescokit/ui/button';
import { cn } from '@frescokit/ui/lib/utils';
import { toast } from '@frescokit/ui/toast';
import { api, errorKey } from '@/api';
import { useI18n } from '@/i18n/i18n';

type TerminalInfo = { id: string; cwd: string; title: string; alive: boolean };

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07/g;

function Screen({ id }: { id: string }) {
  const { t } = useI18n();
  const [text, setText] = useState('');
  const [line, setLine] = useState('');
  const history = useRef<string[]>([]);
  const at = useRef(-1);
  const box = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const events = new EventSource(`/api/terminals/${id}/events`);
    events.onmessage = (m) => setText((prev) => (prev + JSON.parse(m.data)).slice(-200_000));
    return () => events.close();
  }, [id]);
  useEffect(() => {
    box.current?.scrollTo?.({ top: box.current.scrollHeight });
  }, [text]);
  const send = () => {
    const l = line;
    setLine('');
    if (l.trim()) history.current = [...history.current.filter((h) => h !== l), l].slice(-100);
    at.current = -1;
    void api(`/api/terminals/${id}/input`, { body: { line: l } }).catch((e) => toast.error(t(errorKey(e))));
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <pre
        ref={box}
        aria-live="polite"
        tabIndex={0}
        aria-label={t('term_output')}
        className="min-h-0 flex-1 overflow-auto px-3 py-2 font-mono text-xs leading-5 whitespace-pre-wrap text-foreground/90"
        dir="ltr"
      >
        {text.replace(ANSI, '')}
      </pre>
      <form
        className="flex items-center gap-2 border-t px-3 py-1.5"
        dir="ltr"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <span aria-hidden className="font-mono text-xs text-primary">
          ›
        </span>
        <input
          aria-label={t('term_input')}
          value={line}
          onChange={(e) => setLine(e.target.value)}
          onKeyDown={(e) => {
            const h = history.current;
            if (e.key === 'ArrowUp' && h.length) {
              at.current = at.current < 0 ? h.length - 1 : Math.max(0, at.current - 1);
              setLine(h[at.current]!);
              e.preventDefault();
            } else if (e.key === 'ArrowDown' && at.current >= 0) {
              at.current = at.current + 1;
              setLine(at.current < h.length ? h[at.current]! : '');
              if (at.current >= h.length) at.current = -1;
              e.preventDefault();
            }
          }}
          spellCheck={false}
          autoComplete="off"
          className="min-w-0 flex-1 bg-transparent font-mono text-xs outline-none placeholder:text-foreground-subtle"
          placeholder={t('term_placeholder')}
        />
      </form>
    </div>
  );
}

export function TerminalDock({
  projectId,
  conversation,
  onClose,
}: {
  projectId: string;
  conversation?: string;
  onClose(): void;
}) {
  const { t } = useI18n();
  const [tabs, setTabs] = useState<TerminalInfo[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const opened = useRef(false);
  const open = () =>
    void api<TerminalInfo>(`/api/projects/${projectId}/terminals`, { body: { conversation } })
      .then((tab) => {
        setTabs((all) => [...all, tab]);
        setActive(tab.id);
      })
      .catch((e) => toast.error(t(errorKey(e))));
  const stop = (id: string) =>
    void api(`/api/terminals/${id}`, { method: 'DELETE' }).finally(() => {
      setTabs((all) => {
        const rest = all.filter((x) => x.id !== id);
        setActive((a) => (a === id ? (rest.at(-1)?.id ?? null) : a));
        return rest;
      });
    });
  // the first terminal opens with the dock
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    open();
    // once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <section aria-label={t('term_title')} className="flex h-72 min-h-0 flex-col border-t bg-background-subtle">
      <div className="flex items-center gap-1 border-b px-2 py-1">
        <TerminalWindow aria-hidden className="ms-1 size-4 text-muted-foreground" />
        <div
          role="tablist"
          aria-label={t('term_title')}
          className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
        >
          {tabs.map((tab, i) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={tab.id === active}
              onClick={() => setActive(tab.id)}
              title={tab.cwd}
              className={cn(
                'shrink-0 rounded-md px-2.5 py-1 text-xs transition-colors',
                tab.id === active
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t(tab.title === 'copy' ? 'term_tab_copy' : 'term_tab_project', { n: i + 1 })}
            </button>
          ))}
        </div>
        <Button size="icon-sm" variant="ghost" aria-label={t('term_new')} onClick={open}>
          <Plus />
        </Button>
        {active ? (
          <Button size="icon-sm" variant="ghost" aria-label={t('term_stop')} onClick={() => stop(active)}>
            <Trash />
          </Button>
        ) : null}
        <Button size="icon-sm" variant="ghost" aria-label={t('term_close')} onClick={onClose}>
          <X />
        </Button>
      </div>
      {active ? (
        <Screen key={active} id={active} />
      ) : (
        <p className="p-4 text-sm text-muted-foreground">{t('term_none')}</p>
      )}
    </section>
  );
}
