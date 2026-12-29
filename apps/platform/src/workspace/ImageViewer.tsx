/*
 * An image from the conversation, full screen (D123), as ChatGPT shows one: an X at the end of its top bar
 * and Escape close it, focus stays inside while it is open and goes back to the image after. Its tools
 * select an area or draw on the picture; the person then says what to change, and the marked copy and
 * its mask go back to the AI as attachments with the request.
 */
import { ArrowCounterClockwise, ArrowUp, Eraser, PencilSimple, Selection, X } from '@phosphor-icons/react';
import { Dialog } from 'radix-ui';
import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Button } from '@craeftware/ui/button';
import { cn } from '@craeftware/ui/lib/utils';
import { toast } from '@craeftware/ui/toast';
import { errorKey } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { markedCopies, markedNote, type Mark, type Point } from './image-marks';
import { WentBack } from './secrets';

type Tool = 'rect' | 'path';

export type ViewedImage = { src: string; name: string };

export function ImageViewer({
  image,
  onClose,
  onRequest,
  busy = false,
}: {
  image: ViewedImage | null;
  onClose(): void;
  /** Sends the request with the marked copy (and mask); absent, the viewer only shows the image. */
  onRequest?(text: string, files: File[], note: string): Promise<void> | void;
  /** The AI is still on the last request: a new one waits. */
  busy?: boolean;
}) {
  const { t } = useI18n();
  // whatever opened the viewer (the image in the conversation) has focus back when it closes
  const opener = useRef<HTMLElement | null>(null);
  return (
    <Dialog.Root open={!!image} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-background/95 backdrop-blur-sm" />
        <Dialog.Content
          aria-describedby={undefined}
          onOpenAutoFocus={() => {
            opener.current = document.activeElement as HTMLElement | null;
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            opener.current?.focus();
          }}
          // under the window's own buttons, in the desktop app (D203)
          data-window-drag
          className="fixed inset-0 z-50 flex flex-col pt-[var(--window-bar,0px)] outline-none"
          data-testid="image-viewer"
        >
          {image ? (
            <Viewer
              image={image}
              onRequest={onRequest}
              busy={busy}
              onDone={onClose}
              closeLabel={t('ai_img_view_close')}
            />
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Viewer({
  image,
  onRequest,
  busy,
  onDone,
  closeLabel,
}: {
  image: ViewedImage;
  onRequest?(text: string, files: File[], note: string): Promise<void> | void;
  busy: boolean;
  onDone(): void;
  closeLabel: string;
}) {
  const { t } = useI18n();
  const img = useRef<HTMLImageElement>(null);
  const [tool, setTool] = useState<Tool | null>(null);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [draft, setDraft] = useState<Mark | null>(null);
  const start = useRef<Point | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  const at = (e: ReactPointerEvent<SVGSVGElement>): Point => {
    const box = e.currentTarget.getBoundingClientRect();
    const clamp = (n: number) => Math.min(1, Math.max(0, n));
    return [clamp((e.clientX - box.left) / (box.width || 1)), clamp((e.clientY - box.top) / (box.height || 1))];
  };
  const down = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!tool || e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const p = at(e);
    start.current = p;
    setDraft(tool === 'rect' ? { kind: 'rect', x: p[0], y: p[1], w: 0, h: 0 } : { kind: 'path', points: [p] });
  };
  const move = (e: ReactPointerEvent<SVGSVGElement>) => {
    const from = start.current;
    if (!from || !draft) return;
    const p = at(e);
    setDraft(
      draft.kind === 'rect'
        ? {
            kind: 'rect',
            x: Math.min(from[0], p[0]),
            y: Math.min(from[1], p[1]),
            w: Math.abs(p[0] - from[0]),
            h: Math.abs(p[1] - from[1]),
          }
        : { kind: 'path', points: [...draft.points, p] },
    );
  };
  const up = () => {
    if (draft && (draft.kind === 'rect' ? draft.w > 0.005 && draft.h > 0.005 : draft.points.length > 1))
      setMarks((all) => [...all, draft]);
    start.current = null;
    setDraft(null);
  };

  const send = async () => {
    const asked = text.trim();
    if (!asked || !onRequest || !img.current || busy || sending) return;
    setSending(true);
    try {
      const files = await markedCopies(img.current, marks, image.name);
      await onRequest(asked, files, markedNote(image.name, marks.length > 0));
      onDone();
    } catch (e) {
      if (!(e instanceof WentBack)) toast.error(t(errorKey(e)));
      setSending(false);
    }
  };

  const toolButton = (name: Tool, label: string, Icon: typeof Selection) => (
    <Button
      variant="ghost"
      size="icon-lg"
      aria-label={label}
      title={label}
      aria-pressed={tool === name}
      className={cn(tool === name && 'bg-accent text-foreground')}
      onClick={() => setTool(tool === name ? null : name)}
    >
      <Icon />
    </Button>
  );

  const shapes = [...marks, ...(draft ? [draft] : [])];
  return (
    <>
      <header className="flex items-center gap-2 px-4 py-3">
        <Dialog.Title className="min-w-0 flex-1 truncate text-sm font-medium">{image.name}</Dialog.Title>
        {onRequest ? (
          <div role="toolbar" aria-label={t('ai_img_tools')} className="flex items-center gap-1">
            {toolButton('rect', t('ai_img_tool_select'), Selection)}
            {toolButton('path', t('ai_img_tool_draw'), PencilSimple)}
            <Button
              variant="ghost"
              size="icon-lg"
              aria-label={t('ai_img_tool_undo')}
              title={t('ai_img_tool_undo')}
              disabled={!marks.length}
              onClick={() => setMarks((all) => all.slice(0, -1))}
            >
              <ArrowCounterClockwise className="rtl:-scale-x-100" />
            </Button>
            <Button
              variant="ghost"
              size="icon-lg"
              aria-label={t('ai_img_tool_clear')}
              title={t('ai_img_tool_clear')}
              disabled={!marks.length}
              onClick={() => setMarks([])}
            >
              <Eraser />
            </Button>
          </div>
        ) : null}
        <Dialog.Close asChild>
          <Button variant="outline" size="icon-lg" aria-label={closeLabel} title={closeLabel}>
            <X />
          </Button>
        </Dialog.Close>
      </header>
      <div
        className="flex min-h-0 flex-1 items-center justify-center px-4 pb-4"
        // beside a picture only looked at: closes it, as the X does
        onClick={(e) => !onRequest && e.target === e.currentTarget && onDone()}
      >
        <div className="relative inline-block max-h-full max-w-full">
          <img
            ref={img}
            src={image.src}
            alt={image.name}
            draggable={false}
            className="block max-h-[calc(100dvh-10rem)] max-w-full rounded-lg object-contain select-none"
          />
          <svg
            data-testid="image-marks"
            viewBox="0 0 1 1"
            preserveAspectRatio="none"
            aria-hidden
            className={cn('absolute inset-0 size-full touch-none', tool ? 'cursor-crosshair' : 'pointer-events-none')}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
          >
            {shapes.map((m, i) =>
              m.kind === 'rect' ? (
                <rect
                  key={i}
                  x={m.x}
                  y={m.y}
                  width={m.w}
                  height={m.h}
                  fill="#e5383b26"
                  stroke="#e5383b"
                  strokeWidth={2}
                  vectorEffect="non-scaling-stroke"
                />
              ) : (
                <polyline
                  key={i}
                  points={m.points.map((p) => p.join(',')).join(' ')}
                  fill="none"
                  stroke="#e5383b"
                  strokeWidth={3}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              ),
            )}
          </svg>
        </div>
      </div>
      {onRequest ? (
        <form
          className="mx-auto mb-4 flex w-[min(36rem,calc(100%-2rem))] items-center gap-2 rounded-full border bg-background py-1.5 ps-4 pe-1.5 shadow-sm"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <label className="sr-only" htmlFor="image-change">
            {t('ai_img_change_label')}
          </label>
          <input
            id="image-change"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={marks.length ? t('ai_img_change_placeholder') : t('ai_img_marks_hint')}
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-foreground-subtle"
          />
          <Button
            type="submit"
            size="icon"
            className="rounded-full"
            aria-label={t('ai_img_change_send')}
            title={busy ? t('ai_img_change_busy') : t('ai_img_change_send')}
            disabled={!text.trim() || busy || sending}
          >
            <ArrowUp />
          </Button>
        </form>
      ) : null}
    </>
  );
}
