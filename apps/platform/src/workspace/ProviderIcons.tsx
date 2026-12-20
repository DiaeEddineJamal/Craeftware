/*
 * The providers' marks in the Atelier (DECISIONS.md D116): OpenAI's from Phosphor, and Claude's burst
 * drawn the Phosphor way (a 256 grid, 16-unit round strokes) since Phosphor has none, so the two sit
 * side by side as one family. They say which AI is picked; they are not decoration.
 */
import { OpenAiLogo } from '@phosphor-icons/react';
import type { SVGProps } from 'react';
import type { CliName } from './Choices';

/** Claude's mark: a burst of rays, in Phosphor's regular weight. */
export function ClaudeMark(props: SVGProps<SVGSVGElement>) {
  const rays = Array.from({ length: 12 }, (_, i) => (i * Math.PI * 2) / 12);
  return (
    <svg
      viewBox="0 0 256 256"
      fill="none"
      stroke="currentColor"
      strokeWidth={16}
      strokeLinecap="round"
      aria-hidden
      {...props}
    >
      {rays.map((a, i) => {
        // alternate long and short rays, as the mark does
        const r = i % 2 ? 72 : 96;
        return (
          <line
            key={i}
            x1={128 + Math.cos(a) * 20}
            y1={128 + Math.sin(a) * 20}
            x2={128 + Math.cos(a) * r}
            y2={128 + Math.sin(a) * r}
          />
        );
      })}
    </svg>
  );
}

export function ProviderIcon({ cli, className }: { cli: CliName; className?: string }) {
  return cli === 'claude' ? <ClaudeMark className={className} /> : <OpenAiLogo className={className} />;
}
