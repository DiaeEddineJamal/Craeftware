/*
 * A video: a file of the library, or an address on YouTube or Vimeo. Its settings appear once there
 * is one. Nothing of YouTube or Vimeo loads here either: their thumbnail would.
 */
import { FilmStrip, Play, YoutubeLogo } from '@phosphor-icons/react';
import { useId } from 'react';
import { videoSource, type VideoValue } from '@craeftware/schema';
import { useI18n } from '@/i18n/i18n';
import { MediaPicker } from '@/media/MediaPicker';
import { VideoThumb } from '@/media/VideoThumb';
import { Button } from '@craeftware/ui/button';
import { Input } from '@craeftware/ui/input';
import { Segmented } from '@craeftware/ui/segmented';
import { Switch } from '@craeftware/ui/switch';
import { embedAddress } from './LinkPicker';

export function VideoEditor({
  id,
  value,
  describedBy,
  onChange,
}: {
  id: string;
  value: VideoValue | undefined;
  describedBy?: string;
  onChange(v: VideoValue): void;
}) {
  const { t } = useI18n();
  const own = useId();
  const v = value ?? { src: '' };
  const source = videoSource(v.src);
  const hosted = source && source.kind !== 'file' ? (source.kind === 'youtube' ? 'YouTube' : 'Vimeo') : '';
  return (
    <div className="@container rounded-lg border p-3">
      <div className="flex flex-col gap-3 @sm:flex-row">
        <MediaPicker kind="video" selected={v.src} onPick={(m) => onChange({ ...v, src: m.url })}>
          <button
            type="button"
            aria-label={t('choose_video')}
            className="relative flex aspect-video w-full shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted text-muted-foreground outline-none hover:ring-2 hover:ring-ring/50 focus-visible:ring-2 focus-visible:ring-ring @sm:w-36 @sm:self-start"
          >
            {v.poster ? (
              <img src={v.poster} alt="" className="size-full object-cover" />
            ) : source?.kind === 'file' ? (
              <VideoThumb src={source.src} />
            ) : hosted ? (
              <span className="flex flex-col items-center gap-1 text-xs">
                {source?.kind === 'youtube' ? <YoutubeLogo className="size-6" /> : <FilmStrip className="size-6" />}
                {hosted}
              </span>
            ) : (
              <FilmStrip className="size-6" />
            )}
            {source && (v.poster || source.kind === 'file') ? (
              <span className="absolute flex size-8 items-center justify-center rounded-full bg-background/90 text-foreground">
                <Play weight="fill" className="size-3.5" />
              </span>
            ) : null}
          </button>
        </MediaPicker>
        <div className="grid min-w-0 flex-1 content-start gap-2">
          <div className="flex gap-2">
            <Input
              id={id}
              dir="ltr"
              className="min-w-0 flex-1"
              aria-label={t('video_address')}
              aria-describedby={describedBy}
              placeholder={t('video_address')}
              value={v.src}
              onChange={(e) => onChange({ ...v, src: embedAddress(e.target.value) })}
            />
            <MediaPicker kind="video" selected={v.src} onPick={(m) => onChange({ ...v, src: m.url })}>
              <Button type="button" variant="outline">
                {t('choose')}
              </Button>
            </MediaPicker>
          </div>
          {source || v.poster ? (
            <>
              <div className="flex gap-2">
                <Input
                  dir="ltr"
                  className="min-w-0 flex-1"
                  aria-label={t('video_poster')}
                  placeholder={t('video_poster')}
                  value={v.poster ?? ''}
                  onChange={(e) => onChange({ ...v, poster: e.target.value })}
                />
                <MediaPicker kind="image" selected={v.poster} onPick={(m) => onChange({ ...v, poster: m.url })}>
                  <Button type="button" variant="outline">
                    {t('choose')}
                  </Button>
                </MediaPicker>
              </div>
              <Input
                aria-label={t('video_alt')}
                placeholder={t('video_alt')}
                title={t('video_alt_help')}
                dir="auto"
                value={v.alt ?? ''}
                onChange={(e) => onChange({ ...v, alt: e.target.value })}
              />
            </>
          ) : null}
        </div>
      </div>
      {hosted ? (
        <p className="mt-3 border-t pt-3 text-xs text-pretty text-muted-foreground">
          {t('video_hosted', { name: hosted })}
        </p>
      ) : source ? (
        <div className="mt-3 grid gap-2.5 border-t pt-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Segmented
              label={t('video_playback')}
              value={v.playback === 'auto' ? 'auto' : 'click'}
              onChange={(playback) => onChange({ ...v, playback })}
              options={[
                { value: 'click', label: t('video_click') },
                { value: 'auto', label: t('video_auto') },
              ]}
            />
            <Switch
              checked={!!v.loop}
              onCheckedChange={(loop) => onChange({ ...v, loop })}
              label={t('video_loop')}
              className="text-sm"
            />
          </div>
          {v.playback === 'auto' ? (
            <p id={own} className="text-xs text-pretty text-muted-foreground">
              {t('video_auto_help')}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
