/*
 * What a video field holds: a file, or a video on YouTube or Vimeo, whatever the form of the
 * address pasted (the page, the short link, the embed). Sites use it to choose between `<video>` and
 * a frame. A frame loads another company's page: only after the visitor asked for it (law 09-08).
 */
export type VideoSource =
  | { kind: 'file'; src: string }
  | { kind: 'youtube' | 'vimeo'; id: string; /** For the frame's `src`. */ embed: string };

export function videoSource(address: string | undefined | null): VideoSource | null {
  const src = address?.trim();
  if (!src) return null;
  const file: VideoSource = { kind: 'file', src };
  if (!/^https?:\/\//i.test(src)) return file;
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return file;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, '');
  const path = url.pathname.split('/').filter(Boolean);
  if (host === 'youtu.be' || host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const id =
      host === 'youtu.be'
        ? path[0]
        : ['embed', 'shorts', 'live'].includes(path[0] ?? '')
          ? path[1]
          : url.searchParams.get('v');
    if (id && /^[\w-]{6,20}$/.test(id))
      return { kind: 'youtube', id, embed: `https://www.youtube-nocookie.com/embed/${id}` };
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const at = path.findIndex((x) => /^\d{5,}$/.test(x));
    const id = path[at];
    if (id) {
      // an unlisted video has a second code, which its player needs
      const hash = url.searchParams.get('h') ?? path[at + 1];
      const h = hash && /^[0-9a-f]{6,20}$/i.test(hash) ? `&h=${hash}` : '';
      return { kind: 'vimeo', id, embed: `https://player.vimeo.com/video/${id}?dnt=1${h}` };
    }
  }
  return file;
}
