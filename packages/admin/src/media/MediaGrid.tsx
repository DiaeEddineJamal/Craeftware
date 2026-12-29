/*
 * The media grid, shared by the library and the pickers: kind filter, name search, upload with the
 * button or by dropping files anywhere on it.
 */
import { Check, File as FileIcon, ImagesSquare, MagnifyingGlass, Play, UploadSimple } from '@phosphor-icons/react';
import { EmptyState, Skeleton } from '@craeftware/ui/empty-state';
import { useRef, useState, type ReactNode } from 'react';
import { toast } from '@craeftware/ui/toast';
import { ApiError } from '@/api/client';
import { useI18n } from '@/i18n/i18n';
import { Button } from '@craeftware/ui/button';
import { Input } from '@craeftware/ui/input';
import { Segmented } from '@craeftware/ui/segmented';
import { cn } from '@craeftware/ui/lib/utils';
import { VideoThumb } from './VideoThumb';
import { isImage, isVideo, useMedia, useUpload, type Media, type MediaKind } from './media';

export const ACCEPT = 'image/*,video/mp4,video/webm,application/pdf';

export function MediaGrid({
  kind: fixedKind,
  selected,
  chosen,
  onSelect,
  toolbar,
}: {
  /** A picker shows one kind only. */
  kind?: MediaKind;
  selected?: string;
  /** Several at once: the addresses chosen so far. `onSelect` then adds one or takes it away. */
  chosen?: readonly string[];
  onSelect(m: Media): void;
  toolbar?: ReactNode;
}) {
  const { t } = useI18n();
  const [kind, setKind] = useState<MediaKind>(fixedKind ?? '');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const media = useMedia(fixedKind ?? kind);
  const upload = useUpload();

  const send = async (files: FileList | File[]) => {
    if (!files.length) return;
    setBusy(true);
    try {
      const out = await upload(files);
      toast.success(t('uploaded', { n: out.length }));
      if (chosen) out.forEach(onSelect);
      else if (out.length === 1 && fixedKind) onSelect(out[0]!);
    } catch (e) {
      toast.error(e instanceof ApiError && e.message ? e.message : t('error_network'));
    } finally {
      setBusy(false);
    }
  };
  const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const list = (media.data ?? []).filter((m) => !q || norm(`${m.original_name} ${m.alt ?? ''}`).includes(norm(q)));

  const on = (m: Media) => (chosen ? chosen.includes(m.url) : selected === m.url);

  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col gap-4"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void send(e.dataTransfer.files);
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        {fixedKind ? null : (
          <Segmented
            label={t('kind_all')}
            value={kind || 'all'}
            onChange={(v) => setKind(v === 'all' ? '' : (v as MediaKind))}
            options={[
              { value: 'all', label: t('kind_all') },
              { value: 'image', label: t('kind_images') },
              { value: 'video', label: t('kind_videos') },
              { value: 'file', label: t('kind_files') },
            ]}
          />
        )}
        <Input
          icon={<MagnifyingGlass />}
          className="w-full sm:w-56"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t('filter')}
          aria-label={t('filter')}
        />
        <div className="ms-auto flex items-center gap-2">
          {toolbar}
          <Button variant="outline" onClick={() => input.current?.click()} disabled={busy}>
            <UploadSimple data-icon="inline-start" />
            {busy ? t('uploading') : t('upload')}
          </Button>
          <input
            ref={input}
            type="file"
            multiple
            hidden
            accept={fixedKind === 'image' ? 'image/*' : fixedKind === 'video' ? 'video/mp4,video/webm' : ACCEPT}
            onChange={(e) => {
              if (e.target.files) void send(e.target.files);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {media.isPending ? (
        <div role="status" className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3">
          <span className="sr-only">{t('loading')}</span>
          {Array.from({ length: 10 }, (_, i) => (
            <div key={i} className="overflow-hidden rounded-lg border">
              <Skeleton className="aspect-[4/3] w-full rounded-none" />
              <Skeleton className="mx-2 my-2.5 h-3 w-2/3" />
            </div>
          ))}
        </div>
      ) : list.length === 0 ? (
        <EmptyState icon={<ImagesSquare />} title={t('media_empty')} description={t('media_empty_lead')} />
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3">
          {list.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => onSelect(m)}
                aria-pressed={on(m)}
                className={cn(
                  'group flex w-full flex-col overflow-hidden rounded-lg border bg-card text-start hover:border-border-strong',
                  on(m) && 'border-primary ring-2 ring-primary/40',
                )}
              >
                <span className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden bg-muted">
                  {isImage(m) ? (
                    <img src={m.url} alt={m.alt ?? ''} loading="lazy" className="size-full object-cover" />
                  ) : isVideo(m) ? (
                    <>
                      <VideoThumb src={m.url} />
                      <span className="absolute flex size-8 items-center justify-center rounded-full bg-background/90 text-foreground">
                        <Play weight="fill" className="size-3.5" />
                      </span>
                    </>
                  ) : (
                    <FileIcon className="size-7 text-muted-foreground" />
                  )}
                  {chosen && on(m) ? (
                    <span className="absolute end-1.5 top-1.5 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                      <Check weight="bold" className="size-3" />
                    </span>
                  ) : null}
                </span>
                <span className="truncate px-2 py-1.5 text-xs" dir="auto">
                  {m.original_name || m.filename}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {over ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-xl border-2 border-dashed border-primary bg-primary-soft/80 font-medium">
          {t('drop_here')}
        </div>
      ) : null}
    </div>
  );
}
