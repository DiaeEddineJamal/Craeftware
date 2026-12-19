/*
 * FrescoKit's mark (DECISIONS.md D95): four blocks of a site plan, three in the text colour and one in
 * the terracotta accent: the core the platform owns and the one part the client paints. Flat, one
 * colour per block, no gradient or glow.
 */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden className={className} fill="none">
      <rect x="1" y="1" width="6.25" height="6.25" rx="1.5" className="fill-foreground" />
      <rect x="8.75" y="1" width="6.25" height="6.25" rx="1.5" className="fill-foreground" />
      <rect x="1" y="8.75" width="6.25" height="6.25" rx="1.5" className="fill-foreground" />
      <rect x="8.75" y="8.75" width="6.25" height="6.25" rx="1.5" className="fill-primary" />
    </svg>
  );
}
