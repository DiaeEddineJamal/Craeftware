/* A unified diff, shown by the upgrades view and the AI's proposals. */
/** A unified diff, its added and removed lines marked. */
export function DiffView({ diff }: { diff: string }) {
  return (
    <pre
      className="max-h-[28rem] overflow-auto rounded-md border bg-background-subtle py-2 text-xs leading-5"
      dir="ltr"
    >
      {diff.split('\n').map((line, i) => {
        const tone =
          line.startsWith('+++') || line.startsWith('---') || line.startsWith('diff ') || line.startsWith('index ')
            ? 'font-semibold text-foreground'
            : line.startsWith('@@')
              ? 'text-muted-foreground'
              : line.startsWith('+')
                ? 'bg-success/10 text-[color-mix(in_oklab,var(--success)_60%,black)] dark:text-success'
                : line.startsWith('-')
                  ? 'bg-destructive/10 text-[color-mix(in_oklab,var(--destructive)_75%,black)] dark:text-destructive'
                  : 'text-foreground';
        return (
          <code key={i} className={`block px-3 whitespace-pre ${tone}`}>
            {line || ' '}
          </code>
        );
      })}
    </pre>
  );
}
