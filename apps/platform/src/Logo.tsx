/*
 * FrescoKit's mark (DECISIONS.md D95): four blocks of a site plan, three in the text colour and one in
 * the terracotta accent: the core the platform owns and the one part the client paints. Flat, one
 * colour per block, no gradient or glow. `mono` draws it in the current colour (the client block a
 * little lighter), for a surface in the client's own colour such as the credentials card (D125).
 */
export function Logo({ className, mono = false }: { className?: string; mono?: boolean }) {
  const ink = mono ? 'fill-current' : 'fill-foreground';
  return (
    <svg viewBox="0 0 16 16" aria-hidden className={className} fill="none">
      <rect x="1" y="1" width="6.25" height="6.25" rx="1.5" className={ink} />
      <rect x="8.75" y="1" width="6.25" height="6.25" rx="1.5" className={ink} />
      <rect x="1" y="8.75" width="6.25" height="6.25" rx="1.5" className={ink} />
      <rect
        x="8.75"
        y="8.75"
        width="6.25"
        height="6.25"
        rx="1.5"
        className={mono ? 'fill-current opacity-55' : 'fill-primary'}
      />
    </svg>
  );
}
