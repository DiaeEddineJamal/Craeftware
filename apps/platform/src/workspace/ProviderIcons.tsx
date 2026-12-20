/*
 * The providers' marks in the Atelier (DECISIONS.md D116): OpenAI's from Phosphor, Anthropic's from Simple
 * Icons (CC0) for Claude Code. They say which AI is picked; they are not decoration.
 */
import { OpenAiLogo } from '@phosphor-icons/react';
import type { SVGProps } from 'react';
import type { CliName } from './Choices';

/** Anthropic's mark for Claude Code (Simple Icons, CC0), in the text colour like the Phosphor icons beside it. */
export function ClaudeMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden {...props}>
      <path d="M13.827 3.52h3.603L24 20h-3.603l-6.57-16.48zm-7.258 0h3.767L16.906 20h-3.674l-1.343-3.461H5.017l-1.344 3.46H0L6.57 3.522zm4.132 9.959L8.453 7.687 6.205 13.48H10.7z" />
    </svg>
  );
}

export function ProviderIcon({ cli, className }: { cli: CliName; className?: string }) {
  return cli === 'claude' ? <ClaudeMark className={className} /> : <OpenAiLogo className={className} />;
}
