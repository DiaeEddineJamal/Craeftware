/* The first picture of a video file, still: only its beginning is fetched. */
export function VideoThumb({ src }: { src: string }) {
  return (
    <video
      key={src}
      src={src.includes('#') ? src : `${src}#t=0.1`}
      preload="metadata"
      muted
      playsInline
      tabIndex={-1}
      aria-hidden
      className="pointer-events-none size-full object-cover"
    />
  );
}
