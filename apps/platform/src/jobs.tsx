/* Following a server job (generating, upgrading): its output lines, then its end. */
import { useEffect, useRef, useState } from 'react';

export type JobEnd = { type: 'done'; result: any } | { type: 'failed'; error: string };

export function useJob(onEnd: (e: JobEnd) => void) {
  const [lines, setLines] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const end = useRef(onEnd);
  useEffect(() => {
    end.current = onEnd;
  });
  const follow = (job: string) => {
    setLines([]);
    setRunning(true);
    const events = new EventSource(`/api/jobs/${job}/events`);
    events.onmessage = (m) => {
      const e = JSON.parse(m.data);
      if (e.type === 'line') return setLines((l) => [...l, e.text]);
      events.close();
      setRunning(false);
      if (e.type === 'failed') setLines((l) => [...l, e.error]);
      end.current(e);
    };
  };
  return { lines, running, follow };
}

/** A job's output, newest line kept in view. */
export function JobLog({ lines }: { lines: string[] }) {
  const last = useRef<HTMLLIElement>(null);
  // braces: scrollIntoView returns a Promise in some browsers, which React would take as a cleanup
  useEffect(() => {
    last.current?.scrollIntoView({ block: 'nearest' });
  }, [lines]);
  if (!lines.length) return null;
  return (
    <ol className="max-h-64 overflow-auto rounded-md bg-muted p-3 font-mono text-xs" dir="ltr" aria-live="polite">
      {lines.map((l, i) => (
        <li key={i} className="whitespace-pre-wrap">
          {l}
        </li>
      ))}
      <li ref={last} aria-hidden />
    </ol>
  );
}
