/* A dialog to choose an image, a video or a file from the library (or upload one) for a field. */
import { useState, type ReactElement } from 'react';
import { useI18n } from '@/i18n/i18n';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@craeftware/ui/dialog';
import { Button } from '@craeftware/ui/button';
import { MediaGrid } from './MediaGrid';
import type { Media, MediaKind } from './media';

export function MediaPicker({
  kind,
  selected,
  onPick,
  onPickMany,
  children,
}: {
  kind: Exclude<MediaKind, ''>;
  selected?: string;
  onPick?(m: Media): void;
  /** Lets several be chosen, in the order they are clicked. */
  onPickMany?(m: Media[]): void;
  children: ReactElement;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<Media[]>([]);
  const show = (o: boolean) => {
    setChosen([]);
    setOpen(o);
  };
  const title = onPickMany
    ? t('choose_images')
    : kind === 'image'
      ? t('choose_image')
      : kind === 'video'
        ? t('choose_video')
        : t('choose_file');
  return (
    <Dialog open={open} onOpenChange={show}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="flex max-h-[85svh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="sr-only">{t('media_lead')}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <MediaGrid
            kind={kind}
            selected={selected}
            chosen={onPickMany ? chosen.map((m) => m.url) : undefined}
            onSelect={(m) => {
              if (onPickMany)
                return setChosen((c) => (c.some((x) => x.id === m.id) ? c.filter((x) => x.id !== m.id) : [...c, m]));
              onPick?.(m);
              show(false);
            }}
          />
        </div>
        {onPickMany ? (
          <DialogFooter>
            <Button
              type="button"
              disabled={!chosen.length}
              onClick={() => {
                onPickMany(chosen);
                show(false);
              }}
            >
              {chosen.length ? t('add_images_n', { n: chosen.length }) : t('add_item')}
            </Button>
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/** Click to set the point of the image that stays visible when it is cropped ("x% y%"). */
export function FocusPoint({
  src,
  value,
  onChange,
}: {
  src: string;
  value?: string;
  onChange(position: string): void;
}) {
  const { t } = useI18n();
  const [x, y] = (value ?? '50% 50%').split(' ').map((v) => parseFloat(v) || 50);
  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        aria-label={t('focus_point')}
        title={t('focus_help')}
        className="relative w-full max-w-sm cursor-crosshair overflow-hidden rounded-md border"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const px = Math.round(((e.clientX - r.left) / r.width) * 100);
          const py = Math.round(((e.clientY - r.top) / r.height) * 100);
          onChange(`${Math.min(100, Math.max(0, px))}% ${Math.min(100, Math.max(0, py))}%`);
        }}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 10 : 2;
          const move: Record<string, [number, number]> = {
            ArrowLeft: [-step, 0],
            ArrowRight: [step, 0],
            ArrowUp: [0, -step],
            ArrowDown: [0, step],
          };
          const d = move[e.key];
          if (!d) return;
          e.preventDefault();
          const clamp = (n: number) => Math.min(100, Math.max(0, Math.round(n)));
          onChange(`${clamp(x! + d[0])}% ${clamp(y! + d[1])}%`);
        }}
      >
        <img src={src} alt="" className="block w-full" />
        {/* physical position on purpose: it marks a point of the picture, which never mirrors */}
        <span
          aria-hidden
          className="absolute size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.4)]"
          style={{ left: `${x}%`, top: `${y}%` }}
        />
      </button>
      <p className="text-xs text-muted-foreground">{t('focus_help')}</p>
    </div>
  );
}
