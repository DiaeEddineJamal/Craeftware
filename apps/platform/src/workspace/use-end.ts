/*
 * A list that follows its end while the person is there (DECISIONS.md D203): what they scrolled up to stays put, and
 * one that was hidden behind another tab comes back at its latest.
 */
import { useCallback, useEffect, useRef } from 'react';

export function useEnd(what: unknown) {
  const box = useRef<HTMLElement | null>(null);
  const there = useRef(true);
  const toEnd = useCallback(() => {
    there.current = true;
    box.current?.scrollTo?.({ top: box.current.scrollHeight });
  }, []);
  const ref = useCallback(
    (el: HTMLElement | null) => {
      box.current = el;
      if (!el) return;
      // hidden, it has no height and its scroll says nothing
      const onScroll = () => {
        if (el.clientHeight) there.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
      };
      el.addEventListener('scroll', onScroll, { passive: true });
      const seen = new ResizeObserver(() => el.clientHeight && there.current && toEnd());
      seen.observe(el);
      return () => {
        el.removeEventListener('scroll', onScroll);
        seen.disconnect();
      };
    },
    [toEnd],
  );
  useEffect(() => {
    if (there.current) toEnd();
  }, [what, toEnd]);
  return { ref, toEnd };
}
