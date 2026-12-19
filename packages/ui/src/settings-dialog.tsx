/*
 * Settings (D96), as in Claude's desktop app and Linear: a large dialog with the sections listed on
 * the start side and the chosen section on the end side, instead of theme and language radios mixed
 * into a navigation menu. Opened from the sidebar footer, the command palette and Ctrl+,.
 * Sections and their texts come from the app, so they go through its catalogue.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Dialog, DialogContent, DialogTitle } from '@frescokit/ui/dialog';
import { cn } from '@frescokit/ui/lib/utils';

export type SettingsSection = {
  id: string;
  label: string;
  icon: ReactNode;
  content: ReactNode;
};

export function SettingsDialog({
  open,
  onOpenChange,
  title,
  sections,
  section,
  onSectionChange,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  title: string;
  sections: SettingsSection[];
  /** The section shown; uncontrolled when left out. */
  section?: string;
  onSectionChange?(id: string): void;
}) {
  const [own, setOwn] = useState(sections[0]?.id);
  const current = section ?? own;
  const choose = (id: string) => {
    setOwn(id);
    onSectionChange?.(id);
  };
  const shown = sections.find((s) => s.id === current) ?? sections[0];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="block max-w-[52rem] gap-0 p-0">
        <div className="grid h-[min(36rem,80svh)] grid-cols-1 sm:grid-cols-[13rem_minmax(0,1fr)]">
          <nav aria-label={title} className="flex flex-col gap-0.5 border-b bg-sidebar p-2 sm:border-b-0 sm:border-e">
            <DialogTitle className="px-2 pb-2 pt-1.5 text-xs font-medium text-foreground-subtle">{title}</DialogTitle>
            {sections.map((s) => {
              const on = s.id === shown?.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-current={on ? 'page' : undefined}
                  onClick={() => choose(s.id)}
                  className={cn(
                    'flex h-8 items-center gap-2 rounded-md px-2 text-start text-[13px] outline-none transition-colors duration-100',
                    'focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4 [&_svg]:shrink-0',
                    on
                      ? 'bg-muted text-foreground shadow-[inset_0_0_0_1px_var(--border)]'
                      : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                  )}
                >
                  {s.icon}
                  <span className="truncate">{s.label}</span>
                </button>
              );
            })}
          </nav>
          <section className="min-h-0 overflow-y-auto px-6 pb-6 pt-5" aria-label={shown?.label}>
            <h3 className="mb-4 pe-10 text-base font-medium">{shown?.label}</h3>
            {shown?.content}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** A settings group: rows separated by hairlines inside one bordered panel (Supabase's pattern). */
export function SettingsGroup({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="mb-6 last:mb-0">
      {title ? <h4 className="mb-2 text-xs font-medium text-foreground-subtle">{title}</h4> : null}
      <div className="divide-y rounded-xl border bg-card">{children}</div>
    </div>
  );
}

/** One setting: its label and explanation at the start, its control at the end (or under it). */
export function SettingsRow({
  label,
  description,
  children,
  stacked = false,
}: {
  label: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  /** The control under the label, for wide ones like the theme previews. */
  stacked?: boolean;
}) {
  return (
    <div className={cn('flex gap-4 px-4 py-3.5', stacked ? 'flex-col' : 'items-center justify-between')}>
      <div className="min-w-0">
        <div className="text-sm">{label}</div>
        {description ? <div className="mt-0.5 text-xs text-muted-foreground">{description}</div> : null}
      </div>
      {children ? <div className={cn('shrink-0', stacked && 'w-full')}>{children}</div> : null}
    </div>
  );
}

/** Ctrl+, opens settings (as in most desktop apps); returns nothing. */
export function useSettingsShortcut(open: () => void) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        open();
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [open]);
}
