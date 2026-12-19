/* Following a server job (generating, upgrading): its output lines, then its end. */
import { useEffect, useRef, useState } from 'react';
import { CodeBlock } from '@frescokit/ui/rare/code-block';
import { FRESCOKIT_ACCENT } from '@frescokit/ui/theme/brand';
import { useI18n } from '@/i18n/i18n';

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
        accent={FRESCOKIT_ACCENT}
        showLineNumbers={false}
        labels={{ copy: t('copy_code'), copied: t('copied'), code: t('code_word') }}
      />
    </div>
  );
}
