/*
 * The Atelier's terminal (DECISIONS.md D115, D116), as in Claude's desktop app: in the right panel
 * beside the browser, stacked under it when both are open. Tabs of shells opened where the AI works
 * (the conversation's working copy) or in the project; a dark surface in both themes, the folder in
 * the prompt, errors in red, a line to type into with its history (up and down), new tab, stop.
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
const ERROR = /\b(error|failed|exception|cannot|not recognized|ENOENT|EADDRINUSE)\b/i;
/** The folder's last part, for the tab and the prompt. */
const folderOf = (cwd: string) => cwd.split(/[\\/]/).filter(Boolean).at(-1) ?? cwd;

function Screen({ id, cwd }: { id: string; cwd: string }) {
  const { t } = useI18n();
  const [text, setText] = useState('');
  const [line, setLine] = useState('');
  const history = useRef<string[]>([]);
  const at = useRef(-1);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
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
  // PowerShell's own prompt lines are dropped: the input shows where it runs
  const lines = text
    .replace(ANSI, '')
    .split(/\r?\n/)
    .filter((l) => !/^PS .*> ?$/.test(l));
  return (
    // a click anywhere puts the cursor on the line, as in a terminal
    <div className="flex min-h-0 flex-1 flex-col bg-[#141413] text-[#e8e6e1]" onClick={() => input.current?.focus()}>
      <div
        ref={box}
        tabIndex={0}
        aria-live="polite"
        aria-label={t('term_output')}
        className="min-h-0 flex-1 overflow-auto px-4 py-3 font-mono text-[12.5px] leading-5 outline-none"
        dir="ltr"
      >
        {lines.map((l, i) => (
          <div key={i} className={cn('break-all whitespace-pre-wrap', ERROR.test(l) && 'text-[#f08a7e]')}>
            {l || ' '}
          </div>
        ))}
      </div>
      <form
        className="flex items-center gap-2 border-t border-white/8 px-4 py-2"
        dir="ltr"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <span aria-hidden className="shrink-0 font-mono text-[12.5px] text-[#d97757]">
          {folderOf(cwd)} ›
        </span>
        <input
          ref={input}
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
          className="min-w-0 flex-1 bg-transparent font-mono text-[12.5px] text-[#e8e6e1] caret-[#d97757] outline-none placeholder:text-white/50"
          placeholder={t('term_placeholder')}
        />
      </form>
    </div>
  );
}

export function TerminalDock({
  projectId,
  conversation,
  fill = false,
  onClose,
}: {
  projectId: string;
  conversation?: string;
  /** Alone in the right panel: it takes all of it; under the browser, the share PanelSplit gives it (D118). */
  fill?: boolean;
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
  const current = tabs.find((x) => x.id === active);
  return (
    <section
      aria-label={t('term_title')}
      className={cn('flex min-h-0 flex-1 flex-col bg-[#141413]', !fill && 'border-t border-border')}
    >
      <div className="flex items-center gap-1 border-b border-white/8 bg-[#1c1b19] px-2 py-1 text-[#e8e6e1]">
        <TerminalWindow aria-hidden className="ms-1 size-4 text-white/70" />
        <div
          role="tablist"
          aria-label={t('term_title')}
          className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={tab.id === active}
              onClick={() => setActive(tab.id)}
              title={tab.cwd}
              className={cn(
                'flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-xs transition-colors',
                tab.id === active ? 'bg-white/10 text-white' : 'text-white/70 hover:text-white',
              )}
            >
              <span className={cn('size-1.5 rounded-full', tab.title === 'copy' ? 'bg-[#d97757]' : 'bg-[#7fb87a]')} />
              {folderOf(tab.cwd)}
              <span className="text-white/60">{t(tab.title === 'copy' ? 'term_kind_copy' : 'term_kind_project')}</span>
            </button>
          ))}
        </div>
        <Button
          size="icon-sm"
          variant="ghost"
          className="text-white/60 hover:bg-white/10 hover:text-white"
          aria-label={t('term_new')}
          onClick={open}
        >
          <Plus />
        </Button>
        {active ? (
          <Button
            size="icon-sm"
            variant="ghost"
            className="text-white/60 hover:bg-white/10 hover:text-white"
            aria-label={t('term_stop')}
            onClick={() => stop(active)}
          >
            <Trash />
          </Button>
        ) : null}
        <Button
          size="icon-sm"
          variant="ghost"
          className="text-white/60 hover:bg-white/10 hover:text-white"
          aria-label={t('term_close')}
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      {current ? (
        <Screen key={current.id} id={current.id} cwd={current.cwd} />
      ) : (
        <p className="p-4 text-sm text-white/70">{t('term_none')}</p>
      )}
    </section>
  );
}
