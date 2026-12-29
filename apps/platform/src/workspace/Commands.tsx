/*
 * The commands an AI ran in a turn, as Claude's app shows them (DECISIONS.md D186): one quiet line that counts them,
 * which opens into a list; each opens its own output, in the Tasks panel beside the conversation (D195), or under
 * itself where there is no panel. A single one says itself what it was.
 */
import { CaretDown, Check, Copy } from '@phosphor-icons/react';
import { useId, useState, type ReactNode } from 'react';
import { AgentDisclosure } from '@craeftware/ui/agents/agent-disclosure';
import { useCopy } from '@craeftware/ui/lib/hooks/use-copy';
import { cn } from '@craeftware/ui/lib/utils';
import { useI18n } from '@/i18n/i18n';
import { useTasks } from './tasks';

export type Ran = { command: string; output: string; exit: number | null; setup?: boolean; whole?: string };

/** What the AI asked for, without the shell its CLI wraps it in. */
export function bareCommand(command: string): string {
  const m =
    /^"?[^"]*?(?:powershell|pwsh)(?:\.exe)?"?(?:\s+-(?!Command\b)\w+(?:\s+(?!-)\S+)?)*\s+-Command\s+([\s\S]+)$/i.exec(
      command,
    ) ?? /^(?:\/\S*\/)?(?:ba|z)?sh\s+-l?c\s+([\s\S]+)$/.exec(command);
  if (!m) return command;
  const inner = m[1]!.trim();
  const quote = inner[0]!;
  if ((quote !== "'" && quote !== '"') || inner.length < 2 || !inner.endsWith(quote)) return inner;
  const text = inner.slice(1, -1);
  return quote === "'" ? text.replaceAll("''", "'") : text.replaceAll('\\"', '"');
}

/** Sinopis's setup without an exit code ran out of time (D135); an AI's command did not say. */
const failed = (x: Ran) => (x.exit === null ? !!x.setup : x.exit !== 0);

function Fold({ title, inset, children }: { title: ReactNode; inset?: boolean; children(): ReactNode }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  // what is inside is drawn once it is asked for: outputs can be long, and many
  const [seen, setSeen] = useState(false);
  return (
    <div className="w-full min-w-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          setSeen(true);
          setOpen(!open);
        }}
        className={cn(
          'group flex h-7 max-w-full min-w-0 items-center gap-1.5 rounded-md text-start text-sm text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
          inset ? 'w-full px-2 hover:bg-accent' : 'font-medium',
        )}
      >
        {title}
        <CaretDown
          aria-hidden
          className={cn(
            'size-3.5 shrink-0 text-muted-foreground/70 transition-transform duration-150 group-hover:text-foreground motion-reduce:transition-none',
            open && 'rotate-180',
          )}
        />
      </button>
      <AgentDisclosure id={id} open={open}>
        {seen ? children() : null}
      </AgentDisclosure>
    </div>
  );
}

function Output({ ran }: { ran: Ran }) {
  const { t } = useI18n();
  const { copied, copy } = useCopy({ text: ran.output });
  const label = t(copied ? 'copied' : 'ai_tool_copy');
  return (
    <div className="relative my-1 overflow-hidden rounded-lg border bg-muted/40">
      <pre
        dir="ltr"
        tabIndex={0}
        aria-label={t('ai_ran_output')}
        className="max-h-72 overflow-auto px-3 py-2.5 pe-10 text-start font-mono text-xs leading-relaxed break-words whitespace-pre-wrap"
      >
        <span className="text-foreground">$ {bareCommand(ran.command)}</span>
        {'\n'}
        <span className="text-muted-foreground">{ran.output.trimEnd() || t('ai_tool_no_output')}</span>
      </pre>
      {ran.output ? (
        <button
          type="button"
          aria-label={label}
          title={label}
          onClick={() => void copy()}
          className="absolute end-1.5 top-1.5 grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
        </button>
      ) : null}
    </div>
  );
}

export function CommandLine({ ran }: { ran: Ran }) {
  const { t } = useI18n();
  return (
    <>
      {ran.setup ? <span className="shrink-0">{t('ai_tool_setup')}</span> : null}
      <span dir="ltr" className="min-w-0 truncate text-start font-mono text-xs">
        {bareCommand(ran.command).replace(/\s+/g, ' ')}
      </span>
      {failed(ran) ? (
        <span className="shrink-0 text-xs font-normal text-destructive">
          {ran.exit === null ? t('ai_tool_error') : t('ai_tool_exit', { code: ran.exit })}
        </span>
      ) : null}
    </>
  );
}

/** One command: its output opens in the panel, or under it. */
function One({ ran, inset, children }: { ran: Ran; inset?: boolean; children: ReactNode }) {
  const tasks = useTasks();
  if (!tasks)
    return (
      <Fold inset={inset} title={children}>
        {() => <Output ran={ran} />}
      </Fold>
    );
  return (
    <button
      type="button"
      onClick={() => tasks.open({ command: ran })}
      className={cn(
        'flex h-7 max-w-full min-w-0 items-center gap-1.5 rounded-md text-start text-sm text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
        inset ? 'w-full px-2 hover:bg-accent' : 'font-medium',
      )}
    >
      {children}
    </button>
  );
}

export function Commands({ items }: { items: Ran[] }) {
  const { t } = useI18n();
  if (!items.length) return null;
  const [first] = items;
  if (items.length === 1)
    return (
      <One ran={first!}>
        {first!.setup ? null : <span className="shrink-0">{t('ai_ran_one')}</span>}
        <CommandLine ran={first!} />
      </One>
    );
  const bad = items.filter(failed).length;
  return (
    <Fold
      title={
        <span className="truncate">
          {t('ai_ran', { n: items.length })}
          {bad ? <span className="font-normal"> · {t('ai_ran_failed', { n: bad })}</span> : null}
        </span>
      }
    >
      {() => (
        <ul className="grid min-w-0 grid-cols-[minmax(0,1fr)] py-1">
          {items.map((x, i) => (
            <li key={i} className="min-w-0">
              <One inset ran={x}>
                <CommandLine ran={x} />
              </One>
            </li>
          ))}
        </ul>
      )}
    </Fold>
  );
}
