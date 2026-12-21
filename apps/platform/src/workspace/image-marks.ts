/*
 * Marks drawn on an image in the viewer (D123): an area selected or lines drawn, kept in fractions of the
 * image so they fit any size it is shown at; turned into the two pictures sent back to the AI: a copy with
 * the marks on it, and a mask (white where marked, black elsewhere), at the image's own resolution.
 */

export type Point = [number, number];
export type Mark = { kind: 'rect'; x: number; y: number; w: number; h: number } | { kind: 'path'; points: Point[] };

/** The marks' colour on the copy: a red that reads on most pictures. */
const INK = '#e5383b';

/** The file name's stem: "hero.png" gives "hero". */
export const stemOf = (name: string) =>
  (
    name
      .split(/[\\/]/)
      .pop()!
      .replace(/\.[a-z0-9]+$/i, '') || 'image'
  ).replace(/[^\w.-]+/g, '-');

function trace(ctx: CanvasRenderingContext2D, mark: Mark, w: number, h: number) {
  ctx.beginPath();
  if (mark.kind === 'rect') ctx.rect(mark.x * w, mark.y * h, mark.w * w, mark.h * h);
  else
    mark.points.forEach(([x, y], i) => {
      if (i === 0) ctx.moveTo(x * w, y * h);
      else ctx.lineTo(x * w, y * h);
    });
}

function toFile(canvas: HTMLCanvasElement, name: string): Promise<File> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(new File([blob], name, { type: 'image/png' })) : reject(new Error('canvas'))),
      'image/png',
    ),
  );
}

/**
 * The copy with the marks on it, then (when there are marks) the mask; both PNG, named after the image.
 * Throws when the browser cannot draw (no 2D canvas).
 */
export async function markedCopies(img: HTMLImageElement, marks: Mark[], name: string): Promise<File[]> {
  const w = img.naturalWidth || img.width || 1024;
  const h = img.naturalHeight || img.height || 1024;
  const line = Math.max(3, Math.round(Math.min(w, h) / 160));
  const stem = stemOf(name);

  const copy = document.createElement('canvas');
  copy.width = w;
  copy.height = h;
  const c = copy.getContext('2d');
  if (!c) throw new Error('canvas');
  c.drawImage(img, 0, 0, w, h);
  c.lineJoin = 'round';
  c.lineCap = 'round';
  c.lineWidth = line;
  c.strokeStyle = INK;
  c.fillStyle = `${INK}26`;
  for (const m of marks) {
    trace(c, m, w, h);
    if (m.kind === 'rect') c.fill();
    c.stroke();
  }
  const files = [await toFile(copy, `${stem}-marked.png`)];
  if (!marks.length) return files;

  const mask = document.createElement('canvas');
  mask.width = w;
  mask.height = h;
  const k = mask.getContext('2d');
  if (!k) throw new Error('canvas');
  k.fillStyle = '#000';
  k.fillRect(0, 0, w, h);
  k.fillStyle = '#fff';
  k.strokeStyle = '#fff';
  k.lineJoin = 'round';
  k.lineCap = 'round';
  // a drawn line marks the strip around it, wider than it looks on the copy
  k.lineWidth = line * 4;
  for (const m of marks) {
    trace(k, m, w, h);
    if (m.kind === 'rect') k.fill();
    else k.stroke();
  }
  files.push(await toFile(mask, `${stem}-mask.png`));
  return files;
}

/**
 * What the AI reads before the person's words, so it knows what the two pictures are. It is sent apart
 * from them (the request's `note`) and never shown in the person's bubble, so it is not a UI string.
 */
export function markedNote(name: string, marked: boolean): string {
  const stem = stemOf(name);
  return marked
    ? `The person marked part of the image ${name} and asks for a change there. Attached: ${stem}-marked.png (the image with their marks in red) and ${stem}-mask.png (white where they marked, black elsewhere). Change only the marked part unless they say otherwise.`
    : `The person asks for a change to the image ${name} (attached as ${stem}-marked.png).`;
}
