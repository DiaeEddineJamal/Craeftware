/*
 * The Atelier's terminal (DECISIONS.md D115, D116), as in Claude's desktop app: in the right panel,
 * each in a tab of its own (D203). A shell opened where the AI works
 * (the conversation's working copy) or in the project; a dark surface in both themes, the folder in
 * the prompt, errors in red, a line to type into with its history (up and down), new tab, stop.
 */
import { useEffect, useRef, useState } from 'react';
import { Button } from '@craeftware/ui/button';
import { cn } from '@craeftware/ui/lib/utils';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { useEnd } from './use-end';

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
  const { ref: box, toEnd } = useEnd(text);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const events = new EventSource(`/api/terminals/${id}/events`);
    events.onmessage = (m) => setText((prev) => (prev + JSON.parse(m.data)).slice(-200_000));
    return () => events.close();
  }, [id]);
  const send = () => {
    const l = line;
    setLine('');
    if (l.trim()) history.current = [...history.current.filter((h) => h !== l), l].slice(-100);
    at.current = -1;
    toEnd();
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

/**
 * One terminal, in a tab of its own (D203). It goes on while the page is away: `id` is the one the tab had, taken up
 * again when its shell is still there.
 */
export function TerminalView({
  projectId,
  conversation,
  id,
  onOpen,
}: {
  projectId: string;
  conversation?: string;
  id?: string;
  onOpen(terminal: string): void;
}) {
  const { t } = useI18n();
  const [shell, setShell] = useState<TerminalInfo | null>(null);
  const [failed, setFailed] = useState(false);
  const opened = useRef(false);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  const open = async () => {
    setFailed(false);
    try {
      const there = id ? (await api<TerminalInfo[]>('/api/terminals')).find((x) => x.id === id && x.alive) : undefined;
      const s = there ?? (await api<TerminalInfo>(`/api/projects/${projectId}/terminals`, { body: { conversation } }));
      // its tab was closed before the shell answered: nothing would ever stop it
      if (gone.current) return void api(`/api/terminals/${s.id}`, { method: 'DELETE' }).catch(() => {});
      setShell(s);
      onOpen(s.id);
    } catch (e) {
      setFailed(true);
      toast.error(t(errorKey(e)));
    }
  };
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    void open();
    // once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <section aria-label={t('term_title')} className="flex min-h-0 flex-1 flex-col bg-[#141413]">
      {shell ? (
        <>
          <p className="flex items-center gap-2 border-b border-white/8 px-4 py-1.5 font-mono text-xs text-white/60">
            <span
              aria-hidden
              className={cn('size-1.5 shrink-0 rounded-full', shell.title === 'copy' ? 'bg-[#d97757]' : 'bg-[#7fb87a]')}
            />
            <bdi dir="ltr" className="truncate" title={shell.cwd}>
              {shell.cwd}
            </bdi>
            <span className="ms-auto shrink-0">
              {t(shell.title === 'copy' ? 'term_kind_copy' : 'term_kind_project')}
            </span>
          </p>
          <Screen id={shell.id} cwd={shell.cwd} />
        </>
      ) : failed ? (
        <div className="grid justify-items-start gap-3 p-4">
          <p className="text-sm text-white/70">{t('term_none')}</p>
          <Button size="sm" variant="outline" onClick={() => void open()}>
            {t('retry')}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
