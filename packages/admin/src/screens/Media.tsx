/* The media library: every file, its details, alt text, address and deletion. */
import { Copy, File as FileIcon, FilmStrip, Trash } from '@phosphor-icons/react';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from '@craeftware/ui/toast';
import { api, ApiError } from '@/api/client';
import { useCrumbs } from '@/app/crumbs';
import { formatDate } from '@/app/format';
import { can, useSession } from '@/app/session';
import { useStats } from '@/app/Shell';
import { useI18n } from '@/i18n/i18n';
import { MediaGrid } from '@/media/MediaGrid';
import { fileSize, isImage, isVideo, type Media } from '@/media/media';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@craeftware/ui/dialog';
import { Button } from '@craeftware/ui/button';
import { Input } from '@craeftware/ui/input';
import { Label } from '@craeftware/ui/label';
import { cn } from '@craeftware/ui/lib/utils';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@craeftware/ui/sheet';

export function MediaLibrary() {
  const { t } = useI18n();
  const [open, setOpen] = useState<Media | null>(null);
  useCrumbs([{ label: t('nav_media') }]);
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-5 p-6">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <p className="text-sm text-muted-foreground">{t('media_lead')}</p>
        <Room />
      </div>
      <MediaGrid onSelect={setOpen} />
      <Details media={open} onClose={() => setOpen(null)} />
    </div>
  );
}

/** The room the files take, when the project has a limit. */
function Room() {
  const { t, locale } = useI18n();
  const media = useStats().data?.media;
  if (!media?.max) return null;
  const used = Number(media.size);
  const part = Math.min(1, used / media.max);
  const text = t('media_room', { used: fileSize(used, locale), max: fileSize(media.max, locale) });
  return (
    <div className="w-full sm:w-56">
      <p className="mb-1.5 text-xs text-muted-foreground">{text}</p>
      <div
        role="meter"
        aria-label={text}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(part * 100)}
        className="h-1.5 overflow-hidden rounded-full bg-muted"
      >
        <div
          className={cn('h-full rounded-full', part >= 0.9 ? 'bg-destructive' : 'bg-foreground/60')}
          style={{ width: `${part * 100}%` }}
        />
      </div>
    </div>
  );
}

function Details({ media: m, onClose }: { media: Media | null; onClose(): void }) {
  const { t, locale } = useI18n();
  const { data: me } = useSession();
  const qc = useQueryClient();
  const [alt, setAlt] = useState('');
  const [shown, setShown] = useState<Media | null>(null);
  const [confirm, setConfirm] = useState(false);
  if (m && m !== shown) {
    setShown(m);
    setAlt(m.alt ?? '');
  }
  const editable = can(me, 'media');
  const absolute = m ? new URL(m.url, location.origin).href : '';
  return (
    <Sheet open={!!m} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        {m ? (
          <>
            <SheetHeader>
              <SheetTitle className="break-all" dir="auto">
                {m.original_name || m.filename}
              </SheetTitle>
              <SheetDescription className="sr-only">{m.mime}</SheetDescription>
            </SheetHeader>
            <div className="flex flex-col gap-5 px-4 pb-6">
              <div className="flex items-center justify-center overflow-hidden rounded-lg border bg-muted">
                {isImage(m) ? (
                  <img src={m.url} alt={m.alt ?? ''} className="max-h-72 w-auto" />
                ) : isVideo(m) ? (
                  <video src={m.url} controls className="max-h-72 w-full" />
                ) : (
                  <span className="flex h-32 items-center">
                    {m.mime.startsWith('video') ? <FilmStrip className="size-10" /> : <FileIcon className="size-10" />}
                  </span>
                )}
              </div>
              <dl className="grid grid-cols-[6rem_1fr] gap-y-1.5 text-sm">
                <dt className="text-muted-foreground">{t('file_type')}</dt>
                <dd dir="ltr" className="text-start">
                  {m.mime}
                </dd>
                <dt className="text-muted-foreground">{t('file_size')}</dt>
                <dd>{fileSize(m.size, locale)}</dd>
                <dt className="text-muted-foreground">{t('file_added')}</dt>
                <dd>{formatDate(m.created_at, locale)}</dd>
              </dl>
              <div className="flex gap-2">
                <Input
                  readOnly
                  dir="ltr"
                  value={absolute}
                  aria-label={t('copy_address')}
                  onFocus={(e) => e.target.select()}
                />
                <Button
                  variant="outline"
                  size="icon"
                  aria-label={t('copy_address')}
                  onClick={async () => {
                    await navigator.clipboard.writeText(absolute);
                    toast.success(t('copied'));
                  }}
                >
                  <Copy />
                </Button>
              </div>
              {isImage(m) ? (
                <form
                  className="grid gap-1.5"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await api(`/api/admin/media/${m.id}`, { method: 'PUT', body: { alt } });
                      void qc.invalidateQueries({ queryKey: ['media'] });
                      toast.success(t('saved'));
                    } catch (x) {
                      toast.error(x instanceof ApiError && x.message ? x.message : t('error_network'));
                    }
                  }}
                >
                  <Label htmlFor="alt">{t('image_alt')}</Label>
                  <Input
                    id="alt"
                    dir="auto"
                    value={alt}
                    onChange={(e) => setAlt(e.target.value)}
                    disabled={!editable}
                  />
                  <p className="text-xs text-muted-foreground">{t('image_alt_help')}</p>
                  {editable ? (
                    <Button type="submit" variant="outline" className="self-start" disabled={alt === (m.alt ?? '')}>
                      {t('save')}
                    </Button>
                  ) : null}
                </form>
              ) : null}
              {editable ? (
                <Button variant="destructive" className="self-start" onClick={() => setConfirm(true)}>
                  <Trash data-icon="inline-start" />
                  {t('delete')}
                </Button>
              ) : null}
            </div>
            <AlertDialog open={confirm} onOpenChange={setConfirm}>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{t('delete_title', { name: m.original_name || m.filename })}</AlertDialogTitle>
                  <AlertDialogDescription>{t('media_delete_text')}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                  <AlertDialogAction
                    variant="destructive"
                    onClick={async () => {
                      try {
                        await api(`/api/admin/media/${m.id}`, { method: 'DELETE' });
                        void qc.invalidateQueries({ queryKey: ['media'] });
                        void qc.invalidateQueries({ queryKey: ['stats'] });
                        toast.success(t('deleted'));
                        onClose();
                      } catch (x) {
                        toast.error(x instanceof ApiError && x.message ? x.message : t('error_network'));
                      }
                    }}
                  >
                    {t('delete')}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
