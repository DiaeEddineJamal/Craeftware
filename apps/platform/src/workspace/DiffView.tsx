/*
 * A unified diff, shown by the upgrades view and the AI's proposals. Drawn after Beautiful UI's Code
 * Block (MIT, beautifului.dev; D99): one panel per file with its +/- count, a line-number gutter, a
 * coloured edge on changed lines (hatched for removals) and a tint on their row.
 */
type Row = { kind: 'ctx' | 'add' | 'del' | 'hunk'; text: string; num: number | null };
type FileDiff = { name: string; rows: Row[] };

/** Splits a unified diff into files and numbered rows. */
export function parseDiff(diff: string): FileDiff[] {
  const files: FileDiff[] = [];
  let file: FileDiff | null = null;
  let oldN = 0;
  let newN = 0;
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff ') || line.startsWith('index ')) continue;
    if (line.startsWith('--- ')) {
      file = { name: line.slice(4).replace(/^a\//, ''), rows: [] };
      files.push(file);
      continue;
    }
    if (line.startsWith('+++ ')) {
      const name = line.slice(4).replace(/^b\//, '');
      if (file && name !== '/dev/null') file.name = name;
      continue;
    }
    if (!file) {
      file = { name: '', rows: [] };
      files.push(file);
    }
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
    if (hunk) {
      oldN = Number(hunk[1]);
      newN = Number(hunk[2]);
      file.rows.push({ kind: 'hunk', text: line, num: null });
    } else if (line.startsWith('+')) file.rows.push({ kind: 'add', text: line.slice(1), num: newN++ });
    else if (line.startsWith('-')) file.rows.push({ kind: 'del', text: line.slice(1), num: oldN++ });
    else if (line || file.rows.length) {
      file.rows.push({ kind: 'ctx', text: line.slice(1), num: newN++ });
      oldN++;
    }
  }
  return files.filter((f) => f.rows.length || f.name);
}

const HATCH =
  'repeating-linear-gradient(45deg, var(--destructive) 0, var(--destructive) 1.5px, transparent 1.5px, transparent 3px)';

/** A unified diff, its added and removed lines marked. */
export function DiffView({ diff }: { diff: string }) {
  const files = parseDiff(diff);
  return (
    <div className="flex flex-col gap-3" dir="ltr">
      {files.map((f, i) => {
        const added = f.rows.filter((r) => r.kind === 'add').length;
        const removed = f.rows.filter((r) => r.kind === 'del').length;
        return (
          <section key={i} className="overflow-hidden rounded-xl border bg-card">
            {f.name ? (
              <header className="flex h-10 items-center gap-2 border-b px-4 text-xs">
                <code className="min-w-0 flex-1 truncate font-mono text-foreground">{f.name}</code>
                <span className="font-mono tabular-nums text-[color-mix(in_oklab,var(--success)_60%,black)] dark:text-success">
                  +{added}
                </span>
                <span className="font-mono tabular-nums text-[color-mix(in_oklab,var(--destructive)_75%,black)] dark:text-destructive">
                  −{removed}
                </span>
              </header>
            ) : null}
            {/* a scrolling region the keyboard can reach and scroll */}
            <div
              tabIndex={0}
              role={f.name ? 'region' : undefined}
              aria-label={f.name || undefined}
              className="relative max-h-[28rem] overflow-auto py-2 font-mono text-xs leading-5 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              {f.rows.map((r, j) => {
                const add = r.kind === 'add';
                const del = r.kind === 'del';
                if (r.kind === 'hunk')
                  return (
                    <code
                      key={j}
                      className="block bg-muted/60 px-4 py-0.5 text-[11px] whitespace-pre text-foreground-subtle"
                    >
                      {r.text}
                    </code>
                  );
                return (
                  <div
                    key={j}
                    className={`relative grid grid-cols-[2.75rem_minmax(0,1fr)] ${add ? 'bg-success/10' : del ? 'bg-destructive/10' : ''}`}
                  >
                    {add || del ? (
                      <span
                        aria-hidden
                        className="absolute inset-y-0 start-0 w-[3px]"
                        style={{ background: add ? 'var(--success)' : HATCH }}
                      />
                    ) : null}
                    <span
                      className={`select-none pe-3 text-end text-[11px] ${add ? 'text-[color-mix(in_oklab,var(--success)_60%,black)] dark:text-success' : del ? 'text-[color-mix(in_oklab,var(--destructive)_75%,black)] dark:text-destructive' : 'text-foreground-subtle'}`}
                    >
                      {r.num}
                    </span>
                    <code
                      className={`block pe-4 whitespace-pre ${
                        add
                          ? 'text-[color-mix(in_oklab,var(--success)_60%,black)] dark:text-success'
                          : del
                            ? 'text-[color-mix(in_oklab,var(--destructive)_75%,black)] dark:text-destructive'
                            : 'text-foreground'
                      }`}
                      data-kind={r.kind}
                    >
                      {add ? '+' : del ? '-' : ' '}
                      {r.text || ' '}
                    </code>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
