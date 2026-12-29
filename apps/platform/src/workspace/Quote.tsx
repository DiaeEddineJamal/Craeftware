/*
 * Quoting part of a reply (DECISIONS.md D158): words selected in an AI's answer get a Quote button beside
 * them, or Ctrl+Shift+9; they go in the message box as a quotation.
 */
import { Quotes } from '@phosphor-icons/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@craeftware/ui/button';
import { useI18n } from '@/i18n/i18n';

const LONGEST = 2000;
/** The words selected in one reply, and where they are. */
function selected(): { text: string; of?: string; x: number; y: number } | null {
  const s = getSelection();
  const text = s && !s.isCollapsed ? String(s).trim() : '';
  if (!s || !text) return null;
  // an answer, or an artifact shown beside it (D198)
  const replyOf = (n: Node | null) =>
    (n instanceof Element ? n : n?.parentElement)?.closest<HTMLElement>(
      '[data-slot="message"][data-from="assistant"], [data-quotable]',
    );
  const reply = replyOf(s.anchorNode);
  if (!reply || reply !== replyOf(s.focusNode)) return null;
  const r = s.getRangeAt(0).getBoundingClientRect();
  return { text, of: reply.dataset.quotable, x: r.left + r.width / 2, y: r.top };
}
export const asQuote = (text: string) =>
  `${(text.length > LONGEST ? `${text.slice(0, LONGEST)}…` : text)
    .split(/\n+/)
    .map((l) => `> ${l}`)
    .join('\n')}\n\n`;

export function QuoteButton({ onQuote }: { onQuote(quote: string): void }) {
  const { t } = useI18n();
  const [at, setAt] = useState<ReturnType<typeof selected>>(null);
  const latest = useRef(onQuote);
  useEffect(() => {
    latest.current = onQuote;
  });
  const quote = useCallback(() => {
    const now = selected();
    if (!now) return false;
    getSelection()?.removeAllRanges();
    setAt(null);
    latest.current((now.of ? `${now.of}:\n` : '') + asQuote(now.text));
    return true;
  }, []);
  useEffect(() => {
    // shown once the selection is made, not while it is dragged
    let held = false;
    const show = () => setAt(held ? null : selected());
    const down = () => (held = true);
    const up = () => {
      held = false;
      setTimeout(show, 0);
    };
    const hide = () => setAt(null);
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.code === 'Digit9' && quote()) e.preventDefault();
    };
    document.addEventListener('selectionchange', show);
    document.addEventListener('pointerdown', down);
    document.addEventListener('pointerup', up);
    document.addEventListener('scroll', hide, true);
    window.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('selectionchange', show);
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('scroll', hide, true);
      window.removeEventListener('keydown', key);
    };
  }, [quote]);
  if (!at) return null;
  return createPortal(
    <Button
      size="sm"
      variant="outline"
      title={`${t(at.of ? 'art_ask' : 'ai_quote')} (Ctrl Shift 9)`}
      // a point on the screen, the same in both directions of writing
      style={{ position: 'fixed', left: at.x, top: Math.max(8, at.y - 40), transform: 'translateX(-50%)' }}
      className="z-40 bg-popover shadow-md"
      onPointerDown={(e) => {
        // the selection stays
        e.preventDefault();
        e.stopPropagation();
      }}
      onClick={quote}
    >
      <Quotes />
      {t(at.of ? 'art_ask' : 'ai_quote')}
    </Button>,
    document.body,
  );
}
