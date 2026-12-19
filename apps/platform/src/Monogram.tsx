/*
 * A project's mark in the sidebar and on its card (D96): its first letter on one of the fresco
 * pigments, chosen from its name so it never changes, instead of the same cube on every row
 * (Linear's team icons, Supabase's project initials).
 */
const PIGMENTS = ['#a06d1c', '#2c7a6d', '#4a62b4', '#8a5a9e', '#b4532a', '#5f7a2c'];

export function pigmentOf(name: string) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PIGMENTS[h % PIGMENTS.length]!;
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
