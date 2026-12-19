/*
 * A project's own colour (D96, D100): a hue taken from its name, so it never changes and two projects
 * rarely share one, at the same muted saturation and lightness as the fresco pigments so white text
 * reads on it. Used by its folder on the dashboard and its initial in the sidebar.
 */

export function pigmentOf(name: string) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const hue = h % 360;
  // HSL(hue, 48%, 42%) as hex
  const s = 0.48;
  const l = 0.42;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + hue / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
      .toString(16)
      .padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

export function Monogram({ name, size = 'sm' }: { name: string; size?: 'sm' | 'md' }) {
  const letter = (name.replace(/[^\p{L}\p{N}]/gu, '')[0] ?? '?').toUpperCase();
  return (
    <span
      aria-hidden
      style={{ background: pigmentOf(name) }}
      className={
        size === 'sm'
          ? 'grid size-4 shrink-0 place-items-center rounded-[4px] text-[10px] font-medium leading-none text-white'
          : 'grid size-8 shrink-0 place-items-center rounded-lg text-sm font-medium text-white'
      }
    >
      {letter}
    </span>
  );
}
