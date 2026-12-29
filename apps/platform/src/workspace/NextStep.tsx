/*
 * The next step, at the end of a conversation (DECISIONS.md D180): the question the AI ends its reply with and
 * its two likely answers, the one it recommends first. A click sends the answer; writing anything else does too.
 */
import { Button } from '@craeftware/ui/button';
import { useI18n } from '@/i18n/i18n';
import type { CliName } from './Choices';
import { CLI_LABEL } from './Thread';

export type Next = { ask: string; answers: [string, string] };

export function NextStep({
  next,
  cli,
  quiet = false,
  onAnswer,
}: {
  next: Next;
  cli: CliName;
  /** Changes wait for review: that button is the main one, not these. */
  quiet?: boolean;
  onAnswer(answer: string): void;
}) {
  const { t } = useI18n();
  return (
    <section
      aria-label={t('next_label', { name: CLI_LABEL[cli] })}
      className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border bg-card px-4 py-3"
    >
      <p dir="auto" className="min-w-0 flex-[1_1_16rem] text-sm text-pretty [overflow-wrap:anywhere]">
        {next.ask}
      </p>
      <span className="flex max-w-full flex-wrap gap-2">
        {next.answers.map((a, i) => (
          <Button
            key={a}
            size="sm"
            variant={i || quiet ? 'outline' : 'default'}
            className="h-auto min-h-7 max-w-full whitespace-normal"
            onClick={() => onAnswer(a)}
          >
            <bdi>{a}</bdi>
          </Button>
        ))}
      </span>
    </section>
  );
}
