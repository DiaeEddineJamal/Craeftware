/*
 * What a block or a ready-made page looks like, as a small plan in greys: enough to tell a gallery
 * from cards before adding it. Drawn, not photographed: it follows the theme, weighs nothing and
 * mirrors in Arabic. A block of the site's own library shows its icon.
 */
import { cn } from '@craeftware/ui/lib/utils';
import { BlockIcon } from './BlockIcon';

const FAINT = 'fill-foreground/10';
const SOFT = 'fill-foreground/20';
const INK = 'fill-foreground/45';

const Bar = ({ x, y, w, h = 3, c = SOFT }: { x: number; y: number; w: number; h?: number; c?: string }) => (
  <rect x={x} y={y} width={w} height={h} rx={Math.min(h / 2, 2)} className={c} />
);
const Box = ({
  x,
  y,
  w,
  h,
  c = FAINT,
  r = 2,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  c?: string;
  r?: number;
}) => <rect x={x} y={y} width={w} height={h} rx={r} className={c} />;
/** A picture: a sun over hills. */
const Picture = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }) => (
  <>
    <Box x={x} y={y} w={w} h={h} />
    <circle cx={x + w * 0.72} cy={y + h * 0.32} r={Math.min(w, h) * 0.09} className={SOFT} />
    <path
      d={`M${x + 1} ${y + h - 1} L${x + w * 0.35} ${y + h * 0.5} L${x + w * 0.58} ${y + h * 0.78} L${x + w * 0.72} ${y + h * 0.62} L${x + w - 1} ${y + h - 1} Z`}
      className={SOFT}
    />
  </>
);
const Play = ({ x, y, r }: { x: number; y: number; r: number }) => (
  // the one thing that doesn't mirror in Arabic: a play button points the same way everywhere
  <g className="origin-center [transform-box:fill-box] rtl:-scale-x-100">
    <circle cx={x} cy={y} r={r} className="fill-background" />
    <path
      d={`M${x - r * 0.3} ${y - r * 0.45} L${x + r * 0.5} ${y} L${x - r * 0.3} ${y + r * 0.45} Z`}
      className="fill-foreground/60"
    />
  </g>
);

const PLANS: Record<string, React.ReactNode> = {
  heading: (
    <>
      <Bar x={16} y={18} w={18} h={2} />
      <Bar x={16} y={25} w={52} h={6} c={INK} />
      <Bar x={16} y={37} w={40} />
    </>
  ),
  text: [64, 60, 64, 56, 34].map((w, i) => <Bar key={i} x={16} y={15 + i * 7} w={w} />),
  buttons: (
    <>
      <Box x={18} y={24} w={28} h={12} c={INK} r={3} />
      <Box x={50} y={24} w={28} h={12} c={SOFT} r={3} />
    </>
  ),
  image: <Picture x={18} y={10} w={60} h={40} />,
  video: (
    <>
      <Box x={18} y={10} w={60} h={40} c={SOFT} />
      <Play x={48} y={30} r={8} />
    </>
  ),
  form: (
    <>
      <Box x={18} y={11} w={28} h={8} />
      <Box x={50} y={11} w={28} h={8} />
      <Box x={18} y={23} w={60} h={14} />
      <Box x={18} y={41} w={20} h={8} c={INK} r={3} />
    </>
  ),
  divider: (
    <>
      <Bar x={16} y={16} w={64} c={FAINT} />
      <rect x={16} y={29.5} width={64} height={1} className={INK} />
      <Bar x={16} y={41} w={64} c={FAINT} />
    </>
  ),
  hero: (
    <>
      <Box x={6} y={6} w={84} h={48} c={SOFT} r={3} />
      <Bar x={14} y={21} w={42} h={6} c={INK} />
      <Bar x={14} y={31} w={30} c={INK} />
      <Box x={14} y={39} w={18} h={8} c="fill-foreground/70" r={3} />
      <Play x={78} y={17} r={5} />
    </>
  ),
  banner: (
    <>
      <Box x={6} y={14} w={84} h={32} c={SOFT} r={3} />
      <Bar x={26} y={20} w={44} h={5} c={INK} />
      <Bar x={33} y={28} w={30} c={INK} />
      <Box x={38} y={35} w={20} h={7} c="fill-foreground/70" r={3} />
    </>
  ),
  gallery: [0, 1, 2, 3, 4, 5].map((i) => (
    <g key={i}>
      <Picture x={12 + (i % 3) * 25} y={9 + Math.floor(i / 3) * 22} w={22} h={19} />
    </g>
  )),
  cards: [0, 1, 2].map((i) => (
    <g key={i}>
      <Box x={10 + i * 26} y={10} w={24} h={40} />
      <Box x={10 + i * 26} y={10} w={24} h={16} c={SOFT} />
      <Bar x={13 + i * 26} y={31} w={14} c={INK} />
      <Bar x={13 + i * 26} y={37} w={18} h={2} />
      <Bar x={13 + i * 26} y={41} w={12} h={2} />
    </g>
  )),
  faq: (
    <>
      {[10, 31, 42].map((y, i) => (
        <g key={y}>
          <Box x={14} y={y} w={68} h={i ? 9 : 19} />
          <Bar x={18} y={y + 3} w={[34, 26, 38][i]!} c={INK} />
          <path
            d={i ? `M74 ${y + 3} l2 3 l2 -3` : `M74 ${y + 6} l2 -3 l2 3`}
            className="fill-none stroke-foreground/50"
            strokeWidth={1.2}
          />
        </g>
      ))}
      <Bar x={18} y={18} w={52} h={2} />
      <Bar x={18} y={22} w={40} h={2} />
    </>
  ),
  testimonials: [0, 1].map((i) => (
    <g key={i}>
      <Box x={10 + i * 39} y={11} w={37} h={38} />
      <Bar x={15 + i * 39} y={17} w={27} h={2} />
      <Bar x={15 + i * 39} y={22} w={24} h={2} />
      <Bar x={15 + i * 39} y={27} w={16} h={2} />
      <circle cx={19 + i * 39} cy={40} r={4} className={INK} />
      <Bar x={26 + i * 39} y={36.5} w={14} h={2.5} c={INK} />
      <Bar x={26 + i * 39} y={41.5} w={10} h={2} />
    </g>
  )),
  figures: [0, 1, 2].map((i) => (
    <g key={i}>
      <path
        d={['M16 21 h11 v7 h-11 v8 h11', 'M42 21 h11 v15 M42 28 h11 M42 21 v7', 'M69 21 h11 l-7 15'][i]}
        className="fill-none stroke-foreground/50"
        strokeWidth={3}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <Bar x={14 + i * 26} y={42} w={16} h={2.5} />
    </g>
  )),
  logos: (
    <>
      <circle cx={20} cy={30} r={7} className={INK} />
      <Box x={33} y={24} w={12} h={12} c={SOFT} r={3} />
      <path d="M58 23 l8 14 h-16 Z" className={INK} />
      <Box x={71} y={25} w={16} h={10} c={SOFT} r={5} />
    </>
  ),
  map: (
    <>
      <Box x={14} y={9} w={68} h={42} />
      <path
        d="M14 38 L46 26 L82 34 M36 9 L42 51 M64 9 L60 51"
        className="fill-none stroke-background"
        strokeWidth={2.5}
      />
      <path d="M48 36 c-8 -9 -6 -18 0 -18 s8 9 0 18 Z" className="fill-foreground/70" />
      <circle cx={48} cy={25} r={2.4} className="fill-background" />
    </>
  ),
};

export function BlockPreview({ type, icon, className }: { type: string; icon?: string; className?: string }) {
  const plan = PLANS[type];
  return (
    <span aria-hidden className={cn('flex aspect-[96/60] items-center justify-center rounded-md bg-muted', className)}>
      {plan ? (
        <svg viewBox="0 0 96 60" className="size-full rtl:-scale-x-100">
          {plan}
        </svg>
      ) : (
        <BlockIcon name={icon} className="size-6 text-muted-foreground" />
      )}
    </span>
  );
}

/** How tall each block stands on the plan of a page. */
const TALL: Record<string, number> = {
  hero: 22,
  banner: 10,
  cards: 14,
  gallery: 16,
  form: 16,
  map: 16,
  testimonials: 11,
};

function Mini({ type, x, y, w, h }: { type: string; x: number; y: number; w: number; h: number }) {
  const row = (n: number, height: number, c = FAINT) =>
    Array.from({ length: n }, (_, i) => {
      const one = (w - (n - 1) * 2) / n;
      return <Box key={i} x={x + i * (one + 2)} y={y} w={one} h={height} c={c} r={1} />;
    });
  if (type === 'hero' || type === 'banner')
    return (
      <>
        <Box x={x} y={y} w={w} h={h} c={SOFT} r={1.5} />
        <Bar x={x + 4} y={y + h / 2 - 3} w={w * 0.45} h={2.5} c={INK} />
        <Bar x={x + 4} y={y + h / 2 + 1.5} w={w * 0.2} h={2} c="fill-foreground/70" />
      </>
    );
  if (type === 'cards' || type === 'testimonials') return <>{row(3, h)}</>;
  if (type === 'figures') return <>{row(3, 4, INK)}</>;
  if (type === 'logos') return <>{row(4, 4, SOFT)}</>;
  if (type === 'gallery')
    return (
      <>
        {row(3, h / 2 - 1)}
        <g transform={`translate(0 ${h / 2 + 1})`}>{row(3, h / 2 - 1)}</g>
      </>
    );
  if (type === 'faq')
    return (
      <>
        {[0, 1, 2].map((i) => (
          <Box key={i} x={x} y={y + i * 4} w={w} h={3} r={1} />
        ))}
      </>
    );
  if (type === 'heading') return <Bar x={x} y={y} w={w * 0.5} h={2.5} c={INK} />;
  if (type === 'image' || type === 'video' || type === 'form' || type === 'map')
    return <Box x={x} y={y} w={w} h={h} c={SOFT} r={1} />;
  return (
    <>
      {[1, 0.92, 0.6].map((k, i) => (
        <Bar key={i} x={x} y={y + i * 3} w={w * k} h={1.5} />
      ))}
    </>
  );
}
const tall = (type: string) =>
  TALL[type] ??
  (type === 'heading'
    ? 3
    : type === 'faq'
      ? 11
      : type === 'image'
        ? 14
        : type === 'figures' || type === 'logos'
          ? 4
          : 8);

/** A ready-made page, from the blocks it is made of (`outline`: sections, their columns, their blocks). */
export function PagePreview({
  header,
  outline = [],
  className,
}: {
  header?: boolean;
  outline?: string[][][];
  className?: string;
}) {
  const parts: React.ReactNode[] = [];
  let y = 6;
  if (header !== false) {
    parts.push(<Bar key="h" x={8} y={y + 2} w={34} h={4} c={INK} />, <Bar key="l" x={8} y={y + 9} w={24} h={2} />);
    y += 18;
  }
  outline.forEach((columns, si) => {
    const w = (64 - (columns.length - 1) * 4) / columns.length;
    let deep = 0;
    columns.forEach((types, ci) => {
      let at = 0;
      types.forEach((type, bi) => {
        const h = tall(type);
        parts.push(<Mini key={`${si}.${ci}.${bi}`} type={type} x={8 + ci * (w + 4)} y={y + at} w={w} h={h} />);
        at += h + 3;
      });
      deep = Math.max(deep, at);
    });
    y += deep + 3;
  });
  return (
    <span aria-hidden className={cn('block overflow-hidden rounded-md border bg-background', className)}>
      <svg viewBox="0 0 80 84" preserveAspectRatio="xMidYMin slice" className="size-full rtl:-scale-x-100">
        {parts}
      </svg>
    </span>
  );
}
