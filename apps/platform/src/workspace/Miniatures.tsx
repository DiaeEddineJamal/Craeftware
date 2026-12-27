/*
 * What can be made, drawn small (DECISIONS.md D198): each a likeness of the thing itself, in the greys of the
 * interface with one quiet tint, coming up from the edge of its tile as the views of the artifacts do below.
 */
import type { ReactNode } from 'react';

export type Make = 'doc' | 'slides' | 'sheet' | 'design' | 'data' | 'board' | 'motion';

const paper = { fill: 'var(--background)', stroke: 'var(--border-strong)', strokeWidth: 1 };
const under = { ...paper, fill: 'var(--card)' };
/** A line of writing. */
const Line = ({ x, y, w, h = 3, o = 0.2 }: { x: number; y: number; w: number; h?: number; o?: number }) => (
  <rect x={x} y={y} width={w} height={h} rx={h / 2} fill="var(--foreground)" opacity={o} />
);

const DRAWN: Record<Make, { tint: string; art: ReactNode }> = {
  doc: {
    tint: '#7d9fd6',
    art: (
      <>
        <rect x="45.5" y="20.5" width="62" height="100" rx="5" {...under} transform="rotate(5 76 70)" />
        <rect x="38.5" y="22.5" width="64" height="100" rx="5" {...paper} />
        <rect x="47" y="33" width="28" height="5" rx="2.5" fill="currentColor" />
        <Line x={47} y={46} w={46} />
        <Line x={47} y={54} w={42} />
        <Line x={47} y={62} w={47} />
        <Line x={47} y={70} w={24} />
        <Line x={47} y={82} w={45} />
        <Line x={47} y={90} w={39} />
      </>
    ),
  },
  slides: {
    tint: '#d08a64',
    art: (
      <>
        <rect x="42.5" y="22.5" width="56" height="40" rx="4" {...under} opacity="0.6" />
        <rect x="34.5" y="30.5" width="72" height="50" rx="5" {...under} />
        <rect x="26.5" y="39.5" width="88" height="64" rx="6" {...paper} />
        <Line x={36} y={50} w={30} h={5} o={0.55} />
        <Line x={36} y={62} w={24} />
        <Line x={36} y={70} w={28} />
        <Line x={36} y={78} w={20} />
        <rect x="74" y="50" width="31" height="34" rx="3" fill="currentColor" opacity="0.9" />
        <path d="M74 78 l9 -10 7 7 6 -6 9 9 v3 a3 3 0 0 1 -3 3 h-25 a3 3 0 0 1 -3 -3 z" fill="#000" opacity="0.18" />
      </>
    ),
  },
  sheet: {
    tint: '#74ab82',
    art: (
      <>
        <clipPath id="mini-sheet">
          <rect x="24" y="25" width="92" height="90" rx="5" />
        </clipPath>
        <rect x="23.5" y="24.5" width="93" height="90" rx="5.5" {...paper} />
        <g clipPath="url(#mini-sheet)">
          <rect x="24" y="25" width="92" height="13" fill="var(--foreground)" opacity="0.07" />
          <path
            d="M24 38.5 H116 M24 51.5 H116 M24 64.5 H116 M24 77.5 H116 M24 90.5 H116 M46.5 25 V115 M69.5 25 V115 M92.5 25 V115"
            stroke="var(--border-strong)"
          />
        </g>
        {[29, 52, 75, 98].map((x) => (
          <Line key={x} x={x} y={30} w={12} o={0.45} />
        ))}
        {[43, 56, 69, 82].map((y, i) => (
          <g key={y}>
            <Line x={29} y={y} w={[12, 9, 13, 10][i]!} />
            <Line x={52} y={y} w={[9, 12, 8, 11][i]!} />
            <Line x={98} y={y} w={[11, 8, 12, 9][i]!} />
          </g>
        ))}
        <rect
          x="69.5"
          y="51.5"
          width="23"
          height="13"
          fill="currentColor"
          fillOpacity="0.18"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <rect x="90.5" y="62.5" width="4" height="4" rx="1" fill="currentColor" />
      </>
    ),
  },
  design: {
    tint: '#9c8cd4',
    art: (
      <>
        <rect x="29.5" y="26.5" width="76" height="84" rx="6" {...paper} />
        <rect x="38" y="36" width="59" height="28" rx="4" fill="var(--foreground)" opacity="0.08" />
        <circle cx="52" cy="50" r="7" fill="var(--foreground)" opacity="0.22" />
        <Line x={64} y={45} w={24} o={0.4} />
        <Line x={64} y={52} w={16} />
        <rect x="38" y="73" width="38" height="14" rx="7" fill="currentColor" />
        <rect x="34.5" y="69.5" width="45" height="21" fill="none" stroke="currentColor" />
        {[
          [34.5, 69.5],
          [79.5, 69.5],
          [34.5, 90.5],
          [79.5, 90.5],
        ].map(([x, y]) => (
          <rect
            key={`${x}:${y}`}
            x={x! - 2}
            y={y! - 2}
            width="4"
            height="4"
            fill="var(--background)"
            stroke="currentColor"
          />
        ))}
        <path
          d="M84 80 l11.5 4.6 -5 1.9 -2 5 z"
          fill="var(--foreground)"
          stroke="var(--background)"
          strokeLinejoin="round"
        />
      </>
    ),
  },
  data: {
    tint: '#cc7f7f',
    art: (
      <>
        <rect x="23.5" y="24.5" width="93" height="90" rx="6" {...paper} />
        <Line x={33} y={34} w={20} />
        <Line x={33} y={41} w={32} h={5} o={0.55} />
        <path d="M33 60.5 H107 M33 74.5 H107" stroke="var(--border-strong)" strokeDasharray="2 3" />
        {[
          [34, 22],
          [47, 30],
          [60, 18],
          [73, 38],
          [86, 27],
          [99, 33],
        ].map(([x, h]) => (
          <rect
            key={x}
            x={x}
            y={96 - h!}
            width="8"
            height={h! + 10}
            rx="2"
            fill={x === 73 ? 'currentColor' : 'var(--foreground)'}
            opacity={x === 73 ? 1 : 0.16}
          />
        ))}
      </>
    ),
  },
  board: {
    tint: '#cbab5e',
    art: (
      <>
        <rect x="26" y="29" width="34" height="34" rx="3" fill="currentColor" transform="rotate(-4 43 46)" />
        <g transform="rotate(-4 43 46)">
          <rect x="32" y="37" width="20" height="3" rx="1.5" fill="#000" opacity="0.35" />
          <rect x="32" y="44" width="14" height="3" rx="1.5" fill="#000" opacity="0.35" />
        </g>
        <path d="M62 45 C80 45 70 80 88 80" fill="none" stroke="var(--muted-foreground)" strokeWidth="1.5" />
        <path
          d="M84 76 l5 4 -5 4"
          fill="none"
          stroke="var(--muted-foreground)"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect x="91.5" y="67.5" width="30" height="25" rx="5" {...paper} />
        <Line x={98} y={75} w={17} o={0.45} />
        <Line x={98} y={82} w={11} />
        <circle cx="100" cy="38" r="12.5" {...paper} />
        <path
          d="M63 41 C74 36 80 37 86 38"
          fill="none"
          stroke="var(--muted-foreground)"
          strokeWidth="1.5"
          strokeDasharray="2 3"
        />
      </>
    ),
  },
  motion: {
    tint: '#6caaa2',
    art: (
      <>
        <path
          d="M24 74 C44 22 78 22 108 56"
          fill="none"
          stroke="var(--border-strong)"
          strokeWidth="1.5"
          strokeDasharray="2 4"
        />
        <circle cx="33" cy="57" r="8" fill="currentColor" opacity="0.14" />
        <circle cx="49" cy="42" r="8.5" fill="currentColor" opacity="0.28" />
        <circle cx="69" cy="36" r="9" fill="currentColor" opacity="0.5" />
        <circle cx="92" cy="42" r="10" fill="currentColor" />
        <rect x="23.5" y="78.5" width="93" height="30" rx="6" {...paper} />
        <path d="M33 90.5 H107" stroke="var(--border-strong)" strokeWidth="2" strokeLinecap="round" />
        <path d="M33 90.5 H79" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <path d="M79 86 l4.5 4.5 -4.5 4.5 -4.5 -4.5 z" fill="var(--foreground)" />
      </>
    ),
  },
};
export const MAKES = Object.keys(DRAWN) as Make[];

export function Miniature({ of }: { of: Make }) {
  const { tint, art } = DRAWN[of];
  return (
    <svg
      aria-hidden
      viewBox="0 0 140 100"
      // whole and in the middle, whatever the width of the tile, standing on its edge
      preserveAspectRatio="xMidYMax meet"
      style={{ color: tint }}
      className="absolute inset-0 size-full transition-transform duration-200 ease-out group-hover:-translate-y-1 motion-reduce:transition-none motion-reduce:group-hover:translate-y-0"
    >
      {art}
    </svg>
  );
}
