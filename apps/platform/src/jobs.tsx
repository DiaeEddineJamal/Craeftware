/* Following a server job (generating, upgrading): its output lines, then its end. */
import { useEffect, useRef, useState } from 'react';
import { CodeBlock } from '@craeftware/ui/rare/code-block';
import { CRAEFTWARE_ACCENT } from '@craeftware/ui/theme/brand';
import { useI18n } from '@/i18n/i18n';

export type JobEnd = { type: 'done'; result: any } | { type: 'failed'; error: string };

/**
 * `leaves`: it stops following when what shows it goes (D205), for work found again on coming back. A browser keeps six
 * connections at most, over all its tabs, and one left open for each visit would hold up everything after them.
 */
export function useJob(onEnd: (e: JobEnd) => void, { leaves = false } = {}) {
  // the lines, and the words being written after them (D149): one state, so a finished text takes the place of
  // the words shown so far in the same frame
  const [{ lines, live }, setOutput] = useState({ lines: [] as string[], live: '' });
  const [running, setRunning] = useState(false);
  const end = useRef(onEnd);
  useEffect(() => {
    end.current = onEnd;
  });
  const source = useRef<EventSource>(undefined);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      if (!leaves) return;
      gone.current = true;
      source.current?.close();
    };
  }, [leaves]);
  const follow = (job: string) => {
    // left while its request was on the way
    if (gone.current) return;
    source.current?.close();
    setOutput({ lines: [], live: '' });
    setRunning(true);
    const events = new EventSource(`/api/jobs/${job}/events`);
    source.current = events;
    const finish = (e: JobEnd) => {
      events.close();
      setRunning(false);
      if (e.type === 'failed') setOutput((o) => ({ ...o, lines: [...o.lines, e.error] }));
      end.current(e);
    };
    // connected again after a cut, it is told everything from the start
    events.onopen = () => setOutput({ lines: [], live: '' });
    // closed for good (2): the platform started again and no longer knows it. Otherwise the browser tries again
    events.onerror = () => {
      if (events.readyState === 2) finish({ type: 'failed', error: 'job_lost' });
    };
    events.onmessage = (m) => {
      const e = JSON.parse(m.data);
      if (e.type === 'line') return setOutput((o) => ({ lines: [...o.lines, e.text], live: e.said ? '' : o.live }));
      if (e.type === 'live') return setOutput((o) => ({ ...o, live: o.live.slice(0, e.at) + e.text }));
      finish(e);
    };
  };
  return { lines, live, running, follow };
}

/** A job's output, newest line kept in view: Rare UI's code block as a terminal (D100). */
export function JobLog({ lines }: { lines: string[] }) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  // braces: scrollTo returns a Promise in some browsers, which React would take as a cleanup
  useEffect(() => {
    box.current?.scrollTo?.({ top: box.current.scrollHeight });
  }, [lines]);
  if (!lines.length) return null;
  return (
    <div ref={box} className="max-h-64 overflow-auto rounded-xl" aria-live="polite">
      <CodeBlock
        code={lines.join('\n')}
        language="bash"
        filename={t('job_output')}
        accent={CRAEFTWARE_ACCENT}
        showLineNumbers={false}
        labels={{ copy: t('copy_code'), copied: t('copied'), code: t('code_word') }}
      />
    </div>
  );
}
